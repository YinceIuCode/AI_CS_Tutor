from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from modules.authenticate.security import create_access_token
from modules.common.config import settings
from modules.lecture.roadmap import _sanitize_task_content
from services.database import DatabaseService
from services.exercise.problems import (
    MAX_PROBLEM_HISTORY,
    merge_problem_history,
    sanitize_problem_content,
)


@pytest.fixture(autouse=True)
def _submission_test_settings(tmp_path: Path, monkeypatch):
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


def _auth(user_id: str = "user-1", role: str = "student") -> dict[str, str]:
    token = create_access_token(
        user_id=user_id,
        email=f"{user_id}@example.com",
        role=role,
        account_type="registered",
    )
    return {"Authorization": f"Bearer {token}"}


def _versioned_coding_task() -> dict[str, Any]:
    return {
        "id": "node-1-task-3",
        "node_id": "node-1",
        "task_type": "coding",
        "title": "Multiply Two Numbers",
        "content": {
            "problemId": "prob_current_2",
            "language": "python",
            "problemStatement": "Read a and b, print a * b.",
            "starterCode": "# TODO",
            "referenceSolution": "print('SECRET_SOLUTION')",
            "testCases": [
                {"input": "2 3\n", "expected": "6\n", "isPublic": True, "label": "Sample 1"},
                {"input": "7 8\n", "expected": "56\n", "isPublic": False, "label": "Hidden 1"},
            ],
            "problemHistory": [
                {
                    "problemId": "prob_archived_1",
                    "title": "Add Two Numbers",
                    "language": "python",
                    "problemStatement": "Read a and b, print a + b.",
                    "starterCode": "# old starter",
                    "archivedAt": "2026-12-01T10:00:00+00:00",
                    "testCases": [
                        {"input": "2 3\n", "expected": "5\n", "isPublic": True, "label": "Sample 1"},
                        {"input": "10 20\n", "expected": "30\n", "isPublic": False, "label": "Hidden 1"},
                    ],
                }
            ],
        },
    }


def test_list_node_submissions_requires_auth_and_group_ownership(client, monkeypatch):
    res_unauth = client.get("/exercise/nodes/node-1/submissions")
    assert res_unauth.status_code == 401

    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_node_by_id",
        staticmethod(lambda _nid: {"id": "node-1", "group_id": "grp-1"}),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda _gid: {"id": "grp-1", "user_id": "other-user"}),
    )
    res_forbidden = client.get("/exercise/nodes/node-1/submissions", headers=_auth("user-1"))
    assert res_forbidden.status_code == 403


def test_list_node_submissions_returns_matched_problems_and_masks_hidden_tests(client, monkeypatch):
    task = _versioned_coding_task()
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_node_by_id",
        staticmethod(lambda _nid: {"id": "node-1", "group_id": "grp-1"}),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda _gid: {"id": "grp-1", "user_id": "user-1"}),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_tasks_by_node_id",
        staticmethod(lambda _nid: [task]),
    )
    rows = [
        {
            "id": "sub-2",
            "user_id": "user-1",
            "task_id": "node-1-task-3",
            "action_type": "submit",
            "status": "success",
            "code": "a,b=map(int,input().split());print(a*b)",
            "language": "python",
            "passed_test_cases": 2,
            "total_test_cases": 2,
            "runtime_ms": 14,
            "memory_mb": "4.0 MB",
            "stdout": "6",
            "error_details": {
                "verdict": "AC",
                "problemId": "prob_current_2",
                "problemTitle": "Multiply Two Numbers",
            },
            "test_case_results": [
                {"id": 1, "label": "Sample 1", "passed": True, "input": "2 3\n", "expected": "6\n", "actual": "6\n"},
                {"id": 2, "label": "Hidden 1", "passed": True, "input": "SECRET", "expected": "SECRET", "actual": "SECRET", "hidden": True},
            ],
            "submitted_at": "2026-12-05T12:00:00Z",
        },
        {
            "id": "sub-1",
            "user_id": "user-1",
            "task_id": "node-1-task-3",
            "action_type": "submit",
            "status": "failed",
            "code": "print(0)",
            "language": "python",
            "passed_test_cases": 0,
            "total_test_cases": 2,
            "runtime_ms": 11,
            "memory_mb": "3.8 MB",
            "stdout": "0",
            "error_details": {
                "verdict": "WA",
                "message": "WA on Sample 1",
                "problemId": "prob_archived_1",
                "problemTitle": "Add Two Numbers",
            },
            "test_case_results": [
                {"id": 1, "label": "Sample 1", "passed": False, "input": "2 3\n", "expected": "5\n", "actual": "0\n"},
                {"id": 2, "label": "Hidden 1", "passed": False, "input": "", "expected": "", "actual": "", "hidden": True},
            ],
            "submitted_at": "2026-12-01T11:00:00Z",
        },
    ]
    monkeypatch.setattr(
        DatabaseService,
        "get_submissions_by_user_and_tasks",
        staticmethod(lambda _uid, _tids, limit=50: rows),
    )

    res = client.get("/exercise/nodes/node-1/submissions", headers=_auth("user-1"))
    assert res.status_code == 200
    body = res.json()
    assert body["currentProblemId"] == "prob_current_2"
    assert len(body["problems"]) == 2
    assert body["problems"][0]["isCurrent"] is True
    assert body["problems"][0]["bestVerdict"] == "AC"
    assert body["problems"][1]["problemId"] == "prob_archived_1"
    assert body["problems"][1]["isCurrent"] is False

    subs = body["submissions"]
    assert len(subs) == 2
    assert subs[0]["problemTitle"] == "Multiply Two Numbers"
    assert subs[0]["isCurrentProblem"] is True
    assert subs[0]["testCases"][1]["hidden"] is True
    assert subs[0]["testCases"][1]["input"] == ""
    assert subs[0]["testCases"][1]["expected"] == ""
    assert subs[0]["testCases"][1]["actual"] == ""
    assert "referenceSolution" not in (subs[0]["problem"] or {})

    assert subs[1]["problemId"] == "prob_archived_1"
    assert subs[1]["isCurrentProblem"] is False
    assert subs[1]["canRedo"] is True
    assert subs[1]["problem"]["title"] == "Add Two Numbers"

    filtered = client.get(
        "/exercise/nodes/node-1/submissions?problem_id=prob_archived_1",
        headers=_auth("user-1"),
    )
    assert filtered.status_code == 200
    assert len(filtered.json()["submissions"]) == 1
    assert filtered.json()["submissions"][0]["id"] == "sub-1"


def test_get_submission_detail_enforces_ownership(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_submission_by_id",
        staticmethod(
            lambda _sid: {
                "id": "sub-1",
                "user_id": "owner-1",
                "task_id": "node-1-task-3",
                "status": "success",
                "code": "print(1)",
                "language": "python",
            }
        ),
    )
    res_other = client.get("/exercise/submissions/sub-1", headers=_auth("other-2"))
    assert res_other.status_code == 403

    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(lambda _tid: _versioned_coding_task()),
    )
    res_owner = client.get("/exercise/submissions/sub-1", headers=_auth("owner-1"))
    assert res_owner.status_code == 200
    assert res_owner.json()["submission"]["id"] == "sub-1"


def test_redo_archived_problem_runs_and_submits_against_archived_tests(client, monkeypatch):
    from modules.common.response import Verdict
    from modules.exercise.evaluate import Judge, JudgeResult, TestOutcome

    task = _versioned_coding_task()
    monkeypatch.setattr(DatabaseService, "get_task_by_id", staticmethod(lambda _tid: task))
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_node_by_id",
        staticmethod(lambda _nid: {"id": "node-1", "group_id": None}),
    )

    prob_res = client.get(
        "/exercise/tasks/node-1-task-3/problems/prob_archived_1",
        headers=_auth("user-1"),
    )
    assert prob_res.status_code == 200
    prob_body = prob_res.json()
    assert prob_body["isArchived"] is True
    assert prob_body["problem"]["title"] == "Add Two Numbers"
    assert len(prob_body["problem"]["testCases"]) == 1

    missing_res = client.get(
        "/exercise/tasks/node-1-task-3/problems/prob_missing",
        headers=_auth("user-1"),
    )
    assert missing_res.status_code == 404

    seen_cases: list[list[Any]] = []

    def _fake_evaluate(self, source: str, language: str, test_cases: list[Any]) -> JudgeResult:
        seen_cases.append(list(test_cases))
        outcomes = [
            TestOutcome(
                test_case=tc,
                verdict=Verdict.AC,
                actual=tc.expected,
                stderr="",
                runtime_ms=5,
                max_rss_mb=3.5,
            )
            for tc in test_cases
        ]
        return JudgeResult(
            verdict=Verdict.AC,
            message=f"All {len(outcomes)} test cases passed",
            outcomes=outcomes,
            runtime_ms=10,
            max_rss_mb=3.5,
        )

    monkeypatch.setattr(Judge, "evaluate", _fake_evaluate)

    run_res = client.post(
        "/exercise/runs",
        headers=_auth("user-1"),
        json={
            "taskId": "node-1-task-3",
            "problemId": "prob_archived_1",
            "code": "a, b = map(int, input().split())\nprint(a + b)\n",
            "language": "python",
        },
    )
    assert run_res.status_code == 200
    assert run_res.json()["verdict"] == "AC"
    assert run_res.json()["problemId"] == "prob_archived_1"
    assert [tc.expected for tc in seen_cases[-1]] == ["5\n"]

    recorded_payloads: list[dict[str, Any]] = []
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(lambda _uid: {"completed_tasks": {"node-1-task-3": True}}),
    )
    monkeypatch.setattr(
        DatabaseService,
        "record_submission",
        staticmethod(lambda payload: recorded_payloads.append(payload) or {"id": "sub-redo"}),
    )

    submit_res = client.post(
        "/exercise/submissions",
        headers=_auth("user-1"),
        json={
            "taskId": "node-1-task-3",
            "problemId": "prob_archived_1",
            "code": "a, b = map(int, input().split())\nprint(a + b)\n",
            "language": "python",
        },
    )
    assert submit_res.status_code == 200
    submit_body = submit_res.json()
    assert submit_body["verdict"] == "AC"
    assert submit_body["passedCount"] == 2
    assert submit_body["problemId"] == "prob_archived_1"
    assert submit_body["isArchivedProblem"] is True
    assert [tc.expected for tc in seen_cases[-1]] == ["5\n", "30\n"]
    assert recorded_payloads[0]["error_details"]["problemId"] == "prob_archived_1"
    assert recorded_payloads[0]["error_details"]["problemTitle"] == "Add Two Numbers"
    assert len(recorded_payloads[0]["error_details"]["problemSnapshot"]["testCases"]) == 1


def test_problem_history_cap_and_sanitization():
    history = [
        {
            "problemId": f"prob_{i}",
            "title": f"Problem {i}",
            "problemStatement": f"Solve {i}",
            "testCases": [{"input": "1", "expected": "1", "isPublic": True}],
        }
        for i in range(MAX_PROBLEM_HISTORY)
    ]
    existing_task = {
        "id": "n-task-3",
        "title": "Latest Outgoing",
        "content": {
            "problemId": "prob_latest",
            "problemStatement": "Solve latest",
            "referenceSolution": "SECRET",
            "testCases": [
                {"input": "1", "expected": "1", "isPublic": True},
                {"input": "2", "expected": "2", "isPublic": False},
            ],
            "problemHistory": history,
        },
    }
    merged = merge_problem_history(existing_task, max_items=MAX_PROBLEM_HISTORY)
    assert len(merged) == MAX_PROBLEM_HISTORY
    assert merged[-1]["problemId"] == "prob_latest"
    assert "referenceSolution" not in merged[-1]
    assert merged[0]["problemId"] == "prob_1"

    sanitized = _sanitize_task_content(
        "coding",
        existing_task["content"],
        title=existing_task["title"],
    )
    assert "problemHistory" not in sanitized
    assert "referenceSolution" not in sanitized
    assert len(sanitized["testCases"]) == 1
    assert len(sanitized["problemHistorySummary"]) == MAX_PROBLEM_HISTORY
