from __future__ import annotations

from typing import Any

DIFFICULTY_XP_REWARDS: dict[str, dict[str, int]] = {
    "beginner": {
        "theory": 25,
        "quiz": 50,
        "coding": 100,
    },
    "intermediate": {
        "theory": 35,
        "quiz": 75,
        "coding": 140,
    },
    "advanced": {
        "theory": 50,
        "quiz": 100,
        "coding": 200,
    },
}

TASK_XP_REWARDS: dict[str, int] = DIFFICULTY_XP_REWARDS["beginner"]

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
    {
        "id": "first_roadmap",
        "title": "First Blueprint",
        "description": "Create your first course roadmap from study materials.",
        "icon": "map",
        "xpReward": 50,
    },
    {
        "id": "first_mastery",
        "title": "First Mastery",
        "description": "Complete all tasks in your first learning node.",
        "icon": "check-circle",
        "xpReward": 100,
    },
    {
        "id": "theory_explorer",
        "title": "Theory Seeker",
        "description": "Complete the Theory stage across 3 different nodes.",
        "icon": "book-open",
        "xpReward": 75,
    },
    {
        "id": "quiz_master",
        "title": "Quiz Ace",
        "description": "Pass the Quiz stage across 3 different nodes.",
        "icon": "brain",
        "xpReward": 100,
    },
    {
        "id": "bug_crusher",
        "title": "Bug Crusher",
        "description": "Solve 5 Coding challenges with Accepted.",
        "icon": "bug",
        "xpReward": 175,
    },
    {
        "id": "roadmap_complete",
        "title": "Tree Conqueror",
        "description": "Reach 100% completion on any course roadmap.",
        "icon": "crown",
        "xpReward": 300,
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


def _match_difficulty_token(raw_value: Any) -> str | None:
    raw = str(raw_value or "").strip().lower()
    if not raw:
        return None
    if raw in DIFFICULTY_XP_REWARDS:
        return raw
    if "adv" in raw or "hard" in raw or "capstone" in raw or "nâng cao" in raw or "nang cao" in raw:
        return "advanced"
    if "inter" in raw or "med" in raw or "trung bình" in raw or "trung binh" in raw:
        return "intermediate"
    if "beg" in raw or "easy" in raw or "basic" in raw or "cơ bản" in raw or "co ban" in raw or "nền tảng" in raw or "nen tang" in raw:
        return "beginner"
    return None


def normalize_difficulty(difficulty: str | None) -> str:
    return _match_difficulty_token(difficulty) or "beginner"


def extract_node_difficulty(node: dict[str, Any] | None) -> str:
    if not isinstance(node, dict):
        return "beginner"
    profile = node.get("socratic_profile") or node.get("socraticProfile")
    profile_diff = profile.get("difficulty") if isinstance(profile, dict) else None
    for candidate in (
        node.get("difficulty"),
        node.get("level"),
        profile_diff,
        node.get("target_complexity"),
        node.get("complexity"),
    ):
        matched = _match_difficulty_token(candidate)
        if matched:
            return matched
    return "beginner"


def _resolve_task_type(task_type: str | None, task_id: str | None = None) -> str:
    normalized = str(task_type or "").strip().lower()
    if normalized in ("theory", "quiz", "coding"):
        return normalized
    tid = str(task_id or "").lower()
    if tid.endswith("_coding") or "-coding" in tid or tid.endswith("-task-3"):
        return "coding"
    if tid.endswith("_quiz") or "-quiz" in tid or tid.endswith("-task-2"):
        return "quiz"
    return "theory"


def xp_for_task_type(
    task_type: str | None,
    task_id: str | None = None,
    difficulty: str | None = None,
) -> int:
    tier = normalize_difficulty(difficulty)
    resolved_type = _resolve_task_type(task_type, task_id)
    return DIFFICULTY_XP_REWARDS[tier][resolved_type]


def xp_for_node(
    difficulty: str | None = None,
    *,
    has_coding: bool = True,
    task_types: list[str] | None = None,
) -> int:
    tier = normalize_difficulty(difficulty)
    table = DIFFICULTY_XP_REWARDS[tier]
    if task_types:
        return sum(table[_resolve_task_type(tt)] for tt in task_types)
    if has_coding:
        return table["theory"] + table["quiz"] + table["coding"]
    return table["theory"] + table["quiz"]
