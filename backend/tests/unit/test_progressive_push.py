import asyncio
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

API_DIR = Path(__file__).resolve().parents[1]
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from services.rag.roadmap_pipeline import generate_node_tasks


def _make_coding_node():
    return {
        "id": "grp1_avl-tree",
        "group_id": "grp1",
        "label": "AVL Tree & Rotations (C++ Algorithm)",
        "description": "Balanced binary search tree coding implementation in C++",
        "grounding_status": "grounded",
        "socratic_profile": {"retrieval_query": "AVL Tree C++ algorithm"},
    }


def test_progressive_push_saves_theory_via_fast_before_strong_coding_finishes():
    events: list[str] = []
    saved_tasks: list[dict] = []
    routes_seen: dict[str, str] = {}

    async def fake_acall_llm_json(
        system_prompt,
        user_prompt,
        temperature=0.25,
        timeout=None,
        on_progress=None,
        route="auto",
        **_kwargs,
    ):
        if "multiple-choice Quiz" in system_prompt:
            routes_seen["quiz"] = route
            events.append("llm_quiz_start")
            await asyncio.sleep(0.01)
            return {
                "title": "AVL Quiz",
                "questions": [
                    {
                        "question": "What is the height of an AVL tree with N nodes?",
                        "options": [
                            {"id": "A", "text": "O(log N)", "isCorrect": True},
                            {"id": "B", "text": "O(N^2)", "isCorrect": False},
                        ],
                        "explanation": "AVL maintains height balance.",
                    }
                ],
            }
        if "Theory lesson" in system_prompt:
            routes_seen["theory"] = route
            events.append("llm_theory_start")
            await asyncio.sleep(0.01)
            return {
                "title": "AVL Theory",
                "markdownContent": "## AVL Tree",
                "keyTakeaways": ["Balance factor in {-1, 0, 1}"],
            }
        routes_seen["coding"] = route
        events.append("llm_coding_start")
        await asyncio.sleep(0.12)
        events.append("llm_coding_done")
        return {
            "title": "Implement Right Rotation",
            "language": "C++",
            "problemStatement": "Rotate an AVL subtree right.",
            "starterCode": "#include <iostream>\n#include <vector>\nint main() { // TODO\n return 0; }",
            "testCases": [{"label": "Sample", "input": "1", "expectedOutput": "1", "isPublic": True}],
        }

    def fake_create_tasks(rows):
        for r in rows:
            events.append(f"upsert_{r['task_type']}")
            saved_tasks.append(r)
        return rows

    fake_db = MagicMock()
    fake_db.get_roadmap_node_by_id.return_value = _make_coding_node()
    fake_db.get_tasks_by_node_id.side_effect = lambda _nid: list(saved_tasks)
    fake_db.get_documents_by_group.return_value = []
    fake_db.match_group_chunks.return_value = []
    fake_db.create_tasks.side_effect = fake_create_tasks

    with (
        patch("services.rag.roadmap_pipeline.DatabaseService", fake_db),
        patch("services.rag.roadmap_pipeline.embed_batch", return_value=[[0.1, 0.2]]),
        patch("services.rag.roadmap_pipeline.acall_llm_json", side_effect=fake_acall_llm_json),
    ):
        result = generate_node_tasks("grp1", "grp1_avl-tree", force=False)

    assert routes_seen == {"theory": "fast", "quiz": "strong", "coding": "strong"}
    assert events.index("upsert_theory") < events.index("llm_coding_done")
    assert events.index("upsert_theory") < events.index("upsert_coding")
    assert {t["task_type"] for t in result["tasks"]} == {"theory", "quiz", "coding"}


def test_coding_branch_exception_does_not_lose_theory_and_quiz():
    saved_tasks: list[dict] = []

    async def fake_acall_llm_json(
        system_prompt,
        user_prompt,
        temperature=0.25,
        timeout=None,
        on_progress=None,
        route="auto",
        **_kwargs,
    ):
        if "multiple-choice Quiz" in system_prompt:
            return {
                "title": "AVL Quiz",
                "questions": [
                    {
                        "question": "Balance factor range?",
                        "options": [
                            {"id": "A", "text": "-1, 0, 1", "isCorrect": True},
                            {"id": "B", "text": "-5..5", "isCorrect": False},
                        ],
                        "explanation": "Height difference is at most 1.",
                    }
                ],
            }
        if "Theory lesson" in system_prompt:
            return {"title": "AVL Theory", "markdownContent": "## AVL"}
        raise RuntimeError("27B API timed out")

    def fake_create_tasks(rows):
        saved_tasks.extend(rows)
        return rows

    fake_db = MagicMock()
    fake_db.get_roadmap_node_by_id.return_value = _make_coding_node()
    fake_db.get_tasks_by_node_id.side_effect = lambda _nid: list(saved_tasks)
    fake_db.get_documents_by_group.return_value = []
    fake_db.match_group_chunks.return_value = []
    fake_db.create_tasks.side_effect = fake_create_tasks

    with (
        patch("services.rag.roadmap_pipeline.DatabaseService", fake_db),
        patch("services.rag.roadmap_pipeline.embed_batch", return_value=[[0.1, 0.2]]),
        patch("services.rag.roadmap_pipeline.acall_llm_json", side_effect=fake_acall_llm_json),
    ):
        result = generate_node_tasks("grp1", "grp1_avl-tree", force=False)

    saved_types = {t["task_type"] for t in result["tasks"]}
    assert saved_types == {"theory", "quiz"}


def test_existing_three_tasks_in_db_skips_llm_completely():
    existing_tasks = [
        {"id": "grp1_avl-tree-task-1", "node_id": "grp1_avl-tree", "task_type": "theory"},
        {"id": "grp1_avl-tree-task-2", "node_id": "grp1_avl-tree", "task_type": "quiz"},
        {"id": "grp1_avl-tree-task-3", "node_id": "grp1_avl-tree", "task_type": "coding"},
    ]
    fake_db = MagicMock()
    fake_db.get_roadmap_node_by_id.return_value = _make_coding_node()
    fake_db.get_tasks_by_node_id.return_value = existing_tasks

    with (
        patch("services.rag.roadmap_pipeline.DatabaseService", fake_db),
        patch("services.rag.roadmap_pipeline.acall_llm_json") as mock_llm,
    ):
        result = generate_node_tasks("grp1", "grp1_avl-tree", force=False)

    assert result["cached"] is True
    assert result["source"] == "database"
    assert len(result["tasks"]) == 3
    mock_llm.assert_not_called()


def test_theory_only_node_skips_coding_branch_and_completes_with_two_tasks():
    theory_only_node = {
        "id": "grp1_mach-so",
        "group_id": "grp1",
        "label": "Mạch số & Cổng Logic",
        "description": "Kiến trúc phần cứng và mạch tổ hợp",
        "grounding_status": "grounded",
        "socratic_profile": {
            "retrieval_query": "mạch số cổng logic",
            "has_coding": False,
            "expected_task_types": ["theory", "quiz"],
        },
    }
    saved_tasks: list[dict] = []
    routes_called: list[str] = []

    async def fake_acall_llm_json(
        system_prompt,
        user_prompt,
        temperature=0.25,
        timeout=None,
        on_progress=None,
        route="auto",
        **_kwargs,
    ):
        routes_called.append(route)
        if "multiple-choice Quiz" in system_prompt:
            return {
                "title": "Digital Logic Quiz",
                "questions": [
                    {
                        "question": "Output of NAND(1, 1)?",
                        "options": [
                            {"id": "A", "text": "0", "isCorrect": True},
                            {"id": "B", "text": "1", "isCorrect": False},
                        ],
                        "explanation": "NAND is NOT(AND).",
                    }
                ],
            }
        if "Theory lesson" in system_prompt:
            return {"title": "Digital Logic Theory", "markdownContent": "## Logic Gates"}
        raise AssertionError("Coding branch must NOT be called for theory-only node!")

    def fake_create_tasks(rows):
        saved_tasks.extend(rows)
        return rows

    fake_db = MagicMock()
    fake_db.get_roadmap_node_by_id.return_value = theory_only_node
    fake_db.get_tasks_by_node_id.side_effect = lambda _nid: list(saved_tasks)
    fake_db.get_documents_by_group.return_value = []
    fake_db.match_group_chunks.return_value = []
    fake_db.create_tasks.side_effect = fake_create_tasks

    with (
        patch("services.rag.roadmap_pipeline.DatabaseService", fake_db),
        patch("services.rag.roadmap_pipeline.embed_batch", return_value=[[0.1, 0.2]]),
        patch("services.rag.roadmap_pipeline.acall_llm_json", side_effect=fake_acall_llm_json),
    ):
        result = generate_node_tasks("grp1", "grp1_mach-so", force=False)

    assert routes_called == ["fast", "strong"]
    assert result["hasCoding"] is False
    assert result["expectedTaskTypes"] == ["theory", "quiz"]
    assert [t["task_type"] for t in result["tasks"]] == ["theory", "quiz"]

    with (
        patch("services.rag.roadmap_pipeline.DatabaseService", fake_db),
        patch("services.rag.roadmap_pipeline.acall_llm_json") as mock_llm_cached,
    ):
        cached_result = generate_node_tasks("grp1", "grp1_mach-so", force=False)

    assert cached_result["cached"] is True
    assert cached_result["expectedTaskTypes"] == ["theory", "quiz"]
    mock_llm_cached.assert_not_called()
