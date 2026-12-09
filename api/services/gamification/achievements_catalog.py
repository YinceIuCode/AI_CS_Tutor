from __future__ import annotations

from typing import Any

TASK_XP_REWARDS: dict[str, int] = {
    "theory": 25,
    "quiz": 50,
    "coding": 100,
}

ACHIEVEMENTS_CATALOG: list[dict[str, Any]] = [
    {
        "id": "first_blood",
        "title": "First Blood",
        "description": "Pass your first Coding challenge with Accepted.",
        "icon": "flame",
        "xpReward": 100,
    },
    {
        "id": "one_shot",
        "title": "One Shot",
        "description": "Submit Accepted on a Coding problem on your very first attempt.",
        "icon": "crosshair",
        "xpReward": 150,
    },
    {
        "id": "perfectionist",
        "title": "Perfectionist",
        "description": "Score 100% on a Quiz with zero mistakes.",
        "icon": "sparkles",
        "xpReward": 100,
    },
    {
        "id": "xray_vision",
        "title": "X-Ray Vision",
        "description": "Inspect code execution with the Visualizer for the first time.",
        "icon": "scan-eye",
        "xpReward": 75,
    },
    {
        "id": "zeros_apprentice",
        "title": "OffByOne's Apprentice",
        "description": "Consult OffByOne AI and complete a task in that node.",
        "icon": "bot",
        "xpReward": 75,
    },
    {
        "id": "branch_conqueror",
        "title": "Branch Conqueror",
        "description": "Complete all Beginner-level nodes in your current course.",
        "icon": "trophy",
        "xpReward": 250,
    },
]

ACHIEVEMENTS_BY_ID: dict[str, dict[str, Any]] = {
    item["id"]: item for item in ACHIEVEMENTS_CATALOG
}

RANK_TIERS: list[tuple[int, int, str]] = [
    (1, 0, "Novice"),
    (2, 300, "Pointer Whisperer"),
    (3, 700, "Algorithm Architect"),
    (4, 1300, "Systems Master"),
    (5, 2100, "Grandmaster"),
]


def calculate_level_and_rank(total_xp: int) -> dict[str, Any]:
    xp = max(0, int(total_xp))
    current_level = 1
    current_floor = 0
    rank_title = "Novice"
    next_level_xp = 300

    for idx, (lvl, floor, title) in enumerate(RANK_TIERS):
        if xp >= floor:
            current_level = lvl
            current_floor = floor
            rank_title = title
            if idx + 1 < len(RANK_TIERS):
                next_level_xp = RANK_TIERS[idx + 1][1]
            else:
                extra_levels = (xp - floor) // 1000
                current_level = lvl + extra_levels
                current_floor = floor + extra_levels * 1000
                next_level_xp = current_floor + 1000
        else:
            break

    return {
        "level": current_level,
        "rankTitle": f"Lv.{current_level} {rank_title}",
        "rankName": rank_title,
        "currentLevelXp": current_floor,
        "nextLevelXp": next_level_xp,
    }


def xp_for_task_type(task_type: str | None, task_id: str | None = None) -> int:
    normalized = str(task_type or "").strip().lower()
    if normalized in TASK_XP_REWARDS:
        return TASK_XP_REWARDS[normalized]
    tid = str(task_id or "").lower()
    if tid.endswith("_coding") or "-coding" in tid or tid.endswith("-task-3"):
        return TASK_XP_REWARDS["coding"]
    if tid.endswith("_quiz") or "-quiz" in tid or tid.endswith("-task-2"):
        return TASK_XP_REWARDS["quiz"]
    return TASK_XP_REWARDS["theory"]
