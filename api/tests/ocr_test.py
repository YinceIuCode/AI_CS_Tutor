from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter

from modules.api.__main__ import app
from modules.authenticate.security import create_access_token
from modules.common.config import settings
from modules.common.error import InvalidDocumentError, OcrUnavailableError
from services.ingestion import pdf as pdf_module
from services.ingestion.pdf import (
    PdfExtraction,
    PdfPage,
    TextChunk,
    course_title_from_filename,
    extract_pdf,
    format_file_size,
    safe_filename,
)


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
    yield


@pytest.fixture
def client():
    return TestClient(app)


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


def _blank_pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    buffer = BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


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


def test_extract_pdf_native_text_and_topics():
    extraction = extract_pdf(
        _make_text_pdf("Chapter 1 Introduction to Arrays"),
        "CS101_DSA.pdf",
    )
    assert extraction.page_count == 1
    assert extraction.ocr_used is False
    assert "Chapter 1" in extraction.text
    assert extraction.chunks
    assert extraction.topics == ["Chapter 1 Introduction to Arrays"]
    assert extraction.content_hash


def test_extract_pdf_selective_ocr(monkeypatch):
    monkeypatch.setattr(pdf_module, "_tesseract_available", lambda: True)
    monkeypatch.setattr(
        pdf_module,
        "_ocr_pages",
        lambda _bytes, *, page_numbers, language: {1: "OCR recovered chapter text"},
    )
    extraction = extract_pdf(_blank_pdf(), "scanned.pdf", min_text_chars=10)
    assert extraction.ocr_used is True
    assert extraction.pages[0].used_ocr is True
    assert "OCR recovered" in extraction.pages[0].text


def test_extract_pdf_raises_when_ocr_unavailable(monkeypatch):
    monkeypatch.setattr(pdf_module, "_tesseract_available", lambda: False)
    with pytest.raises(OcrUnavailableError):
        extract_pdf(_blank_pdf(), "scanned.pdf", min_text_chars=10)


def test_extract_pdf_raises_when_ocr_returns_no_text(monkeypatch):
    monkeypatch.setattr(pdf_module, "_tesseract_available", lambda: True)
    monkeypatch.setattr(
        pdf_module,
        "_ocr_pages",
        lambda _bytes, *, page_numbers, language: {},
    )
    with pytest.raises(OcrUnavailableError):
        extract_pdf(_blank_pdf(), "scanned.pdf", min_text_chars=10)


def test_extract_pdf_rejects_invalid_documents():
    with pytest.raises(InvalidDocumentError):
        extract_pdf(b"not a pdf", "fake.pdf")
    with pytest.raises(InvalidDocumentError):
        extract_pdf(b"", "empty.pdf")


def test_chunking_preserves_pages_and_overlap():
    pages = [
        PdfPage(number=1, text="A" * 250),
        PdfPage(number=2, text="B" * 50),
    ]
    chunks = pdf_module._chunk_pages(pages, chunk_size=100, overlap=20)
    assert len(chunks) >= 3
    assert chunks[0].page_number == 1
    assert chunks[-1].page_number == 2
    assert chunks[0].token_count > 0


def test_helpers():
    assert format_file_size(512) == "512 B"
    assert format_file_size(2048) == "2.0 KB"
    assert format_file_size(2 * 1024 * 1024) == "2.0 MB"
    assert safe_filename("../../etc/passwd") == "passwd"
    assert safe_filename(None) == "syllabus.pdf"
    assert course_title_from_filename("CS101_DSA_Syllabus.pdf").startswith("CS101")
    assert course_title_from_filename("CS102_OOP.pdf").startswith("CS102")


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
