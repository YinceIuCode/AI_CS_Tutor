from types import SimpleNamespace
from typing import Self
from unittest.mock import MagicMock

import httpx
import pytest
from fastapi.testclient import TestClient

from modules.api.__main__ import app
from modules.common.config import settings
from services.ai.client import AIService, _build_user_prompt, _fallback_reply
from services.database import DatabaseService, DatabaseUnavailableError


@pytest.fixture(autouse=True)
def _settings(monkeypatch):
    monkeypatch.setattr(settings, "gemini_key", "")
    monkeypatch.setattr(settings, "api_ai_model", "gemini-test")
    monkeypatch.setattr(settings, "api_ai_timeout_seconds", 1.0)
    DatabaseService.reset_default_instance()
    yield
    DatabaseService.reset_default_instance()


@pytest.fixture
def client():
    return TestClient(app)


def test_fallback_reply_prefers_progressive_hints():
    profile = {
        "progressiveHints": [
            {"content": "What invariant must hold after each insertion?"},
            "A later hint",
        ]
    }
    reply = _fallback_reply(profile, "Why does my tree break?")
    assert reply == "What invariant must hold after each insertion?"


def test_fallback_reply_uses_key_invariants():
    profile = {"keyInvariants": ["left < root", "right > root"]}
    reply = _fallback_reply(profile, "How do I rotate?")
    assert "left < root" in reply
    assert "boundary case" in reply


def test_fallback_reply_defaults_without_profile():
    reply = _fallback_reply({}, "How do I start?")
    assert "smallest input" in reply
    assert "How do I start?" in reply


def test_build_user_prompt_accepts_camel_and_snake_case():
    prompt = _build_user_prompt(
        topic_label="Trees",
        task_title="Rotate",
        student_code="int main(){}",
        student_question="Why?",
        error_log="segfault",
        socratic_profile={
            "key_invariants": ["balance"],
            "primary_slide_reference": "Slide 4",
        },
    )
    assert "Topic: Trees" in prompt
    assert "balance" in prompt
    assert "Slide 4" in prompt
    assert "segfault" in prompt


def test_generate_guidance_uses_fallback_without_key():
    result = AIService.generate_socratic_guidance(
        topic_label="Trees",
        task_title="Rotate",
        student_code="",
        student_question="Why?",
        socratic_profile={"keyInvariants": ["balance"]},
    )
    assert result["source"] == "socratic_engine"
    assert "balance" in result["reply"]


def test_generate_guidance_returns_gemini_reply(monkeypatch):
    monkeypatch.setattr(settings, "gemini_key", "test-key")

    captured: dict = {}

    class FakeResponse:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {
                "candidates": [
                    {"content": {"parts": [{"text": "What does the root represent?"}]}}
                ]
            }

    class FakeClient:
        def __init__(self, *, timeout: float) -> None:
            captured["timeout"] = timeout

        def __enter__(self) -> Self:
            return self

        def __exit__(self, *args) -> None:
            return None

        def post(self, url: str, **kwargs):
            captured["url"] = url
            captured["json"] = kwargs["json"]
            captured["params"] = kwargs["params"]
            return FakeResponse()

    monkeypatch.setattr("services.ai.client.httpx.Client", FakeClient)

    result = AIService.generate_socratic_guidance(
        topic_label="Trees",
        task_title="Rotate",
        student_code="int main(){}",
        student_question="Why?",
    )
    assert result == {
        "reply": "What does the root represent?",
        "source": "gemini",
    }
    assert captured["params"] == {"key": "test-key"}
    assert "gemini-test" in captured["url"]
    assert captured["timeout"] == 1.0


def test_generate_guidance_falls_back_on_http_error(monkeypatch):
    monkeypatch.setattr(settings, "gemini_key", "test-key")

    class FailingClient:
        def __init__(self, *, timeout: float) -> None:
            pass

        def __enter__(self) -> Self:
            return self

        def __exit__(self, *args) -> None:
            return None

        def post(self, *args, **kwargs):
            raise httpx.ConnectError("network down")

    monkeypatch.setattr("services.ai.client.httpx.Client", FailingClient)

    result = AIService.generate_socratic_guidance(
        topic_label="Trees",
        task_title="Rotate",
        student_code="",
        student_question="Why?",
    )
    assert result["source"] == "socratic_engine"


def test_generate_guidance_falls_back_on_empty_candidate(monkeypatch):
    monkeypatch.setattr(settings, "gemini_key", "test-key")

    class EmptyClient:
        def __init__(self, *, timeout: float) -> None:
            pass

        def __enter__(self) -> Self:
            return self

        def __exit__(self, *args) -> None:
            return None

        def post(self, *args, **kwargs):
            response = MagicMock()
            response.json.return_value = {"candidates": []}
            return response

    monkeypatch.setattr("services.ai.client.httpx.Client", EmptyClient)

    result = AIService.generate_socratic_guidance(
        topic_label="Trees",
        task_title="Rotate",
        student_code="",
        student_question="Why?",
    )
    assert result["source"] == "socratic_engine"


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


def test_tutor_chat_ignores_unexpected_provider_response(monkeypatch):
    monkeypatch.setattr(settings, "gemini_key", "test-key")

    class BrokenClient:
        def __init__(self, *, timeout: float) -> None:
            pass

        def __enter__(self) -> Self:
            return self

        def __exit__(self, *args) -> None:
            return None

        def post(self, *args, **kwargs):
            response = MagicMock()
            response.json.return_value = SimpleNamespace(candidates=None)
            return response

    monkeypatch.setattr("services.ai.client.httpx.Client", BrokenClient)
    result = AIService.generate_socratic_guidance(
        topic_label="Trees",
        task_title="Rotate",
        student_code="",
        student_question="Why?",
    )
    assert result["source"] == "socratic_engine"
