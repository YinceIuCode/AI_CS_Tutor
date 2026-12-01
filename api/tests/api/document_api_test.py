"""HTTP tests for PDF syllabus upload and persistence."""

from pathlib import Path
from typing import Any

import pytest

from modules.authenticate.security import create_access_token
from modules.common.config import settings
from services.document.pdf import PdfExtraction, PdfPage, TextChunk


@pytest.fixture(autouse=True)
def _settings(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(
        settings, "api_jwt_key", "test-secret-key-for-ocr-tests-32bytes"
    )
    monkeypatch.setattr(settings, "api_jwt_algorithm", "HS256")
    monkeypatch.setattr(settings, "api_ocr_storage_dir", tmp_path / "ocr")
    monkeypatch.setattr(settings, "api_ocr_min_text_chars", 10)
    monkeypatch.setattr(settings, "supabase_url", "")
    monkeypatch.setattr(settings, "supabase_key", "")


def _token(role: str = "admin") -> str:
    return create_access_token(
        user_id="admin-1",
        email="admin@example.com",
        role=role,
        account_type="registered",
    )


def _auth(role: str = "admin") -> dict[str, str]:
    return {"Authorization": f"Bearer {_token(role)}"}


def _make_text_pdf(text: str) -> bytes:
    """Build a minimal single-page PDF with a text object."""
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>"
        ),
    ]
    stream = f"BT /F1 18 Tf 72 720 Td ({text}) Tj ET".encode()
    objects.append(
        b"<< /Length "
        + str(len(stream)).encode()
        + b" >>\nstream\n"
        + stream
        + b"\nendstream"
    )
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    output = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = []
    for index, obj in enumerate(objects, start=1):
        offsets.append(len(output))
        output += f"{index} 0 obj\n".encode() + obj + b"\nendobj\n"
    xref = len(output)
    output += f"xref\n0 {len(objects) + 1}\n".encode()
    output += b"0000000000 65535 f \n"
    for offset in offsets:
        output += f"{offset:010d} 00000 n \n".encode()
    output += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref}\n%%EOF\n"
    ).encode()
    return bytes(output)


def _fake_extraction(filename: str = "syllabus.pdf") -> PdfExtraction:
    return PdfExtraction(
        filename=filename,
        content_hash="a" * 64,
        size_bytes=2048,
        pages=[PdfPage(number=1, text="Chapter 1 Arrays", used_ocr=False)],
        chunks=[
            TextChunk(index=0, page_number=1, content="Chapter 1 Arrays", token_count=3)
        ],
        topics=["Chapter 1 Arrays"],
    )


def test_upload_requires_admin_or_tutor(client):
    response = client.post(
        "/api/documents/upload",
        files={
            "file": ("syllabus.pdf", _make_text_pdf("Chapter 1"), "application/pdf")
        },
    )
    assert response.status_code == 401

    response = client.post(
        "/api/documents/upload",
        headers=_auth("student"),
        files={
            "file": ("syllabus.pdf", _make_text_pdf("Chapter 1"), "application/pdf")
        },
    )
    assert response.status_code == 403


def test_upload_persists_index_and_detects_duplicates(client, monkeypatch):
    monkeypatch.setattr(
        "modules.lecture.ocr.extract_pdf",
        lambda _bytes, filename: _fake_extraction(filename),
    )

    response = client.post(
        "/api/documents/upload",
        headers=_auth(),
        files={"file": ("syllabus.pdf", b"%PDF-1.4 fake", "application/pdf")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ready"
    assert body["chunkCount"] == 1
    assert body["pageCount"] == 1
    assert body["duplicate"] is False
    assert body["documentId"]
    assert Path(settings.api_ocr_storage_dir, "a" * 64 + ".json").is_file()

    duplicate = client.post(
        "/api/documents/upload",
        headers=_auth(),
        files={"file": ("syllabus.pdf", b"%PDF-1.4 fake", "application/pdf")},
    )
    assert duplicate.status_code == 200
    assert duplicate.json()["duplicate"] is True


def test_upload_rejects_non_pdf_and_oversized_files(client, monkeypatch):
    response = client.post(
        "/api/documents/upload",
        headers=_auth(),
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert response.status_code == 400

    monkeypatch.setattr(settings, "api_ocr_max_file_mb", 1)
    response = client.post(
        "/api/documents/upload",
        headers=_auth(),
        files={
            "file": (
                "large.pdf",
                b"%PDF-" + b"x" * (1024 * 1024 + 1),
                "application/pdf",
            )
        },
    )
    assert response.status_code == 413


def test_upload_returns_400_for_invalid_pdf(client):
    response = client.post(
        "/api/documents/upload",
        headers=_auth(),
        files={"file": ("broken.pdf", b"not really a pdf", "application/pdf")},
    )
    assert response.status_code == 400


def test_upload_persists_to_database_when_configured(client, monkeypatch):
    monkeypatch.setattr(
        "modules.lecture.ocr.extract_pdf",
        lambda _bytes, filename: _fake_extraction(filename),
    )
    monkeypatch.setattr(settings, "supabase_url", "https://example.supabase.co")
    monkeypatch.setattr(settings, "supabase_key", "test-key")

    captured: dict[str, Any] = {}

    monkeypatch.setattr(
        "modules.lecture.ocr.DatabaseService.get_document_by_content_hash",
        staticmethod(lambda _hash: None),
    )

    def _create_document(payload):
        captured["document"] = payload
        return {"id": payload["id"]}

    monkeypatch.setattr(
        "modules.lecture.ocr.DatabaseService.create_document",
        staticmethod(_create_document),
    )
    monkeypatch.setattr(
        "modules.lecture.ocr.DatabaseService.create_chunks",
        staticmethod(lambda chunks: captured.setdefault("chunks", chunks)),
    )

    response = client.post(
        "/api/documents/upload",
        headers=_auth(),
        files={"file": ("syllabus.pdf", b"%PDF-1.4 fake", "application/pdf")},
    )
    assert response.status_code == 200
    assert captured["document"]["content_hash"] == "a" * 64
    assert captured["chunks"][0]["document_id"] == captured["document"]["id"]
