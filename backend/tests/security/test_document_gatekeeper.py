from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from modules.api.__main__ import app
from modules.authenticate.dependencies import get_current_user
from services.rag import document_gatekeeper as gk
from services.rag import ingestion
from services.rag import roadmap_pipeline


@pytest.fixture
def auth_override():
    app.dependency_overrides[get_current_user] = lambda: {
        "id": "user-test-1",
        "email": "student@hcmus.edu.vn",
        "role": "user",
    }
    try:
        yield
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def _mock_owned_group(monkeypatch):
    from modules.lecture import groups as groups_mod

    monkeypatch.setattr(
        groups_mod,
        "_require_owned_group",
        lambda group_id, user_id: ({"id": group_id, "user_id": user_id, "name": "Test Course"}, None),
    )


def test_layer1_rejects_zero_chunks_and_short_text(client, auth_override, monkeypatch):
    res_zero = gk.validate_academic_document(
        filename="scan_empty.pdf",
        text="A" * 500,
        chunks=[],
    )
    assert res_zero.is_valid is False
    assert res_zero.layer_rejected == 1
    assert "Insufficient academic text extracted (0 chunks or too short)" in res_zero.reason

    res_short = gk.validate_academic_document(
        filename="too_short.pdf",
        text="Short image OCR text",
        chunks=[{"content": "Short image OCR text"}],
    )
    assert res_short.is_valid is False
    assert res_short.layer_rejected == 1

    from modules.lecture import groups as groups_mod

    _mock_owned_group(monkeypatch)
    monkeypatch.setattr(groups_mod, "extract_pdf_pages", lambda _b: ([], 1))
    monkeypatch.setattr(groups_mod, "chunk_pages", lambda _p, file_hash="": [])
    create_mock = MagicMock()
    monkeypatch.setattr(groups_mod.DatabaseService, "create_document", create_mock)

    resp = client.post(
        "/api/groups/grp-1/documents",
        files={"file": ("empty_scan.pdf", b"%PDF-1.4 fake", "application/pdf")},
        data={"role": "lecture"},
    )
    assert resp.status_code == 422
    err_msg = resp.json().get("detail") or resp.json().get("message") or ""
    assert "0 chunks" in err_msg
    create_mock.assert_not_called()


def test_layer2_rejects_sv5t_certificate_with_university_name(client, auth_override, monkeypatch):
    cert_text = (
        "ĐẠI HỌC QUỐC GIA TP. HỒ CHÍ MINH — TRƯỜNG ĐẠI HỌC KHOA HỌC TỰ NHIÊN "
        "KHOA CÔNG NGHỆ THÔNG TIN. GIẤY CHỨNG NHẬN hoàn thành chương trình Kỹ năng số "
        "dành cho Sinh viên 5 Tốt năm học 2025-2026. Chứng nhận sinh viên Nguyễn Văn A "
        "đã hoàn thành xuất sắc các tiêu chí chuyển đổi số và công nghệ thông tin cơ bản. "
        "Mã tra cứu: HCMUS-SV5T-2026-00981. Ký tên và đóng dấu xác nhận của Ban tổ chức."
    )
    chunks = [{"content": cert_text}]

    llm_mock = MagicMock()
    monkeypatch.setattr(gk, "call_llm_json", llm_mock)

    res = gk.validate_academic_document(
        filename="[SV5T] GCN KỸ NĂNG SỐ - HCMUS.pdf",
        text=cert_text,
        chunks=chunks,
    )
    assert res.is_valid is False
    assert res.layer_rejected == 2
    assert "personal or administrative document" in res.reason
    llm_mock.assert_not_called()

    from modules.lecture import groups as groups_mod

    _mock_owned_group(monkeypatch)
    monkeypatch.setattr(groups_mod, "extract_pdf_pages", lambda _b: ([(1, cert_text)], 1))
    monkeypatch.setattr(groups_mod, "chunk_pages", lambda _p, file_hash="": chunks)
    create_mock = MagicMock()
    monkeypatch.setattr(groups_mod.DatabaseService, "create_document", create_mock)

    resp = client.post(
        "/api/groups/grp-1/documents",
        files={"file": ("[SV5T] GCN KỸ NĂNG SỐ.pdf", b"%PDF-1.4 cert", "application/pdf")},
        data={"role": "lecture"},
    )
    assert resp.status_code == 422
    err_msg = resp.json().get("detail") or resp.json().get("message") or ""
    assert "personal or administrative document" in err_msg
    create_mock.assert_not_called()


def test_layer2_and_layer3_reject_invoice_and_cv(client, auth_override, monkeypatch):
    invoice_text = (
        "HÓA ĐƠN GIÁ TRỊ GIA TĂNG (VAT INVOICE) - Công ty TNHH Dịch vụ Cloud Việt Nam. "
        "Số hóa đơn: 00045123. Ngày lập: 10/12/2026. Mã tra cứu: INV-9928172. "
        "Khách hàng: Nguyễn Văn B. Nội dung thanh toán: Thuê máy chủ tháng 12/2026, "
        "tổng tiền thanh toán 2.500.000 VNĐ đã bao gồm thuế VAT 10%. "
        "Quý khách vui lòng kiểm tra kỹ thông tin trước khi thanh toán và lưu giữ biên lai."
    )
    res_invoice = gk.validate_academic_document(
        filename="hoa_don_thang12.pdf",
        text=invoice_text,
        chunks=[{"content": invoice_text}],
    )
    assert res_invoice.is_valid is False
    assert res_invoice.layer_rejected == 2

    cv_text = (
        "NGUYEN VAN C — Software Engineer Profile. Contact: c@example.com, GitHub: github.com/nguyenvanc. "
        "Education: B.S. in Computer Science, VNU-HCM University of Science (GPA 3.8/4.0). "
        "Work Experience: Backend Intern at TechCorp (2025-2026) working with Python, FastAPI, PostgreSQL, Docker. "
        "Projects: Built an e-commerce REST API and real-time chat application with WebSockets. "
        "Skills: Python, TypeScript, React, SQL, Git, Linux. Languages: English (IELTS 7.5), Vietnamese."
    )
    monkeypatch.setattr(
        gk,
        "call_llm_json",
        lambda **kwargs: {
            "is_study_material": False,
            "doc_type": "resume",
            "confidence": 0.96,
            "reason": "This file is a personal resume/CV rather than academic study material.",
        },
    )

    from modules.lecture import groups as groups_mod

    _mock_owned_group(monkeypatch)
    monkeypatch.setattr(groups_mod, "extract_pdf_pages", lambda _b: ([(1, cv_text)], 1))
    monkeypatch.setattr(groups_mod, "chunk_pages", lambda _p, file_hash="": [{"content": cv_text}])
    create_mock = MagicMock()
    monkeypatch.setattr(groups_mod.DatabaseService, "create_document", create_mock)

    resp = client.post(
        "/api/groups/grp-1/documents",
        files={"file": ("NguyenVanC_Profile.pdf", b"%PDF-1.4 cv", "application/pdf")},
        data={"role": "lecture"},
    )
    assert resp.status_code == 422
    err_msg = resp.json().get("detail") or resp.json().get("message") or ""
    assert "CV" in err_msg
    create_mock.assert_not_called()

    monkeypatch.setattr(gk, "call_llm_json", MagicMock(side_effect=ValueError("invalid json")))
    res_fail_closed = gk.validate_academic_document(
        filename="ambiguous.pdf",
        text=cv_text,
        chunks=[{"content": cv_text}],
    )
    assert res_fail_closed.is_valid is False
    assert res_fail_closed.layer_rejected == 3
    assert "does not appear to be valid academic study material" in res_fail_closed.reason


def test_real_lecture_or_syllabus_passes_gatekeeper(client, auth_override, monkeypatch):
    syllabus_text = (
        "ĐỀ CƯƠNG MÔN HỌC: CẤU TRÚC DỮ LIỆU VÀ GIẢI THUẬT (CSC10004). "
        "Learning Outcomes: Sinh viên hiểu và cài đặt được danh sách liên kết, ngăn xếp, hàng đợi, "
        "cây nhị phân tìm kiếm, cây AVL, bảng băm và đồ thị. "
        "Chương 1: Phân tích độ phức tạp thuật toán (Big-O, Omega, Theta) và đệ quy. "
        "Chương 2: Các thuật toán sắp xếp nâng cao (Merge Sort, Quick Sort, Heap Sort) và tìm kiếm. "
        "Chương 3: Cây tìm kiếm nhị phân cân bằng và các phép quay cây AVL."
    )
    chunks = [{"content": syllabus_text, "page_number": 1, "chunk_index": 0, "file_hash": "hash-ok"}]

    monkeypatch.setattr(
        gk,
        "call_llm_json",
        lambda **kwargs: {
            "is_study_material": True,
            "doc_type": "syllabus",
            "confidence": 0.95,
            "reason": "Valid university course syllabus with learning outcomes and chapter outline.",
        },
    )

    res = gk.validate_academic_document(
        filename="CSC10004_Syllabus.pdf",
        text=syllabus_text,
        chunks=chunks,
    )
    assert res.is_valid is True
    assert res.layer_rejected is None
    assert res.doc_type == "syllabus"

    from modules.lecture import groups as groups_mod

    _mock_owned_group(monkeypatch)
    monkeypatch.setattr(groups_mod, "extract_pdf_pages", lambda _b: ([(1, syllabus_text)], 1))
    monkeypatch.setattr(groups_mod, "chunk_pages", lambda _p, file_hash="": chunks)
    monkeypatch.setattr(groups_mod.DatabaseService, "has_chunks_for_hash", lambda _h: 0)
    monkeypatch.setattr(
        groups_mod.DatabaseService,
        "create_document",
        lambda payload: {"id": "doc-ok-1", **payload},
    )
    monkeypatch.setattr(groups_mod, "process_uploaded_pdf_background", lambda *args, **kwargs: None)

    resp = client.post(
        "/api/groups/grp-1/documents",
        files={"file": ("CSC10004_Syllabus.pdf", b"%PDF-1.4 syllabus", "application/pdf")},
        data={"role": "syllabus"},
    )
    assert resp.status_code in (200, 201)
    assert resp.json()["document"]["id"] == "doc-ok-1"


def test_background_ingestion_gatekeeper_rollbacks_on_reject(monkeypatch):
    delete_doc_mock = MagicMock()
    delete_chunks_mock = MagicMock()
    monkeypatch.setattr(ingestion, "extract_pdf_pages", lambda _b: ([], 1))
    monkeypatch.setattr(ingestion, "chunk_pages", lambda _p, file_hash="": [])
    monkeypatch.setattr(ingestion.DatabaseService, "delete_document_in_group", delete_doc_mock)
    monkeypatch.setattr(ingestion.DatabaseService, "delete_chunks_by_file_hash", delete_chunks_mock)

    with pytest.raises(HTTPException) as exc_info:
        ingestion.process_uploaded_pdf_background(
            doc_id="doc-bad-1",
            file_bytes=b"%PDF-1.4 empty",
            file_hash="hash-bad",
            role="lecture",
            group_id="grp-1",
            file_name="empty.pdf",
        )

    assert exc_info.value.status_code == 422
    delete_doc_mock.assert_called_once_with("doc-bad-1", "grp-1")
    delete_chunks_mock.assert_called_once_with("hash-bad")


def test_roadmap_pipeline_blocks_zero_chunks_and_fixes_grounding(monkeypatch):
    monkeypatch.setattr(
        roadmap_pipeline.DatabaseService,
        "get_group_by_id",
        lambda gid: {"id": gid, "user_id": "u-1", "name": "OOP"},
    )
    monkeypatch.setattr(
        roadmap_pipeline.DatabaseService,
        "get_documents_by_group",
        lambda gid: [{"id": "d-1", "name": "empty.pdf", "role": "lecture", "chunks_count": 0}],
    )
    llm_mock = MagicMock()
    monkeypatch.setattr(roadmap_pipeline, "call_llm_json", llm_mock)

    with pytest.raises(HTTPException) as exc_info:
        roadmap_pipeline.generate_group_skeleton("grp-empty", "u-1")

    assert exc_info.value.status_code == 422
    assert "No valid academic content found (0 chunks)" in exc_info.value.detail
    llm_mock.assert_not_called()

    monkeypatch.setattr(
        roadmap_pipeline.DatabaseService,
        "get_roadmap_nodes_by_group",
        lambda gid: [
            {
                "id": "node-zero-match",
                "label": "Node Zero Match",
                "description": "Mapped doc but 0 matches",
                "grounding_status": "ungrounded",
                "socratic_profile": {"source_file_hashes": ["hash-indexed"]},
            },
            {
                "id": "node-with-match",
                "label": "Node With Match",
                "description": "Has real match",
                "grounding_status": "ungrounded",
                "socratic_profile": {"source_file_hashes": ["hash-indexed"]},
            },
        ],
    )
    monkeypatch.setattr(
        roadmap_pipeline.DatabaseService,
        "get_documents_by_group",
        lambda gid: [
            {"id": "d-2", "file_hash": "hash-indexed", "status": "indexed", "chunks_count": 10}
        ],
    )
    monkeypatch.setattr(roadmap_pipeline, "embed_batch", lambda qs: [[0.1, 0.2] for _ in qs])

    def _fake_match(group_id, query_embedding, threshold, match_count, node_id):
        if node_id == "node-with-match":
            return [{"content": "real chunk", "similarity": 0.82}]
        return []

    monkeypatch.setattr(roadmap_pipeline.DatabaseService, "match_group_chunks", _fake_match)
    bulk_mock = MagicMock()
    monkeypatch.setattr(roadmap_pipeline.DatabaseService, "bulk_update_nodes_grounding", bulk_mock)

    updates = roadmap_pipeline.evaluate_group_grounding("grp-ground", only_ungrounded=False)
    assert updates["node-zero-match"] == "ungrounded"
    assert updates["node-with-match"] == "grounded"
