"""Integration tests verifying frozen attempts & non-blocking retries after passing Quiz and Coding tasks."""

from __future__ import annotations

from typing import Any

from modules.authenticate.security import create_access_token
from modules.common.response import Verdict
from modules.exercise.evaluate import Judge, JudgeResult, TestOutcome
from services.database import DatabaseService


def _auth(user_id: str = "student-freeze") -> dict[str, str]:
    token = create_access_token(
        user_id=user_id,
        email=f"{user_id}@example.com",
        role="student",
        account_type="registered",
    )
    return {"Authorization": f"Bearer {token}"}


def test_quiz_attempts_freeze_at_passing_attempt_and_retries_never_overwrite_or_block(
    client, monkeypatch
):
    group_id = "33333333-0000-4000-8000-000000000003"
    node = {
        "id": "33333333_node-1",
        "group_id": group_id,
        "short_code": "01",
        "label": "Stacks",
        "difficulty": "Beginner",
        "prerequisites": [],
        "socratic_profile": {},
        "tasks": [
            {"id": "33333333_node-1-task-1", "task_type": "theory", "title": "Theory"},
            {"id": "33333333_node-1-task-2", "task_type": "quiz", "title": "Quiz"},
        ],
    }
    quiz_task = {
        "id": "33333333_node-1-task-2",
        "node_id": node["id"],
        "task_type": "quiz",
        "title": "Quiz",
        "content": {
            "questions": [
                {
                    "question": "Stack order?",
                    "options": [
                        {"id": "A", "text": "LIFO", "isCorrect": True},
                        {"id": "B", "text": "FIFO", "isCorrect": False},
                    ],
                    "explanation": "Stack is Last-In First-Out.",
                }
            ]
        },
    }

    progress_store: dict[str, Any] = {
        "user_id": "student-freeze",
        "completed_tasks": {"33333333_node-1-task-1": True},
        "quiz_answers": {},
        "code_drafts": {},
        "hints_remaining": {},
    }

    def _upsert(data: dict[str, Any]) -> bool:
        progress_store.update(data)
        return True

    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda tid: quiz_task if tid == quiz_task["id"] else None),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_node_by_id",
        staticmethod(lambda nid: node if nid == node["id"] else None),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda gid: {"id": group_id, "user_id": "student-freeze"} if gid == group_id else None),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_nodes_by_group",
        staticmethod(lambda gid: [node] if gid == group_id else []),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(lambda _uid: dict(progress_store)),
    )
    monkeypatch.setattr(DatabaseService, "upsert_user_progress", staticmethod(_upsert))
    monkeypatch.setattr(DatabaseService, "get_user_achievements", staticmethod(lambda _uid: []))
    monkeypatch.setattr(DatabaseService, "get_user_hint_tokens", staticmethod(lambda _uid, **_kw: 5))
    monkeypatch.setattr(DatabaseService, "get_submissions_by_user", staticmethod(lambda _uid, **_kw: []))

    fail_1 = client.post(
        "/api/quiz/evaluate",
        headers=_auth(),
        json={"taskId": quiz_task["id"], "answers": {"Q1": "B"}},
    )
    assert fail_1.status_code == 200
    assert fail_1.json()["passed"] is False
    assert fail_1.json()["attempts"] == 1
    assert fail_1.json()["attemptsFrozen"] is False

    pass_2 = client.post(
        "/api/quiz/evaluate",
        headers=_auth(),
        json={"taskId": quiz_task["id"], "answers": {"Q1": "A"}},
    )
    assert pass_2.status_code == 200
    assert pass_2.json()["passed"] is True
    assert pass_2.json()["attempts"] == 2
    assert pass_2.json()["attemptsFrozen"] is True
    passed_snapshot = dict(progress_store["quiz_answers"][quiz_task["id"]])
    assert passed_snapshot["passedAttempts"] == 2

    retry_fail = client.post(
        "/api/quiz/evaluate",
        headers=_auth(),
        json={"taskId": quiz_task["id"], "answers": {"Q1": "B"}},
    )
    assert retry_fail.status_code == 200
    assert retry_fail.json()["attempts"] == 2
    assert retry_fail.json()["attemptsFrozen"] is True
    assert progress_store["quiz_answers"][quiz_task["id"]] == passed_snapshot

    retry_pass = client.post(
        "/api/quiz/evaluate",
        headers=_auth(),
        json={"taskId": quiz_task["id"], "answers": {"Q1": "A"}},
    )
    assert retry_pass.status_code == 200
    assert retry_pass.json()["attempts"] == 2
    assert retry_pass.json()["attemptsFrozen"] is True
    assert progress_store["quiz_answers"][quiz_task["id"]] == passed_snapshot


def test_coding_attempts_freeze_at_passing_attempt_and_retries_never_increment_or_block(
    client, monkeypatch
):
    group_id = "44444444-0000-4000-8000-000000000004"
    node = {
        "id": "44444444_node-1",
        "group_id": group_id,
        "short_code": "01",
        "label": "Arrays",
        "difficulty": "Beginner",
        "prerequisites": [],
        "socratic_profile": {},
        "tasks": [
            {"id": "44444444_node-1-task-3", "task_type": "coding", "title": "Coding"},
        ],
    }
    coding_task = {
        "id": "44444444_node-1-task-3",
        "node_id": node["id"],
        "task_type": "coding",
        "title": "Echo",
        "content": {
            "language": "C++",
            "testCases": [
                {"label": "Sample 1", "input": "5\n", "expectedOutput": "5\n", "isPublic": True}
            ],
        },
    }

    progress_store: dict[str, Any] = {
        "user_id": "student-freeze",
        "completed_tasks": {},
        "quiz_answers": {},
        "code_drafts": {},
        "hints_remaining": {},
    }

    def _upsert(data: dict[str, Any]) -> bool:
        progress_store.update(data)
        return True

    verdicts = [Verdict.WA, Verdict.AC, Verdict.WA, Verdict.AC]

    def _fake_eval(self, source, language, test_cases):
        v = verdicts.pop(0)
        outcomes = [
            TestOutcome(
                test_case=tc,
                verdict=v,
                actual="5\n" if v is Verdict.AC else "0\n",
                stderr="",
                runtime_ms=5,
                max_rss_mb=2.0,
            )
            for tc in test_cases
        ]
        return JudgeResult(verdict=v, message=v.value, outcomes=outcomes, runtime_ms=5, max_rss_mb=2.0)

    monkeypatch.setattr(Judge, "evaluate", _fake_eval)
    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda tid: coding_task if tid == coding_task["id"] else None),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_node_by_id",
        staticmethod(lambda nid: node if nid == node["id"] else None),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda gid: {"id": group_id, "user_id": "student-freeze"} if gid == group_id else None),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_nodes_by_group",
        staticmethod(lambda gid: [node] if gid == group_id else []),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(lambda _uid: dict(progress_store)),
    )
    monkeypatch.setattr(DatabaseService, "upsert_user_progress", staticmethod(_upsert))
    monkeypatch.setattr(
        "modules.exercise.evaluate._persist_submission",
        lambda **_kw: ("sub-id-1", True),
    )
    monkeypatch.setattr(DatabaseService, "get_user_achievements", staticmethod(lambda _uid: []))
    monkeypatch.setattr(DatabaseService, "get_user_hint_tokens", staticmethod(lambda _uid, **_kw: 5))
    monkeypatch.setattr(DatabaseService, "get_submissions_by_user", staticmethod(lambda _uid, **_kw: []))

    r1 = client.post(
        "/exercise/submissions",
        headers=_auth(),
        json={"taskId": coding_task["id"], "code": "int main(){return 0;}", "language": "cpp"},
    )
    assert r1.status_code == 200
    assert r1.json()["verdict"] == "WA"
    assert r1.json()["attempts"] == 1
    assert r1.json()["attemptsFrozen"] is False

    r2 = client.post(
        "/exercise/submissions",
        headers=_auth(),
        json={"taskId": coding_task["id"], "code": "int main(){return 0;}", "language": "cpp"},
    )
    assert r2.status_code == 200
    assert r2.json()["verdict"] == "AC"
    assert r2.json()["attempts"] == 2
    assert r2.json()["attemptsFrozen"] is True
    assert r2.json()["taskCompleted"] is True
    assert progress_store["code_drafts"][coding_task["id"]]["passedAttempts"] == 2

    r3 = client.post(
        "/exercise/submissions",
        headers=_auth(),
        json={"taskId": coding_task["id"], "code": "int main(){return 0;}", "language": "cpp"},
    )
    assert r3.status_code == 200
    assert r3.json()["verdict"] == "WA"
    assert r3.json()["attempts"] == 2
    assert r3.json()["attemptsFrozen"] is True
    assert r3.json()["taskCompleted"] is True
    assert progress_store["code_drafts"][coding_task["id"]]["passedAttempts"] == 2

    r4 = client.post(
        "/exercise/submissions",
        headers=_auth(),
        json={"taskId": coding_task["id"], "code": "int main(){return 0;}", "language": "cpp"},
    )
    assert r4.status_code == 200
    assert r4.json()["verdict"] == "AC"
    assert r4.json()["attempts"] == 2
    assert r4.json()["attemptsFrozen"] is True
    assert r4.json()["xpEarned"] == 0
