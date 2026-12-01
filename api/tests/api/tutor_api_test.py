"""HTTP tests for the Socratic tutor endpoint."""

import pytest

from modules.common.config import settings
from services.database import DatabaseService, DatabaseUnavailableError


@pytest.fixture(autouse=True)
def _settings(monkeypatch):
    monkeypatch.setattr(settings, "gemini_key", "")
    DatabaseService.reset_default_instance()
    yield
    DatabaseService.reset_default_instance()


def test_tutor_chat_returns_guidance(client, monkeypatch):
    task = {"id": "task-1", "node_id": "node-1", "title": "Rotate"}
    node = {
        "id": "node-1",
        "label": "AVL Trees",
        "socratic_profile": {"keyInvariants": ["balance factor in [-1, 1]"]},
    }
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )
    monkeypatch.setattr(
        DatabaseService, "get_roadmap_node_by_id", staticmethod(lambda _id: node)
    )

    response = client.post(
        "/api/tutor/chat",
        json={
            "taskId": "task-1",
            "studentCode": "int main(){}",
            "studentMessage": "Why does my tree break?",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "socratic_engine"
    assert "balance factor" in body["reply"]


def test_tutor_chat_returns_404_for_unknown_task(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: None)
    )
    response = client.post(
        "/api/tutor/chat",
        json={"taskId": "missing", "studentMessage": "Help"},
    )
    assert response.status_code == 404


def test_tutor_chat_returns_503_on_database_error(client, monkeypatch):
    def _raise(_id):
        raise DatabaseUnavailableError("down")

    monkeypatch.setattr(DatabaseService, "get_task_by_id", staticmethod(_raise))
    response = client.post(
        "/api/tutor/chat",
        json={"taskId": "task-1", "studentMessage": "Help"},
    )
    assert response.status_code == 503


def test_tutor_chat_ignores_missing_node_lookup(client, monkeypatch):
    task = {"id": "task-1", "node_id": "node-1", "title": "Rotate"}
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )

    def _raise(_id):
        raise DatabaseUnavailableError("down")

    monkeypatch.setattr(DatabaseService, "get_roadmap_node_by_id", staticmethod(_raise))
    response = client.post(
        "/api/tutor/chat",
        json={"taskId": "task-1", "studentMessage": "Help"},
    )
    assert response.status_code == 200


def test_tutor_chat_validates_payload(client):
    response = client.post("/api/tutor/chat", json={"taskId": "task-1"})
    assert response.status_code == 422

    response = client.post(
        "/api/tutor/chat",
        json={"taskId": "task-1", "studentMessage": ""},
    )
    assert response.status_code == 422


def test_tutor_chat_passes_error_log_and_question(client, monkeypatch):
    task = {"id": "task-1", "node_id": "node-1", "title": "Rotate"}
    node = {"id": "node-1", "label": "Trees", "socratic_profile": {}}
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )
    monkeypatch.setattr(
        DatabaseService, "get_roadmap_node_by_id", staticmethod(lambda _id: node)
    )
    captured: dict = {}

    def _fake_generate(**kwargs):
        captured.update(kwargs)
        return {"reply": "hint", "source": "socratic_engine"}

    monkeypatch.setattr(
        "modules.lecture.tutor.AIService.generate_socratic_guidance",
        staticmethod(_fake_generate),
    )

    response = client.post(
        "/api/tutor/chat",
        json={
            "taskId": "task-1",
            "studentCode": "code",
            "studentMessage": "Why?",
            "errorLog": "segfault",
        },
    )
    assert response.status_code == 200
    assert captured["error_log"] == "segfault"
    assert captured["student_question"] == "Why?"
    assert captured["topic_label"] == "Trees"


def test_tutor_chat_uses_task_title_when_node_missing(client, monkeypatch):
    task = {"id": "task-1", "title": "Rotate"}
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )
    captured: dict = {}

    def _fake_generate(**kwargs):
        captured.update(kwargs)
        return {"reply": "hint", "source": "socratic_engine"}

    monkeypatch.setattr(
        "modules.lecture.tutor.AIService.generate_socratic_guidance",
        staticmethod(_fake_generate),
    )
    response = client.post(
        "/api/tutor/chat",
        json={"taskId": "task-1", "studentMessage": "Why?"},
    )
    assert response.status_code == 200
    assert captured["topic_label"] == "Rotate"
