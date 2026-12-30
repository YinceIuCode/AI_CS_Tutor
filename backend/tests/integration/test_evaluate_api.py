from pathlib import Path
from typing import Any

import pytest

from modules.authenticate.security import create_access_token
from modules.common.config import settings
from services.database import DatabaseQueryError, DatabaseService


@pytest.fixture(autouse=True)
def _judge_settings(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(settings, "api_judge_backend", "process")
    monkeypatch.setattr(settings, "api_judge_temp_dir", tmp_path / "judge")
    monkeypatch.setattr(settings, "api_judge_time_limit", 2.0)
    monkeypatch.setattr(settings, "api_judge_compile_time_limit", 10.0)
    monkeypatch.setattr(settings, "api_judge_memory", 256)
    monkeypatch.setattr(settings, "api_judge_compile_memory", 512)
    monkeypatch.setattr(settings, "api_jwt_key", "test-secret-key-for-judge-api-32b")
    monkeypatch.setattr(settings, "api_jwt_algorithm", "HS256")
    DatabaseService.reset_default_instance()
    yield
    DatabaseService.reset_default_instance()


def _auth() -> dict[str, str]:
    token = create_access_token(
        user_id="user-1",
        email="user@example.com",
        role="student",
        account_type="registered",
    )
    return {"Authorization": f"Bearer {token}"}


def _coding_task(*, include_hidden: bool = True) -> dict[str, Any]:
    test_cases = [
        {"input": "2 3\n", "expected": "5\n", "isPublic": True, "label": "sample"},
    ]
    if include_hidden:
        test_cases.append(
            {
                "input": "10 20\n",
                "expected": "30\n",
                "isPublic": False,
                "label": "hidden",
            }
        )
    return {
        "id": "task-1",
        "node_id": "node-1",
        "task_type": "coding",
        "title": "Add two numbers",
        "content": {
            "initialCode": "a, b = map(int, input().split())",
            "testCases": test_cases,
            "analysis": {"timeComplexity": "O(1)", "spaceComplexity": "O(1)"},
            "visualization": {"badge": "Stack"},
        },
    }


def test_code_run_uses_public_cases_only(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda _id: _coding_task()),
    )

    response = client.post(
        "/exercise/runs",
        headers=_auth(),
        json={
            "taskId": "task-1",
            "code": "a, b = map(int, input().split())\nprint(a + b)\n",
            "language": "python",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["action"] == "run"
    assert body["verdict"] == "AC"
    assert body["passedCount"] == 1
    assert body["totalCount"] == 1
    assert body["testCases"][0]["input"] == "2 3\n"


def test_code_run_reports_wrong_answer(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda _id: _coding_task(include_hidden=False)),
    )
    response = client.post(
        "/exercise/runs",
        headers=_auth(),
        json={
            "taskId": "task-1",
            "code": "print(0)\n",
            "language": "python",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["verdict"] == "WA"
    assert body["errorType"] == "Wrong Answer"


def test_code_run_returns_404_and_400(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: None)
    )
    response = client.post(
        "/exercise/runs",
        headers=_auth(),
        json={"taskId": "missing", "code": "print(1)", "language": "python"},
    )
    assert response.status_code == 404

    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(
            lambda _id: {
                "id": "t",
                "task_type": "theory",
                "content": {},
            }
        ),
    )
    response = client.post(
        "/exercise/runs",
        headers=_auth(),
        json={"taskId": "t", "code": "print(1)", "language": "python"},
    )
    assert response.status_code == 400


def test_code_run_rejects_unsupported_language_and_empty_source(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda _id: _coding_task()),
    )
    response = client.post(
        "/exercise/runs",
        headers=_auth(),
        json={"taskId": "task-1", "code": "print(1)", "language": "rust"},
    )
    assert response.status_code == 400

    response = client.post(
        "/exercise/runs",
        headers=_auth(),
        json={"taskId": "task-1", "code": "   ", "language": "python"},
    )
    assert response.status_code == 422


def test_code_run_requires_test_cases(client, monkeypatch):
    task = _coding_task()
    task["content"]["testCases"] = []
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )
    response = client.post(
        "/exercise/runs",
        headers=_auth(),
        json={"taskId": "task-1", "code": "print(1)", "language": "python"},
    )
    assert response.status_code == 422


def test_code_submit_requires_authentication(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda _id: _coding_task()),
    )
    response = client.post(
        "/exercise/submissions",
        json={"taskId": "task-1", "code": "print(1)", "language": "python"},
    )
    assert response.status_code == 401


def test_code_submit_masks_hidden_cases_and_persists(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda _id: _coding_task()),
    )
    captured: dict[str, Any] = {}

    def _record(payload):
        captured["submission"] = payload
        return {"id": "sub-1"}

    monkeypatch.setattr(DatabaseService, "record_submission", staticmethod(_record))
    monkeypatch.setattr(
        DatabaseService,
        "mark_task_completed",
        staticmethod(lambda *args: captured.setdefault("completed", args)),
    )

    response = client.post(
        "/exercise/submissions",
        headers=_auth(),
        json={
            "taskId": "task-1",
            "code": "a, b = map(int, input().split())\nprint(a + b)\n",
            "language": "python",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["verdict"] == "AC"
    assert body["submissionId"] == "sub-1"
    assert body["recorded"] is True
    assert body["complexity"]["timeComplexity"] == "O(1)"

    hidden = [case for case in body["testCases"] if case.get("hidden")]
    assert len(hidden) == 1
    assert hidden[0]["input"] == ""
    assert hidden[0]["expected"] == ""
    assert hidden[0]["actual"] == ""

    submission = captured["submission"]
    assert submission["user_id"] == "user-1"
    assert submission["status"] == "success"
    assert submission["passed_test_cases"] == 2
    assert captured["completed"] == ("user-1", "task-1", True)


def test_code_submit_does_not_complete_task_on_failure(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda _id: _coding_task(include_hidden=False)),
    )
    captured: dict[str, Any] = {}
    monkeypatch.setattr(
        DatabaseService,
        "record_submission",
        staticmethod(lambda payload: captured.setdefault("submission", payload)),
    )

    def _mark(*_args):
        captured["completed"] = True

    monkeypatch.setattr(DatabaseService, "mark_task_completed", staticmethod(_mark))

    response = client.post(
        "/exercise/submissions",
        headers=_auth(),
        json={"taskId": "task-1", "code": "print(0)", "language": "python"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["verdict"] == "WA"
    assert "completed" not in captured
    assert captured["submission"]["status"] == "failed"


def test_code_submit_tolerates_persistence_failure(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda _id: _coding_task(include_hidden=False)),
    )

    def _fail(_payload):
        raise DatabaseQueryError("db down")

    monkeypatch.setattr(DatabaseService, "record_submission", staticmethod(_fail))
    response = client.post(
        "/exercise/submissions",
        headers=_auth(),
        json={
            "taskId": "task-1",
            "code": "a, b = map(int, input().split())\nprint(a + b)\n",
            "language": "python",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["verdict"] == "AC"
    assert body["recorded"] is False
    assert body["submissionId"] is None
