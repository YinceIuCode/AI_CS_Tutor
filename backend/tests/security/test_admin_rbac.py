import pytest
from fastapi.testclient import TestClient

from modules.api.__main__ import app
from modules.authenticate import security
from modules.authenticate.security import create_access_token
from services.database import DatabaseService


@pytest.fixture(autouse=True)
def _reset_state(monkeypatch):
    DatabaseService.reset_default_instance()
    monkeypatch.setattr(security, "JWT_SECRET_KEY", "test-secret-key-for-admin-tests-32b")
    monkeypatch.setattr(security, "JWT_ALGORITHM", "HS256")
    yield
    DatabaseService.reset_default_instance()


@pytest.fixture
def client():
    return TestClient(app)


def _auth_header_for(monkeypatch, user_id: str, role: str) -> dict[str, str]:
    user_record = {
        "id": user_id,
        "email": f"{role}@example.com",
        "full_name": f"Test {role.title()}",
        "role": role,
        "account_type": "registered",
        "is_active": True,
    }
    monkeypatch.setattr(
        DatabaseService,
        "get_user_by_id",
        staticmethod(lambda uid: user_record if uid == user_id else None),
    )
    token = create_access_token(user_id, user_record["email"], role)
    return {"Authorization": f"Bearer {token}"}


def test_documents_endpoint_enforces_admin_rbac(client, monkeypatch):
    unauth = client.get("/api/documents")
    assert unauth.status_code == 401

    student_headers = _auth_header_for(monkeypatch, "student-1", "student")
    forbidden = client.get("/api/documents", headers=student_headers)
    assert forbidden.status_code == 403

    admin_headers = _auth_header_for(monkeypatch, "admin-1", "admin")
    monkeypatch.setattr(
        DatabaseService,
        "list_table_rows",
        staticmethod(lambda table: [{"id": "doc-1", "name": "DSA.pdf"}] if table == "knowledge_documents" else []),
    )
    ok = client.get("/api/documents", headers=admin_headers)
    assert ok.status_code == 200
    body = ok.json()
    assert body["success"] is True
    assert len(body["documents"]) == 1


def test_admin_inspect_respects_theory_only_nodes_and_course_groups(client, monkeypatch):
    admin_headers = _auth_header_for(monkeypatch, "admin-1", "admin")

    fake_tables = {
        "users": [{"id": "admin-1", "role": "admin"}],
        "course_groups": [{"id": "grp-mmt", "name": "MMT"}],
        "knowledge_documents": [{"id": "doc-1", "name": "MMT_W1.pdf"}],
        "document_chunks": [],
        "roadmap_nodes": [
            {
                "id": "node-theory",
                "title": "OSI Model Overview",
                "group_id": "grp-mmt",
                "document_id": None,
                "has_coding": False,
                "prerequisites": [],
            },
            {
                "id": "node-coding-incomplete",
                "title": "Binary Search Implementation",
                "group_id": "grp-mmt",
                "document_id": None,
                "has_coding": True,
                "prerequisites": [],
            },
        ],
        "tasks": [
            {"id": "t1", "node_id": "node-theory", "task_type": "theory"},
            {"id": "t2", "node_id": "node-theory", "task_type": "quiz"},
            {"id": "t3", "node_id": "node-coding-incomplete", "task_type": "theory"},
            {"id": "t4", "node_id": "node-coding-incomplete", "task_type": "quiz"},
        ],
        "user_progress": [],
        "submissions": [],
    }

    monkeypatch.setattr(
        DatabaseService,
        "list_table_rows",
        staticmethod(lambda table: fake_tables.get(table, [])),
    )

    resp = client.get("/api/admin/inspect", headers=admin_headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["success"] is True

    orphan_ids = [n["id"] for n in body["audit"]["orphanNodes"]]
    assert "node-theory" not in orphan_ids
    assert "node-coding-incomplete" not in orphan_ids

    incomplete_ids = [n["id"] for n in body["audit"]["incompleteNodes"]]
    assert "node-theory" not in incomplete_ids
    assert "node-coding-incomplete" in incomplete_ids


def test_admin_ai_status_returns_runtime_config_and_chunk_stats(client, monkeypatch):
    admin_headers = _auth_header_for(monkeypatch, "admin-1", "admin")

    fake_tables = {
        "knowledge_documents": [
            {"id": "doc-1", "name": "DSA_W1.pdf"},
            {"id": "doc-2", "name": "DSA_W2.pdf"},
        ],
        "document_chunks": [
            {"id": "c1", "content_hash": "hash-a"},
            {"id": "c2", "content_hash": "hash-b"},
            {"id": "c3", "content_hash": "hash-a"},
        ],
    }

    monkeypatch.setattr(
        DatabaseService,
        "list_table_rows",
        staticmethod(lambda table: fake_tables.get(table, [])),
    )

    resp = client.get("/api/admin/ai-status", headers=admin_headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["success"] is True

    models = body["models"]
    assert "embedding_model" in models
    assert "embedding_num_gpu" in models
    assert "fast_llm_model" in models
    assert "strong_llm_model" in models
    assert "use_external_llm" in models
    assert "external_fallback_to_ollama" in models

    stats = body["stats"]
    assert stats["documents_count"] == 2
    assert stats["chunks_count"] == 3
    assert stats["unique_content_hashes"] == 2
    assert stats["dedup_saved_chunks"] == 1
