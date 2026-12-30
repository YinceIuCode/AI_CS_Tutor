from __future__ import annotations

from typing import Any

import pytest

from modules.authenticate.security import create_access_token
from modules.common.config import settings
from services.database import DatabaseService
from services.gamification import (
    ACHIEVEMENTS_CATALOG,
    calculate_level_and_rank,
    check_and_unlock_achievements,
    evaluate_task_completion_rewards,
)


@pytest.fixture(autouse=True)
def _settings(monkeypatch):
    monkeypatch.setattr(
        settings, "api_jwt_key", "test-secret-key-for-gamification-tests-32b"
    )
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


def test_get_achievements_returns_xp_level_rank_and_catalog(client, monkeypatch):
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(
            lambda _uid: {
                "completed_tasks": {
                    "g1_node1_theory": True,
                    "g1_node1_quiz": True,
                    "g1_node1_coding": True,
                }
            }
        ),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_achievements",
        staticmethod(
            lambda _uid: [
                {
                    "user_id": "user-1",
                    "achievement_id": "first_blood",
                    "unlocked_at": "2026-12-08T00:00:00Z",
                },
                {
                    "user_id": "user-1",
                    "achievement_id": "one_shot",
                    "unlocked_at": "2026-12-08T00:01:00Z",
                },
            ]
        ),
    )

    resp = client.get("/api/achievements", headers=_auth("user-1"))
    assert resp.status_code == 200
    body = resp.json()
    assert body["taskXp"] == 175
    assert body["achievementXp"] == 250
    assert body["totalXp"] == 425
    assert body["level"] == 2
    assert body["rankTitle"] == "Lv.2 Pointer Whisperer"
    assert body["nextLevelXp"] == 700
    assert body["unlockedCount"] == 2
    assert body["totalCount"] == len(ACHIEVEMENTS_CATALOG)

    by_id = {item["id"]: item for item in body["achievements"]}
    assert by_id["first_blood"]["unlocked"] is True
    assert by_id["first_blood"]["unlockedAt"] == "2026-12-08T00:00:00Z"
    assert by_id["xray_vision"]["unlocked"] is False


def test_check_and_unlock_achievements_does_not_duplicate(monkeypatch):
    unlocked_store: list[dict[str, Any]] = []

    monkeypatch.setattr(
        DatabaseService,
        "get_user_achievements",
        staticmethod(lambda _uid: list(unlocked_store)),
    )

    def _unlock(uid: str, aids: list[str]) -> list[dict[str, Any]]:
        rows = [
            {
                "user_id": uid,
                "achievement_id": aid,
                "unlocked_at": "2026-12-08T10:00:00Z",
            }
            for aid in aids
        ]
        unlocked_store.extend(rows)
        return rows

    monkeypatch.setattr(
        DatabaseService, "unlock_user_achievements", staticmethod(_unlock)
    )

    first = check_and_unlock_achievements("user-1", "visualize")
    assert [a["id"] for a in first] == ["xray_vision"]
    assert first[0]["xpReward"] == 75

    second = check_and_unlock_achievements("user-1", "visualize")
    assert second == []


def test_evaluate_task_completion_rewards_unlocks_next_branching_nodes_and_badges(
    monkeypatch,
):
    group_id = "grp-1"
    nodes = [
        {
            "id": "g1_basics",
            "group_id": group_id,
            "short_code": "01",
            "label": "Basics",
            "prerequisites": [],
            "target_complexity": "O(1)",
            "tasks": [
                {"id": "g1_basics_theory", "task_type": "theory"},
                {"id": "g1_basics_quiz", "task_type": "quiz"},
            ],
        },
        {
            "id": "g1_arrays",
            "group_id": group_id,
            "short_code": "02",
            "label": "Arrays",
            "prerequisites": ["g1_basics"],
            "target_complexity": "O(N)",
            "tasks": [{"id": "g1_arrays_theory", "task_type": "theory"}],
        },
        {
            "id": "g1_pointers",
            "group_id": group_id,
            "short_code": "03",
            "label": "Pointers",
            "prerequisites": ["g1_basics"],
            "target_complexity": "O(1)",
            "tasks": [{"id": "g1_pointers_theory", "task_type": "theory"}],
        },
    ]

    monkeypatch.setattr(
        DatabaseService,
        "get_task_by_id",
        staticmethod(
            lambda _tid: {
                "id": "g1_basics_quiz",
                "node_id": "g1_basics",
                "task_type": "quiz",
            }
        ),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_node_by_id",
        staticmethod(lambda _nid: nodes[0]),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_nodes_by_group",
        staticmethod(lambda _gid: nodes),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_achievements",
        staticmethod(lambda _uid: []),
    )
    monkeypatch.setattr(
        DatabaseService,
        "unlock_user_achievements",
        staticmethod(
            lambda uid, aids: [
                {"user_id": uid, "achievement_id": aid, "unlocked_at": "2026-12-08T12:00:00Z"}
                for aid in aids
            ]
        ),
    )

    rewards = evaluate_task_completion_rewards(
        "user-1",
        task_id="g1_basics_quiz",
        event_type="progress_updated",
        prev_completed_tasks={"g1_basics_theory": True},
        new_completed_tasks={"g1_basics_theory": True, "g1_basics_quiz": True},
        quiz_answers={
            "g1_basics_quiz": {
                "questionsMap": {
                    "0": {"isCorrect": True},
                    "1": {"isCorrect": True},
                }
            }
        },
        progress_row={
            "tutor_state": {
                "g1_basics:quiz": {"messages": [{"role": "user", "content": "help"}]}
            }
        },
    )

    assert rewards["nodeCompleted"] is True
    assert rewards["completedNode"]["id"] == "g1_basics"
    assert [n["id"] for n in rewards["nextNodes"]] == ["g1_arrays", "g1_pointers"]
    unlocked_ids = {a["id"] for a in rewards["newlyUnlocked"]}
    assert unlocked_ids == {"perfectionist", "zeros_apprentice", "branch_conqueror"}
    assert rewards["xpEarned"] == 50 + 100 + 75 + 250


def test_calculate_level_and_rank_tiers():
    assert calculate_level_and_rank(0)["rankTitle"] == "Lv.1 Novice"
    assert calculate_level_and_rank(300)["rankTitle"] == "Lv.2 Pointer Whisperer"
    assert calculate_level_and_rank(700)["rankTitle"] == "Lv.3 Algorithm Architect"
    assert calculate_level_and_rank(1300)["rankTitle"] == "Lv.4 Systems Master"


def test_cpp_library_constraints_validator_and_backward_compat():
    from services.exercise.constraints import validate_cpp_constraints

    content = {
        "constraints": {
            "allowed_headers": ["<iostream>"],
            "forbidden_headers": ["<vector>", "<algorithm>", "<bits/stdc++.h>"],
            "forbidden_keywords": ["std::sort", "vector<"],
            "rule_summary": "Chỉ dùng mảng tĩnh và đệ quy cơ bản.",
        }
    }

    valid_with_comments = """
    // #include <vector>
    /* std::sort(a, a + n); */
    #include <iostream>
    int main() { return 0; }
    """
    assert validate_cpp_constraints(valid_with_comments, content) is None

    v_forbid_hdr = validate_cpp_constraints("#include <iostream>\n#include <vector>\nint main(){}", content)
    assert v_forbid_hdr is not None
    assert "<vector>" in v_forbid_hdr.violated_item

    v_not_allowed = validate_cpp_constraints("#include <iostream>\n#include <map>\nint main(){}", content)
    assert v_not_allowed is not None
    assert "<map>" in v_not_allowed.violated_item

    v_keyword = validate_cpp_constraints("#include <iostream>\nint main(){ std::sort(a, b); }", content)
    assert v_keyword is not None
    assert v_keyword.violated_item == "std::sort"

    legacy_content = {"constraints": ["1 <= N <= 10^5", "Time Limit: 2s"]}
    assert validate_cpp_constraints("#include <bits/stdc++.h>\nint main(){}", legacy_content) is None
    assert validate_cpp_constraints("#include <vector>\nint main(){}", {}) is None


def test_compute_node_evaluation_rank_s_and_rank_c():
    from services.gamification import compute_node_evaluation

    tasks = [
        {"id": "n1_theory", "task_type": "theory"},
        {"id": "n1_quiz", "task_type": "quiz"},
        {"id": "n1_coding", "task_type": "coding"},
    ]

    perfect = compute_node_evaluation(
        user_id="user-1",
        node_tasks=tasks,
        quiz_answers={"n1_quiz": {"questionsMap": {"Q1": {"isCorrect": True}, "Q2": {"isCorrect": True}}}},
        node_metrics={"heartsLeft": 5, "heartsLost": 0, "retryCount": 0, "hintsUsed": 0, "codingAttempts": 1},
    )
    assert perfect["score"] == 100
    assert perfect["rank"] == "S"

    struggling = compute_node_evaluation(
        user_id="user-1",
        node_tasks=tasks,
        quiz_answers={"n1_quiz": {"questionsMap": {"Q1": {"isCorrect": True}, "Q2": {"isCorrect": False}}}},
        node_metrics={"heartsLeft": 1, "heartsLost": 4, "retryCount": 1, "hintsUsed": 3, "codingAttempts": 4},
    )
    assert struggling["score"] < 65
    assert struggling["rank"] == "C"


def test_source_language_detection_and_policy():
    from services.ai.language_policy import (
        build_content_language_policy,
        detect_source_language,
    )

    en_slide = "Algorithm Efficiency and Big-O Notation. Time complexity measures operations as input size N grows."
    vi_slide = "Độ phức tạp thuật toán và ký hiệu Big-O. Đánh giá thời gian chạy của chương trình theo kích thước đầu vào."

    assert detect_source_language(en_slide) == "English"
    assert detect_source_language(vi_slide) == "Vietnamese"
    assert "100% of ALL output" in build_content_language_policy("English")
    assert "VIETNAMESE" in build_content_language_policy("Vietnamese")
