from typing import Any

import pytest

from modules.authenticate.security import create_access_token
from modules.common.config import settings
from services.database import DatabaseService


@pytest.fixture(autouse=True)
def _settings(monkeypatch):
    monkeypatch.setattr(
        settings, "api_jwt_key", "test-secret-key-for-roadmap-tests-32bytes"
    )
    monkeypatch.setattr(settings, "api_jwt_algorithm", "HS256")
    DatabaseService.reset_default_instance()
    yield
    DatabaseService.reset_default_instance()


def _token(user_id: str = "user-1", role: str = "student") -> str:
    return create_access_token(
        user_id=user_id,
        email=f"{user_id}@example.com",
        role=role,
        account_type="registered",
    )


def _auth(user_id: str = "user-1", role: str = "student") -> dict[str, str]:
    return {"Authorization": f"Bearer {_token(user_id, role)}"}


def _document() -> dict[str, Any]:
    return {
        "id": "doc-dsa",
        "name": "CS101_DSA_Syllabus_HCMUS.pdf",
        "file_size": "2.4 MB",
        "chunks_count": 48,
        "status": "indexed",
        "indexed_at": "2026-10-30T10:30:00Z",
    }


def _nodes() -> list[dict[str, Any]]:
    return [
        {
            "id": "dsa-foundations",
            "short_code": "01",
            "label": "DSA Foundations",
            "description": "Core foundations",
            "target_complexity": "O(1) / O(N)",
            "sequence_order": 1,
            "prerequisites": [],
            "socratic_profile": {"primarySlideReference": "Slide 1"},
            "document_id": "doc-dsa",
        },
        {
            "id": "linked-list",
            "short_code": "04",
            "label": "Linked List",
            "description": "Pointers",
            "target_complexity": "O(N)",
            "sequence_order": 2,
            "prerequisites": ["dsa-foundations"],
            "socratic_profile": {},
            "document_id": "doc-dsa",
        },
    ]


def _tasks() -> list[dict[str, Any]]:
    return [
        {
            "id": "dsa-foundations-task-1",
            "node_id": "dsa-foundations",
            "title": "Theory",
            "description": "Read the theory",
            "task_type": "theory",
            "sequence_order": 1,
        },
        {
            "id": "linked-list-task-1",
            "node_id": "linked-list",
            "title": "Quiz",
            "description": "Answer the quiz",
            "task_type": "quiz",
            "sequence_order": 1,
        },
    ]


def test_roadmap_returns_camel_case_nodes_and_tasks(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService, "get_documents", staticmethod(lambda: [_document()])
    )
    monkeypatch.setattr(
        DatabaseService, "get_document_by_id", staticmethod(lambda _id: _document())
    )
    monkeypatch.setattr(
        DatabaseService, "get_roadmap_nodes", staticmethod(lambda _doc=None: _nodes())
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_tasks_for_roadmap",
        staticmethod(lambda _doc=None: _tasks()),
    )

    response = client.get("/lecture/roadmaps?document_id=doc-dsa")
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["courseTitle"].startswith("CS101")
    assert body["documentMeta"]["id"] == "doc-dsa"
    assert body["knowledgeBase"]["documents"][0]["id"] == "doc-dsa"
    assert body["totalCount"] == 2

    first = body["nodes"][0]
    assert first["shortCode"] == "01"
    assert first["complexity"] == "O(1) / O(N)"
    assert first["document_id"] == "doc-dsa"
    assert first["tasks"][0]["type"] == "theory"
    assert first["status"] == "current"

    second = body["nodes"][1]
    assert second["status"] == "locked"
    assert second["prerequisites"] == ["dsa-foundations"]


def test_task_detail_strips_quiz_answer_key(client, monkeypatch):
    task = {
        "id": "quiz-1",
        "node_id": "dsa-foundations",
        "task_type": "quiz",
        "title": "Quiz",
        "description": "Pick one",
        "sequence_order": 2,
        "content": {
            "questionPrompt": "Which is correct?",
            "options": [
                {"id": "A", "text": "Correct", "isCorrect": True},
                {"id": "B", "text": "Wrong", "isCorrect": False},
            ],
            "explanation": "A is correct because...",
            "hints": {"correct": "Nice", "incorrect": "Try again"},
        },
    }
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )

    response = client.get("/lecture/tasks/quiz-1", headers=_auth())
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == "quiz-1"
    assert body["nodeId"] == "dsa-foundations"
    assert body["type"] == "quiz"
    assert "explanation" not in body
    assert all("isCorrect" not in option for option in body["options"])
    assert body["hints"]["correct"] == "Nice"


def test_task_detail_hides_private_test_cases_and_keeps_visualization(
    client, monkeypatch
):
    task = {
        "id": "coding-1",
        "node_id": "avl-tree",
        "task_type": "coding",
        "title": "Rotate",
        "description": "Implement rotation",
        "sequence_order": 3,
        "content": {
            "initialCode": "Node* rotateRight(Node* y) {}",
            "testCases": [
                {"input": "1", "expected": "1", "isPublic": True, "label": "sample"},
                {"input": "2", "expected": "2", "isPublic": False, "label": "hidden"},
            ],
            "visualization": {"badge": "AVL Tree"},
        },
    }
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )

    response = client.get("/lecture/tasks/coding-1", headers=_auth())
    assert response.status_code == 200
    body = response.json()
    assert len(body["testCases"]) == 1
    assert body["testCases"][0]["label"] == "sample"
    assert body["visualization"]["badge"] == "AVL Tree"
    assert body["initialCode"].startswith("Node*")


def test_task_detail_returns_404_for_unknown_task(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: None)
    )
    response = client.get("/lecture/tasks/missing", headers=_auth())
    assert response.status_code == 404


def test_quiz_evaluate_correct_and_incorrect(client, monkeypatch):
    task = {
        "id": "quiz-1",
        "task_type": "quiz",
        "title": "Quiz",
        "content": {
            "options": [
                {"id": "A", "text": "Correct", "isCorrect": True},
                {"id": "B", "text": "Wrong", "isCorrect": False},
            ],
            "hints": {"correct": "Spot on", "incorrect": "Try again"},
        },
    }
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )

    correct = client.post(
        "/lecture/tasks/quiz-1/quiz-attempts",
        headers=_auth(),
        json={"selectedOption": "A"},
    )
    assert correct.status_code == 200
    body = correct.json()
    assert body["isCorrect"] is True
    assert body["correctOption"] == "A"
    assert body["explanation"] == "Spot on"

    wrong = client.post(
        "/lecture/tasks/quiz-1/quiz-attempts",
        headers=_auth(),
        json={"selectedOption": "B"},
    )
    assert wrong.status_code == 200
    assert wrong.json()["isCorrect"] is False
    assert wrong.json()["correctOption"] is None


def test_quiz_evaluate_rejects_non_quiz(client, monkeypatch):
    task = {"id": "t", "task_type": "theory", "content": {}}
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )
    response = client.post(
        "/lecture/tasks/t/quiz-attempts",
        headers=_auth(),
        json={"selectedOption": "A"},
    )
    assert response.status_code == 400


def test_progress_requires_authentication_and_ownership(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(lambda _id: {"completed_tasks": {"t1": True}}),
    )

    assert client.get("/lecture/users/user-1/progress").status_code == 401
    assert (
        client.get(
            "/lecture/users/user-2/progress", headers=_auth("user-1")
        ).status_code
        == 403
    )

    own = client.get("/lecture/users/user-1/progress", headers=_auth("user-1"))
    assert own.status_code == 200
    assert own.json()["completedTasks"] == {"t1": True}

    admin = client.get(
        "/lecture/users/user-2/progress", headers=_auth("admin-1", "admin")
    )
    assert admin.status_code == 200


def test_progress_patch_maps_camel_case_to_database_columns(client, monkeypatch):
    captured: dict[str, Any] = {}

    def _upsert(payload):
        captured.update(payload)
        return True

    monkeypatch.setattr(DatabaseService, "upsert_user_progress", staticmethod(_upsert))

    response = client.patch(
        "/lecture/users/user-1/progress",
        headers=_auth("user-1"),
        json={
            "completedTasks": {"task-1": True},
            "quizAnswers": {"quiz-1": {"selectedOption": "A"}},
            "codeDrafts": {"task-2": {"code": "int main(){}"}},
            "hintsRemaining": {"default": 2},
            "roadmapFlowState": "populated",
            "fileName": "syllabus.pdf",
        },
    )
    assert response.status_code == 200
    assert response.json()["status"] == "synced"
    assert captured["user_id"] == "user-1"
    assert captured["completed_tasks"] == {"task-1": True}
    assert captured["quiz_answers"] == {"quiz-1": {"selectedOption": "A"}}
    assert captured["code_drafts"] == {"task-2": {"code": "int main(){}"}}
    assert captured["hints_remaining"] == {"default": 2}
    assert captured["roadmap_flow_state"] == "populated"
    assert "file_name" not in captured


def test_coding_task_detail_strips_solution_fields_and_hidden_tests(client, monkeypatch):
    task = {
        "id": "coding-secret-1",
        "node_id": "node-1",
        "task_type": "coding",
        "title": "Two Sum",
        "description": "Solve Two Sum",
        "sequence_order": 3,
        "content": {
            "starterCode": "// TODO",
            "solution_code": "SECRET_SNAKE_SOLUTION",
            "solutionCode": "SECRET_CAMEL_SOLUTION",
            "reference_solution": "SECRET_REF_SNAKE",
            "referenceSolution": "SECRET_REF_CAMEL",
            "problem": {
                "title": "Two Sum",
                "description": "Find two indices",
                "referenceSolution": "SECRET_NESTED_REF",
            },
            "testCases": [
                {"input": "1 2", "expectedOutput": "3", "isPublic": True, "label": "Sample 1"},
                {"input": "9 9", "expectedOutput": "18", "isPublic": False, "label": "Hidden 1"},
            ],
        },
    }
    monkeypatch.setattr(
        DatabaseService, "get_task_by_id", staticmethod(lambda _id: task)
    )

    response = client.get("/lecture/tasks/coding-secret-1", headers=_auth())
    assert response.status_code == 200
    body = response.json()
    for secret_key in ("solution_code", "solutionCode", "reference_solution", "referenceSolution"):
        assert secret_key not in body
        assert secret_key not in body.get("problem", {})
    assert len(body["testCases"]) == 1
    assert body["testCases"][0]["label"] == "Sample 1"


def test_cpp_judge_compile_command_includes_std_cpp17(tmp_path):
    from modules.exercise.evaluate import Judge
    from modules.exercise.sandbox import SandboxResult

    captured_commands: list[list[str]] = []

    class _FakeSandbox:
        def run(self, command, **_kwargs):
            captured_commands.append(list(command))
            return SandboxResult(
                stdout="",
                stderr="",
                returncode=0,
                duration_ms=10,
                timed_out=False,
                output_exceeded=False,
                max_rss_mb=0.0,
            )

    judge = Judge(sandbox=_FakeSandbox())
    err = judge._compile(workdir=tmp_path, bin_dir=tmp_path, language="cpp")
    assert err is None
    assert len(captured_commands) == 1
    assert captured_commands[0][:5] == [
        "g++",
        "-std=c++17",
        "-O2",
        "-Werror=vla",
        "-fmax-errors=10",
    ]


def test_progress_patch_rejects_other_user(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService, "upsert_user_progress", staticmethod(lambda _payload: True)
    )
    response = client.patch(
        "/lecture/users/user-2/progress",
        headers=_auth("user-1"),
        json={"completedTasks": {}},
    )
    assert response.status_code == 403


def test_roadmap_node_detail_hydrates_saved_user_progress(client, monkeypatch):
    node = {
        "id": "41f79800_recursion-foundations",
        "group_id": "41f79800-0000-4000-8000-000000000001",
        "short_code": "01",
        "label": "Recursion Foundations",
        "description": "Base case and recursive step",
        "target_complexity": "O(N)",
        "prerequisites": [],
        "grounding_status": "grounded",
        "socratic_profile": {},
    }
    tasks = [
        {
            "id": "41f79800_recursion-foundations_theory",
            "node_id": node["id"],
            "task_type": "theory",
            "title": "Theory",
            "description": "Read theory",
            "sequence_order": 1,
            "content": {"markdownContent": "# Recursion"},
        },
        {
            "id": "41f79800_recursion-foundations_quiz",
            "node_id": node["id"],
            "task_type": "quiz",
            "title": "Quiz",
            "description": "Answer quiz",
            "sequence_order": 2,
            "content": {"questions": []},
        },
        {
            "id": "41f79800_recursion-foundations_coding",
            "node_id": node["id"],
            "task_type": "coding",
            "title": "Coding",
            "description": "Solve coding",
            "sequence_order": 3,
            "content": {"starterCode": "// TODO"},
        },
    ]

    monkeypatch.setattr(
        DatabaseService, "get_roadmap_node_by_id", staticmethod(lambda _id: node)
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda _gid: {"id": node["group_id"], "user_id": "user-1"}),
    )
    monkeypatch.setattr(
        DatabaseService, "get_tasks_by_node_id", staticmethod(lambda _nid: tasks)
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(
            lambda _uid: {
                "completed_tasks": {
                    "41f79800_recursion-foundations_quiz": True,
                    "41f79800_recursion-foundations_coding": True,
                }
            }
        ),
    )

    resp = client.get(
        f"/api/roadmap/nodes/{node['id']}", headers=_auth("user-1")
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["totalTasks"] == 3
    assert body["completedTasks"] == 2
    assert body["progress"] == 67
    assert body["status"] == "current"
    assert [t["status"] for t in body["tasks"]] == ["current", "completed", "completed"]
    assert [t["completed"] for t in body["tasks"]] == [False, True, True]

    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(
            lambda _uid: {
                "completed_tasks": {
                    "41f79800_recursion-foundations_theory": True,
                    "41f79800_recursion-foundations_quiz": True,
                    "41f79800_recursion-foundations_coding": True,
                }
            }
        ),
    )
    resp_done = client.get(
        f"/lecture/roadmap/nodes/{node['id']}", headers=_auth("user-1")
    )
    assert resp_done.status_code == 200
    body_done = resp_done.json()
    assert body_done["completedTasks"] == 3
    assert body_done["progress"] == 100
    assert body_done["status"] == "completed"
    assert [t["status"] for t in body_done["tasks"]] == [
        "completed",
        "completed",
        "completed",
    ]


def test_group_roadmap_hydrates_progress_and_unlocks_dependent_nodes(
    client, monkeypatch
):
    group_id = "41f79800-0000-4000-8000-000000000001"
    group_nodes = [
        {
            "id": "41f79800_recursion-foundations",
            "group_id": group_id,
            "short_code": "01",
            "label": "Recursion Foundations",
            "description": "Base case",
            "target_complexity": "O(N)",
            "prerequisites": [],
            "grounding_status": "grounded",
            "socratic_profile": {},
            "tasks": [
                {"id": "41f79800_rec_theory", "task_type": "theory", "title": "Theory"},
                {"id": "41f79800_rec_quiz", "task_type": "quiz", "title": "Quiz"},
            ],
        },
        {
            "id": "41f79800_backtracking",
            "group_id": group_id,
            "short_code": "02",
            "label": "Backtracking",
            "description": "Search space",
            "target_complexity": "O(2^N)",
            "prerequisites": ["41f79800_recursion-foundations"],
            "grounding_status": "grounded",
            "socratic_profile": {},
            "tasks": [
                {"id": "41f79800_bt_theory", "task_type": "theory", "title": "Theory"},
            ],
        },
    ]

    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda _gid: {"id": group_id, "user_id": "user-1", "name": "DSA"}),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_nodes_by_group",
        staticmethod(lambda _gid: group_nodes),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_documents_by_group",
        staticmethod(lambda _gid: []),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(
            lambda _uid: {
                "completed_tasks": {
                    "41f79800_rec_theory": True,
                    "41f79800_rec_quiz": True,
                }
            }
        ),
    )

    resp = client.get(f"/api/groups/{group_id}/roadmap", headers=_auth("user-1"))
    assert resp.status_code == 200
    nodes = resp.json()["nodes"]
    assert len(nodes) == 2

    first, second = nodes[0], nodes[1]
    assert first["status"] == "completed"
    assert first["completedTasks"] == 2
    assert first["totalTasks"] == 2
    assert first["progress"] == 100
    assert [t["status"] for t in first["tasks"]] == ["completed", "completed"]

    assert second["status"] == "current"
    assert second["completedTasks"] == 0
    assert second["progress"] == 0
    assert [t["status"] for t in second["tasks"]] == ["current"]


def test_authenticated_lecture_roadmap_hydrates_completion_percent(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService, "get_documents", staticmethod(lambda: [_document()])
    )
    monkeypatch.setattr(
        DatabaseService, "get_document_by_id", staticmethod(lambda _id: _document())
    )
    monkeypatch.setattr(
        DatabaseService, "get_roadmap_nodes", staticmethod(lambda _doc=None: _nodes())
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_tasks_for_roadmap",
        staticmethod(lambda _doc=None: _tasks()),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(
            lambda _uid: {"completed_tasks": {"dsa-foundations-task-1": True}}
        ),
    )

    resp = client.get(
        "/lecture/roadmaps?document_id=doc-dsa", headers=_auth("user-1")
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["completionPercent"] == 50
    assert body["unlockedCount"] == 2
    assert body["nodes"][0]["status"] == "completed"
    assert body["nodes"][0]["completedTasks"] == 1
    assert body["nodes"][0]["progress"] == 100
    assert body["nodes"][0]["tasks"][0]["status"] == "completed"
    assert body["nodes"][1]["status"] == "current"
    assert body["nodes"][1]["tasks"][0]["status"] == "current"


def test_two_task_node_quiz_pass_completes_node_and_prevents_duplicate_modal(
    client, monkeypatch
):
    group_id = "22222222-0000-4000-8000-000000000002"
    node_1 = {
        "id": "22222222_theory-only-node",
        "group_id": group_id,
        "short_code": "01",
        "label": "Computer Architecture Basics",
        "description": "CPU & Bus overview",
        "difficulty": "Beginner",
        "prerequisites": [],
        "socratic_profile": {},
        "tasks": [
            {
                "id": "22222222_theory-only-node-task-1",
                "node_id": "22222222_theory-only-node",
                "task_type": "theory",
                "title": "Theory",
            },
            {
                "id": "22222222_theory-only-node-task-2",
                "node_id": "22222222_theory-only-node",
                "task_type": "quiz",
                "title": "Quiz",
            },
        ],
    }
    node_2 = {
        "id": "22222222_memory-hierarchy",
        "group_id": group_id,
        "short_code": "02",
        "label": "Memory Hierarchy",
        "description": "Cache and RAM",
        "difficulty": "Beginner",
        "prerequisites": ["22222222_theory-only-node"],
        "socratic_profile": {},
        "tasks": [
            {
                "id": "22222222_memory-hierarchy-task-1",
                "node_id": "22222222_memory-hierarchy",
                "task_type": "theory",
                "title": "Theory",
            },
        ],
    }
    quiz_task = {
        "id": "22222222_theory-only-node-task-2",
        "node_id": "22222222_theory-only-node",
        "task_type": "quiz",
        "title": "Quiz",
        "content": {
            "questions": [
                {
                    "question": "What does ALU stand for?",
                    "options": [
                        {"id": "A", "text": "Arithmetic Logic Unit", "isCorrect": True},
                        {"id": "B", "text": "Array Lookup Unit", "isCorrect": False},
                    ],
                    "explanation": "ALU executes arithmetic and logic instructions.",
                },
                {
                    "question": "Which memory is fastest?",
                    "options": [
                        {"id": "A", "text": "HDD", "isCorrect": False},
                        {"id": "B", "text": "CPU Register", "isCorrect": True},
                    ],
                    "explanation": "Registers sit directly inside the CPU core.",
                },
            ]
        },
    }

    progress_store: dict[str, Any] = {
        "user_id": "user-1",
        "completed_tasks": {"22222222_theory-only-node-task-1": True},
        "quiz_answers": {},
        "code_drafts": {},
        "hints_remaining": {},
    }

    def _upsert_progress(data: dict[str, Any]) -> bool:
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
        staticmethod(lambda nid: node_1 if nid == node_1["id"] else None),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda gid: {"id": group_id, "user_id": "user-1"} if gid == group_id else None),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_nodes_by_group",
        staticmethod(lambda gid: [node_1, node_2] if gid == group_id else []),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(lambda _uid: dict(progress_store)),
    )
    monkeypatch.setattr(
        DatabaseService,
        "upsert_user_progress",
        staticmethod(_upsert_progress),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_achievements",
        staticmethod(lambda _uid: []),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_hint_tokens",
        staticmethod(lambda _uid, **_kw: 5),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_submissions_by_user",
        staticmethod(lambda _uid: []),
    )

    first_pass = client.post(
        "/api/quiz/evaluate",
        headers=_auth("user-1"),
        json={
            "taskId": quiz_task["id"],
            "answers": {"Q1": "A", "Q2": "B"},
        },
    )
    assert first_pass.status_code == 200
    body = first_pass.json()
    assert body["passed"] is True
    assert body["correctCount"] == 2
    assert body["totalCount"] == 2
    assert body["completedTasks"]["22222222_theory-only-node-task-1"] is True
    assert body["completedTasks"]["22222222_theory-only-node-task-2"] is True
    assert body["nodeCompleted"] is True
    assert body["newlyCompleted"] is True
    assert body["completedNode"]["id"] == node_1["id"]
    assert body["xpEarned"] > 0
    assert any(n["id"] == node_2["id"] for n in body["nextNodes"])

    retry_pass = client.post(
        "/api/quiz/evaluate",
        headers=_auth("user-1"),
        json={
            "taskId": quiz_task["id"],
            "answers": {"Q1": "A", "Q2": "B"},
        },
    )
    assert retry_pass.status_code == 200
    retry_body = retry_pass.json()
    assert retry_body["passed"] is True
    assert retry_body["nodeCompleted"] is False
    assert retry_body["newlyCompleted"] is False
    assert retry_body["xpEarned"] == 0
