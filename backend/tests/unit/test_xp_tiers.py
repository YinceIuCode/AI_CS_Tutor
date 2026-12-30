from services.gamification.achievements_catalog import (
    ACHIEVEMENTS_BY_ID,
    ACHIEVEMENTS_CATALOG,
    DIFFICULTY_XP_REWARDS,
    extract_node_difficulty,
    xp_for_node,
    xp_for_task_type,
)
from services.gamification.service import evaluate_retroactive_achievement_ids


def test_beginner_three_tasks_total_175_xp():
    total = (
        xp_for_task_type("theory", difficulty="Beginner")
        + xp_for_task_type("quiz", difficulty="Beginner")
        + xp_for_task_type("coding", difficulty="Beginner")
    )
    assert total == 175
    assert xp_for_node("Beginner") == 175


def test_intermediate_three_tasks_total_250_xp():
    total = (
        xp_for_task_type("theory", difficulty="Intermediate")
        + xp_for_task_type("quiz", difficulty="Intermediate")
        + xp_for_task_type("coding", difficulty="Intermediate")
    )
    assert total == 250
    assert xp_for_node("Intermediate") == 250


def test_advanced_three_tasks_total_350_xp():
    total = (
        xp_for_task_type("theory", difficulty="Advanced")
        + xp_for_task_type("quiz", difficulty="Advanced")
        + xp_for_task_type("coding", difficulty="Advanced")
    )
    assert total == 350
    assert xp_for_node("Advanced") == 350


def test_missing_difficulty_falls_back_to_beginner():
    assert xp_for_task_type("theory", difficulty=None) == DIFFICULTY_XP_REWARDS["beginner"]["theory"]
    assert xp_for_task_type("quiz", difficulty="") == DIFFICULTY_XP_REWARDS["beginner"]["quiz"]
    assert xp_for_task_type("coding", difficulty="unknown") == DIFFICULTY_XP_REWARDS["beginner"]["coding"]
    assert xp_for_node(None) == 175


def test_extract_node_difficulty_from_socratic_profile():
    node = {"id": "n1", "socratic_profile": {"difficulty": "Intermediate"}}
    assert extract_node_difficulty(node) == "intermediate"
    assert xp_for_node(extract_node_difficulty(node), has_coding=False) == 110


def test_achievements_catalog_preserves_legacy_ids_and_has_12_badges():
    assert len(ACHIEVEMENTS_CATALOG) == 12
    legacy_ids = {
        "first_blood",
        "one_shot",
        "perfectionist",
        "xray_vision",
        "zeros_apprentice",
        "branch_conqueror",
    }
    assert legacy_ids.issubset(set(ACHIEVEMENTS_BY_ID.keys()))


def test_retroactive_achievements_unlock_correctly():
    completed = {
        "g1_n1-task-1": True,
        "g1_n1-task-2": True,
        "g1_n1-task-3": True,
        "g1_n2-task-1": True,
        "g1_n2-task-2": True,
        "g1_n2-task-3": True,
        "g1_n3-task-1": True,
        "g1_n3-task-2": True,
        "g1_n3-task-3": True,
        "g1_n4-task-3": True,
        "g1_n5-task-3": True,
    }
    nodes_by_group = {
        "g1": [
            {
                "id": "g1_n1",
                "difficulty": "Beginner",
                "prerequisites": [],
                "tasks": [
                    {"id": "g1_n1-task-1", "task_type": "theory"},
                    {"id": "g1_n1-task-2", "task_type": "quiz"},
                    {"id": "g1_n1-task-3", "task_type": "coding"},
                ],
            },
            {
                "id": "g1_n2",
                "difficulty": "Intermediate",
                "prerequisites": ["g1_n1"],
                "tasks": [
                    {"id": "g1_n2-task-1", "task_type": "theory"},
                    {"id": "g1_n2-task-2", "task_type": "quiz"},
                    {"id": "g1_n2-task-3", "task_type": "coding"},
                ],
            },
        ]
    }
    unlocked = set(
        evaluate_retroactive_achievement_ids(
            completed_tasks=completed,
            groups_count=1,
            nodes_by_group=nodes_by_group,
        )
    )
    assert "first_roadmap" in unlocked
    assert "first_mastery" in unlocked
    assert "theory_explorer" in unlocked
    assert "quiz_master" in unlocked
    assert "first_blood" in unlocked
    assert "bug_crusher" in unlocked
    assert "roadmap_complete" in unlocked
    assert "branch_conqueror" in unlocked
