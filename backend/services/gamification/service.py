from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from services.database import DatabaseError, DatabaseService
from services.gamification.achievements_catalog import (
    ACHIEVEMENTS_BY_ID,
    ACHIEVEMENTS_CATALOG,
    _resolve_task_type,
    calculate_level_and_rank,
    extract_node_difficulty,
    xp_for_task_type,
)
from services.rag.roadmap_pipeline import evaluate_roadmap_completion

logger = logging.getLogger(__name__)


def _is_quiz_perfect(quiz_entry: Any) -> bool:
    if not isinstance(quiz_entry, dict):
        return False
    questions_map = quiz_entry.get("questionsMap")
    if isinstance(questions_map, dict) and questions_map:
        values = [v for v in questions_map.values() if isinstance(v, dict)]
        if not values:
            return False
        return all(bool(v.get("isCorrect")) for v in values)
    score = quiz_entry.get("score")
    total = quiz_entry.get("total")
    if isinstance(score, (int, float)) and isinstance(total, (int, float)) and total > 0:
        return score >= total
    if quiz_entry.get("isCorrect") is True and not questions_map:
        return True
    return False


def _has_zero_tutor_activity(progress: dict[str, Any] | None, node_id: str | None) -> bool:
    if not progress or not node_id:
        return False
    tutor_state = progress.get("tutor_state")
    if not isinstance(tutor_state, dict):
        return False
    prefix = f"{node_id}:"
    for key, entry in tutor_state.items():
        if not str(key).startswith(prefix) or not isinstance(entry, dict):
            continue
        messages = entry.get("messages")
        if isinstance(messages, list) and len(messages) > 0:
            return True
    return False


def _extract_node_id_from_task_id(task_id: str) -> str:
    tid = str(task_id or "").strip()
    for suffix in ("-task-1", "-task-2", "-task-3", "_theory", "_quiz", "_coding", "-theory", "-quiz", "-coding"):
        if tid.endswith(suffix):
            return tid[: -len(suffix)]
    return tid


def _build_node_difficulty_map(
    task_ids: list[str],
    known_nodes: list[dict[str, Any]] | None = None,
) -> dict[str, str]:
    diff_by_node: dict[str, str] = {}
    for node in known_nodes or []:
        if isinstance(node, dict) and node.get("id"):
            diff_by_node[str(node["id"])] = extract_node_difficulty(node)

    missing_node_ids = {
        _extract_node_id_from_task_id(tid)
        for tid in task_ids
        if tid and _extract_node_id_from_task_id(tid) not in diff_by_node
    }
    for nid in missing_node_ids:
        if not nid:
            continue
        try:
            node_row = DatabaseService.get_roadmap_node_by_id(nid)
            diff_by_node[nid] = extract_node_difficulty(node_row)
        except Exception:
            diff_by_node[nid] = "beginner"

    return diff_by_node


def _is_beginner_node(node: dict[str, Any]) -> bool:
    difficulty = str(
        node.get("difficulty")
        or node.get("level")
        or (node.get("socratic_profile") or {}).get("difficulty")
        or ""
    ).strip().lower()
    if difficulty == "beginner":
        return True
    prereqs = node.get("prerequisites")
    return not isinstance(prereqs, list) or len(prereqs) == 0


def evaluate_retroactive_achievement_ids(
    *,
    completed_tasks: dict[str, Any] | None,
    groups_count: int = 0,
    nodes_by_group: dict[str, list[dict[str, Any]]] | None = None,
) -> list[str]:
    candidates: list[str] = []
    done_map: dict[str, bool] = {
        str(k): bool(v)
        for k, v in (completed_tasks or {}).items()
        if v
    }

    if groups_count >= 1:
        candidates.append("first_roadmap")

    theory_nodes: set[str] = set()
    quiz_nodes: set[str] = set()
    coding_nodes: set[str] = set()
    for tid in done_map:
        tt = _resolve_task_type(None, tid)
        nid = _extract_node_id_from_task_id(tid)
        if tt == "theory":
            theory_nodes.add(nid)
        elif tt == "quiz":
            quiz_nodes.add(nid)
        elif tt == "coding":
            coding_nodes.add(nid)

    if len(coding_nodes) >= 1:
        candidates.append("first_blood")
    if len(coding_nodes) >= 5:
        candidates.append("bug_crusher")
    if len(theory_nodes) >= 3:
        candidates.append("theory_explorer")
    if len(quiz_nodes) >= 3:
        candidates.append("quiz_master")

    mastered_nodes = 0
    has_completed_roadmap = False
    has_branch_conqueror = False

    for _gid, nodes in (nodes_by_group or {}).items():
        if not nodes:
            continue
        evaluated = evaluate_roadmap_completion(nodes, done_map)
        if not evaluated:
            continue
        completed_in_group = sum(1 for n in evaluated if n.get("status") == "completed")
        mastered_nodes += completed_in_group
        if completed_in_group == len(evaluated):
            has_completed_roadmap = True
        if _all_beginner_nodes_completed(evaluated):
            has_branch_conqueror = True

    if mastered_nodes >= 1:
        candidates.append("first_mastery")
    if has_completed_roadmap:
        candidates.append("roadmap_complete")
    if has_branch_conqueror:
        candidates.append("branch_conqueror")

    return list(dict.fromkeys(candidates))


def _load_user_groups_and_nodes(user_id: str) -> tuple[int, dict[str, list[dict[str, Any]]]]:
    if not user_id:
        return 0, {}
    try:
        groups = DatabaseService.list_groups_by_user(str(user_id)) or []
    except Exception:
        return 0, {}
    nodes_by_group: dict[str, list[dict[str, Any]]] = {}
    for g in groups:
        gid = str(g.get("id") or "")
        if not gid:
            continue
        try:
            nodes = DatabaseService.get_roadmap_nodes_by_group(gid) or []
            if nodes:
                nodes_by_group[gid] = nodes
        except Exception:
            continue
    return len(groups), nodes_by_group


def _all_beginner_nodes_completed(evaluated_nodes: list[dict[str, Any]]) -> bool:
    if not evaluated_nodes:
        return False
    beginner_nodes = [n for n in evaluated_nodes if _is_beginner_node(n)]
    if not beginner_nodes:
        return False
    return all(n.get("status") == "completed" for n in beginner_nodes)


def check_and_unlock_achievements(
    user_id: str,
    event_type: str,
    context: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    if not user_id:
        return []
    ctx = context or {}

    try:
        existing_rows = DatabaseService.get_user_achievements(str(user_id))
    except DatabaseError:
        logger.warning("Could not read user_achievements for user_id=%s", user_id)
        return []

    already_unlocked = {
        str(row.get("achievement_id"))
        for row in existing_rows
        if row.get("achievement_id")
    }

    candidates: list[str] = []

    if event_type == "visualize":
        candidates.append("xray_vision")

    if event_type == "coding_accepted":
        candidates.append("first_blood")
        task_id = ctx.get("task_id")
        if task_id and "one_shot" not in already_unlocked:
            try:
                submissions = DatabaseService.get_submissions_by_user(
                    str(user_id), task_id=str(task_id), limit=5
                )
                if len(submissions) <= 1:
                    candidates.append("one_shot")
            except DatabaseError:
                pass

    if event_type in ("task_completed", "coding_accepted", "quiz_completed", "progress_updated"):
        task_type = str(ctx.get("task_type") or "").lower()
        if task_type == "coding":
            candidates.append("first_blood")

        if ctx.get("quiz_perfect") is True:
            candidates.append("perfectionist")
        else:
            quiz_answers = ctx.get("quiz_answers")
            target_task_ids = ctx.get("newly_completed_task_ids") or (
                [ctx["task_id"]] if ctx.get("task_id") else []
            )
            if isinstance(quiz_answers, dict):
                for tid in target_task_ids:
                    if _is_quiz_perfect(quiz_answers.get(str(tid))):
                        candidates.append("perfectionist")
                        break

        progress = ctx.get("progress")
        node_ids = ctx.get("node_ids") or (
            [ctx["node_id"]] if ctx.get("node_id") else []
        )
        if progress is None and node_ids and "zeros_apprentice" not in already_unlocked:
            try:
                progress = DatabaseService.get_user_progress(str(user_id))
            except DatabaseError:
                progress = None
        for nid in node_ids:
            if _has_zero_tutor_activity(progress, str(nid)):
                candidates.append("zeros_apprentice")
                break

        evaluated_nodes = ctx.get("evaluated_nodes")
        if (
            isinstance(evaluated_nodes, list)
            and "branch_conqueror" not in already_unlocked
            and _all_beginner_nodes_completed(evaluated_nodes)
        ):
            candidates.append("branch_conqueror")

        completed_tasks_map = (progress or {}).get("completed_tasks") if isinstance(progress, dict) else None
        if completed_tasks_map is None:
            try:
                latest_prog = DatabaseService.get_user_progress(str(user_id))
                completed_tasks_map = (latest_prog or {}).get("completed_tasks")
            except Exception:
                completed_tasks_map = None
        groups_count, nodes_by_group = _load_user_groups_and_nodes(str(user_id))
        candidates.extend(
            evaluate_retroactive_achievement_ids(
                completed_tasks=completed_tasks_map,
                groups_count=groups_count,
                nodes_by_group=nodes_by_group,
            )
        )

    newly_ids = [
        aid
        for aid in dict.fromkeys(candidates)
        if aid in ACHIEVEMENTS_BY_ID and aid not in already_unlocked
    ]
    if not newly_ids:
        return []

    now_iso = datetime.now(timezone.utc).isoformat()
    unlocked_at_by_id: dict[str, str] = {}
    try:
        persisted_rows = DatabaseService.unlock_user_achievements(str(user_id), newly_ids)
        for row in persisted_rows:
            aid = str(row.get("achievement_id") or "")
            if aid:
                unlocked_at_by_id[aid] = str(row.get("unlocked_at") or now_iso)
    except DatabaseError:
        logger.warning("Could not persist user_achievements for user_id=%s", user_id)
        return []

    return [
        {
            **ACHIEVEMENTS_BY_ID[aid],
            "unlocked": True,
            "unlockedAt": unlocked_at_by_id.get(aid, now_iso),
        }
        for aid in newly_ids
    ]


def _serialize_next_node(node: dict[str, Any]) -> dict[str, Any]:
    tasks = node.get("tasks") if isinstance(node.get("tasks"), list) else []
    first_task_type = "theory"
    if tasks:
        first_task_type = str(tasks[0].get("task_type") or tasks[0].get("type") or "theory")
    return {
        "id": node.get("id"),
        "groupId": node.get("group_id"),
        "shortCode": node.get("short_code") or "01",
        "label": node.get("label") or node.get("id") or "",
        "description": node.get("description") or "",
        "complexity": node.get("target_complexity") or "",
        "firstTaskType": first_task_type,
    }


MAX_NODE_HEARTS = 5
MAX_CODING_HINTS = 3


def _extract_quiz_accuracy(
    quiz_answers: dict[str, Any] | None,
    node_tasks: list[dict[str, Any]],
) -> int | None:
    if not isinstance(quiz_answers, dict):
        return None
    quiz_task_ids = [
        str(t.get("id"))
        for t in node_tasks
        if t.get("id") and str(t.get("task_type") or t.get("type") or "").lower() == "quiz"
    ]
    for qtid in quiz_task_ids:
        entry = quiz_answers.get(qtid)
        if not isinstance(entry, dict):
            continue
        qmap = entry.get("questionsMap")
        if isinstance(qmap, dict) and qmap:
            vals = [v for v in qmap.values() if isinstance(v, dict)]
            if vals:
                correct = sum(1 for v in vals if bool(v.get("isCorrect")))
                return round((correct / len(vals)) * 100)
        score = entry.get("score")
        total = entry.get("total")
        if isinstance(score, (int, float)) and isinstance(total, (int, float)) and total > 0:
            return round((float(score) / float(total)) * 100)
    return None


def compute_node_evaluation(
    *,
    user_id: str,
    node_tasks: list[dict[str, Any]],
    quiz_answers: dict[str, Any] | None = None,
    node_metrics: dict[str, Any] | None = None,
) -> dict[str, Any]:
    metrics = node_metrics if isinstance(node_metrics, dict) else {}

    quiz_accuracy = _extract_quiz_accuracy(quiz_answers, node_tasks)
    if quiz_accuracy is None and isinstance(metrics.get("quizAccuracy"), (int, float)):
        quiz_accuracy = max(0, min(100, round(float(metrics["quizAccuracy"]))))

    hearts_left = metrics.get("heartsLeft")
    if isinstance(hearts_left, (int, float)):
        hearts_left = max(0, min(MAX_NODE_HEARTS, int(hearts_left)))
    else:
        hearts_left = MAX_NODE_HEARTS

    hearts_lost = metrics.get("heartsLost")
    if isinstance(hearts_lost, (int, float)):
        hearts_lost = max(0, int(hearts_lost))
    else:
        hearts_lost = max(0, MAX_NODE_HEARTS - hearts_left)

    retry_count = max(0, int(metrics.get("retryCount") or 0))
    hints_used = max(0, min(MAX_CODING_HINTS, int(metrics.get("hintsUsed") or 0)))

    coding_attempts = metrics.get("codingAttempts")
    if isinstance(coding_attempts, (int, float)) and coding_attempts > 0:
        coding_attempts = int(coding_attempts)
    else:
        coding_task = next(
            (
                t
                for t in node_tasks
                if t.get("id") and str(t.get("task_type") or t.get("type") or "").lower() == "coding"
            ),
            None,
        )
        if coding_task and user_id:
            try:
                subs = DatabaseService.get_submissions_by_user(
                    str(user_id), task_id=str(coding_task["id"]), limit=50
                )
                coding_attempts = max(1, len(subs))
            except DatabaseError:
                coding_attempts = 1
        else:
            coding_attempts = 0

    score = 100
    if quiz_accuracy is not None:
        score -= round(((100 - quiz_accuracy) / 100.0) * 35)
    score -= min(25, hearts_lost * 5)
    score -= min(20, retry_count * 10)
    if coding_attempts > 1:
        score -= min(16, (coding_attempts - 1) * 4)
    score -= min(15, hints_used * 5)
    score = max(0, min(100, int(score)))

    if score >= 90:
        rank = "S"
        feedback = "Excellent! You mastered the theory and applied it accurately."
    elif score >= 80:
        rank = "A"
        feedback = "Great work! Your problem-solving is solid, with only minor details to polish."
    elif score >= 65:
        rank = "B"
        feedback = "Well done! You grasped the core concepts — a bit more practice will sharpen your precision."
    else:
        rank = "C"
        feedback = "Completed, but the fundamentals here still need reinforcement — consider reviewing and retrying."

    return {
        "score": score,
        "rank": rank,
        "feedback": feedback,
        "quizAccuracy": quiz_accuracy if quiz_accuracy is not None else 100,
        "heartsLeft": hearts_left,
        "maxHearts": MAX_NODE_HEARTS,
        "codingAttempts": coding_attempts,
        "hintsUsed": hints_used,
        "maxHints": MAX_CODING_HINTS,
        "retryCount": retry_count,
    }


def evaluate_task_completion_rewards(
    user_id: str,
    *,
    task_id: str | None = None,
    event_type: str = "task_completed",
    prev_completed_tasks: dict[str, Any] | None = None,
    new_completed_tasks: dict[str, Any] | None = None,
    quiz_answers: dict[str, Any] | None = None,
    progress_row: dict[str, Any] | None = None,
    node_metrics: dict[str, Any] | None = None,
) -> dict[str, Any]:
    prev_done = {str(k): True for k, v in (prev_completed_tasks or {}).items() if v}
    curr_done = {str(k): True for k, v in (new_completed_tasks or {}).items() if v}
    if task_id:
        curr_done[str(task_id)] = True

    newly_completed_ids = [tid for tid in curr_done if tid not in prev_done]
    if not newly_completed_ids:
        current_tokens = 0
        try:
            current_tokens = DatabaseService.get_user_hint_tokens(str(user_id))
        except DatabaseError:
            current_tokens = 0
        return {
            "newlyUnlocked": [],
            "xpEarned": 0,
            "tokensEarned": 0,
            "tokens_earned": 0,
            "hintTokens": current_tokens,
            "hint_tokens": current_tokens,
            "levelUp": False,
            "nodeCompleted": False,
            "newlyCompleted": False,
            "newly_completed": False,
            "completedNode": None,
            "nextNodes": [],
            "nodeEvaluation": None,
            "courseCompleted": False,
            "capstoneJustUnlocked": False,
            "nextTargetKind": None,
            "capstoneProgress": None,
        }

    target_task_id = str(task_id) if task_id and str(task_id) in newly_completed_ids else newly_completed_ids[-1]
    task_row: dict[str, Any] | None = None
    try:
        task_row = DatabaseService.get_task_by_id(target_task_id)
    except DatabaseError:
        task_row = None

    task_type = str((task_row or {}).get("task_type") or "")
    target_node_id = str((task_row or {}).get("node_id") or "")
    node_ids = [target_node_id] if target_node_id else []

    node_completed = False
    completed_node_payload: dict[str, Any] | None = None
    completed_node_tasks: list[dict[str, Any]] = []
    next_nodes: list[dict[str, Any]] = []
    evaluated_after: list[dict[str, Any]] = []
    target_node: dict[str, Any] | None = None
    course_completed = False
    capstone_just_unlocked = False
    next_target_kind: str | None = None
    capstone_progress: dict[str, int] | None = None

    def _is_capstone_node(node_obj: dict[str, Any] | None) -> bool:
        if not isinstance(node_obj, dict):
            return False
        prof = (
            node_obj.get("socratic_profile")
            if isinstance(node_obj.get("socratic_profile"), dict)
            else {}
        )
        if bool(node_obj.get("is_capstone") or prof.get("is_capstone")):
            return True
        ntype = str(node_obj.get("node_type") or prof.get("node_type") or "").lower()
        return ntype == "capstone"

    if target_node_id:
        try:
            target_node = DatabaseService.get_roadmap_node_by_id(target_node_id)
        except DatabaseError:
            target_node = None

        group_id = str((target_node or {}).get("group_id") or "")
        if group_id:
            try:
                group_nodes = DatabaseService.get_roadmap_nodes_by_group(group_id) or []
            except DatabaseError:
                group_nodes = []

            if group_nodes:
                evaluated_before = evaluate_roadmap_completion(group_nodes, prev_done)
                evaluated_after = evaluate_roadmap_completion(group_nodes, curr_done)
                before_by_id = {str(n.get("id")): n for n in evaluated_before}
                after_by_id = {str(n.get("id")): n for n in evaluated_after}

                before_target = before_by_id.get(target_node_id)
                after_target = after_by_id.get(target_node_id)
                if (
                    after_target
                    and after_target.get("status") == "completed"
                    and (not before_target or before_target.get("status") != "completed")
                ):
                    node_completed = True
                    completed_node_tasks = (
                        after_target.get("tasks")
                        if isinstance(after_target.get("tasks"), list)
                        else []
                    )
                    completed_node_payload = {
                        "id": after_target.get("id"),
                        "shortCode": after_target.get("short_code") or "01",
                        "label": after_target.get("label") or target_node_id,
                    }

                    capstone_node = next(
                        (n for n in evaluated_after if _is_capstone_node(n)),
                        None,
                    )
                    if capstone_node:
                        cap_prereqs = [
                            str(p)
                            for p in (capstone_node.get("prerequisites") or [])
                            if p and str(p) in after_by_id
                        ]
                        if cap_prereqs:
                            completed_leaves = sum(
                                1
                                for pid in cap_prereqs
                                if after_by_id[pid].get("status") == "completed"
                            )
                            capstone_progress = {
                                "completedLeaves": completed_leaves,
                                "totalLeaves": len(cap_prereqs),
                            }

                    is_current_capstone = _is_capstone_node(after_target)
                    all_group_completed = all(
                        n.get("status") == "completed" for n in evaluated_after
                    )

                    if is_current_capstone or all_group_completed:
                        course_completed = True
                        next_target_kind = "course_completed"
                        next_nodes = []
                    else:
                        cap_id = str(capstone_node.get("id") or "") if capstone_node else ""
                        cap_before = before_by_id.get(cap_id) if cap_id else None
                        cap_unlocked_now = bool(
                            capstone_node
                            and capstone_node.get("status") == "current"
                            and (not cap_before or cap_before.get("status") != "current")
                        )
                        if cap_unlocked_now and capstone_node:
                            capstone_just_unlocked = True
                            next_target_kind = "capstone"
                            cap_serialized = _serialize_next_node(capstone_node)
                            cap_serialized["isCapstone"] = True
                            next_nodes = [cap_serialized]
                        else:
                            direct_children = [
                                c
                                for c in evaluated_after
                                if str(c.get("id") or "")
                                and str(c.get("id") or "") != target_node_id
                                and not _is_capstone_node(c)
                                and target_node_id
                                in [str(p) for p in (c.get("prerequisites") or []) if p]
                                and c.get("status") == "current"
                            ]
                            if direct_children:
                                next_target_kind = "child"
                                next_nodes = [
                                    _serialize_next_node(c) for c in direct_children
                                ]
                            else:
                                other_active = sorted(
                                    (
                                        c
                                        for c in evaluated_after
                                        if str(c.get("id") or "")
                                        and str(c.get("id") or "") != target_node_id
                                        and not _is_capstone_node(c)
                                        and c.get("status") == "current"
                                    ),
                                    key=lambda n: int(n.get("sequence_order") or 999),
                                )
                                if other_active:
                                    next_target_kind = "other_branch"
                                    next_nodes = [_serialize_next_node(other_active[0])]
                                elif capstone_node and capstone_node.get("status") == "current":
                                    capstone_just_unlocked = True
                                    next_target_kind = "capstone"
                                    cap_serialized = _serialize_next_node(capstone_node)
                                    cap_serialized["isCapstone"] = True
                                    next_nodes = [cap_serialized]
        elif target_node:
            try:
                node_tasks = DatabaseService.get_tasks_by_node_id(target_node_id) or []
            except DatabaseError:
                node_tasks = []
            if node_tasks:
                was_done = all(prev_done.get(str(t.get("id"))) for t in node_tasks)
                now_done = all(curr_done.get(str(t.get("id"))) for t in node_tasks)
                if now_done and not was_done:
                    node_completed = True
                    completed_node_tasks = node_tasks
                    completed_node_payload = {
                        "id": target_node.get("id"),
                        "shortCode": target_node.get("short_code") or "01",
                        "label": target_node.get("label") or target_node_id,
                    }

    effective_quiz_answers = (
        quiz_answers
        if isinstance(quiz_answers, dict) and quiz_answers
        else (progress_row or {}).get("quiz_answers")
    )
    node_evaluation = (
        compute_node_evaluation(
            user_id=user_id,
            node_tasks=completed_node_tasks,
            quiz_answers=effective_quiz_answers,
            node_metrics=node_metrics,
        )
        if node_completed
        else None
    )

    newly_unlocked = check_and_unlock_achievements(
        user_id,
        event_type,
        {
            "task_id": target_task_id,
            "task_type": task_type,
            "newly_completed_task_ids": newly_completed_ids,
            "node_id": target_node_id,
            "node_ids": node_ids,
            "quiz_answers": quiz_answers,
            "progress": progress_row,
            "evaluated_nodes": evaluated_after,
        },
    )

    known_nodes_for_xp: list[dict[str, Any]] = []
    if isinstance(evaluated_after, list):
        known_nodes_for_xp.extend(evaluated_after)
    if isinstance(target_node, dict):
        known_nodes_for_xp.append(target_node)

    all_done_ids = [str(tid) for tid, done in curr_done.items() if done]
    difficulty_by_node = _build_node_difficulty_map(
        list(set(newly_completed_ids + all_done_ids)),
        known_nodes=known_nodes_for_xp,
    )

    task_xp = sum(
        xp_for_task_type(
            task_type if tid == target_task_id else None,
            tid,
            difficulty=difficulty_by_node.get(_extract_node_id_from_task_id(tid), "beginner"),
        )
        for tid in newly_completed_ids
    )
    badge_xp = sum(int(item.get("xpReward") or 0) for item in newly_unlocked)
    xp_earned = task_xp + badge_xp

    tokens_earned = 0
    level_up = False
    new_level = 1
    hint_tokens = 0
    try:
        curr_task_xp = sum(
            xp_for_task_type(
                None,
                str(tid),
                difficulty=difficulty_by_node.get(_extract_node_id_from_task_id(str(tid)), "beginner"),
            )
            for tid, done in curr_done.items()
            if done
        )
        unlocked_rows = DatabaseService.get_user_achievements(str(user_id))
        unlocked_ids = {str(r.get("achievement_id")) for r in unlocked_rows if r.get("achievement_id")}
        curr_ach_xp = sum(
            int(ACHIEVEMENTS_BY_ID[aid].get("xpReward") or 0)
            for aid in unlocked_ids
            if aid in ACHIEVEMENTS_BY_ID
        )
        total_xp_after = curr_task_xp + curr_ach_xp
        total_xp_before = max(0, total_xp_after - xp_earned)
        old_level = int(calculate_level_and_rank(total_xp_before)["level"])
        new_level = int(calculate_level_and_rank(total_xp_after)["level"])
        levels_gained = max(0, new_level - old_level)
        if levels_gained > 0:
            level_up = True
            tokens_earned = levels_gained * 3
            hint_tokens = DatabaseService.add_user_hint_tokens(
                str(user_id),
                tokens_earned,
                current_level=old_level,
            )
        else:
            hint_tokens = DatabaseService.get_user_hint_tokens(
                str(user_id),
                current_level=new_level,
            )
    except Exception:
        logger.warning("Could not compute level-up hint tokens for user_id=%s", user_id)

    return {
        "newlyUnlocked": newly_unlocked,
        "xpEarned": xp_earned,
        "tokensEarned": tokens_earned,
        "tokens_earned": tokens_earned,
        "hintTokens": hint_tokens,
        "hint_tokens": hint_tokens,
        "levelUp": level_up,
        "newLevel": new_level,
        "nodeCompleted": node_completed,
        "newlyCompleted": node_completed,
        "newly_completed": node_completed,
        "completedNode": completed_node_payload,
        "nextNodes": next_nodes,
        "nodeEvaluation": node_evaluation,
        "courseCompleted": course_completed,
        "capstoneJustUnlocked": capstone_just_unlocked,
        "nextTargetKind": next_target_kind,
        "capstoneProgress": capstone_progress,
    }


def get_user_gamification_summary(user_id: str) -> dict[str, Any]:
    progress: dict[str, Any] | None = None
    unlocked_rows: list[dict[str, Any]] = []

    if user_id:
        try:
            progress = DatabaseService.get_user_progress(str(user_id))
        except DatabaseError:
            progress = None
        try:
            unlocked_rows = DatabaseService.get_user_achievements(str(user_id))
        except DatabaseError:
            unlocked_rows = []

    completed_tasks = (progress or {}).get("completed_tasks")
    task_xp = 0
    if isinstance(completed_tasks, dict):
        done_ids = [str(tid) for tid, done in completed_tasks.items() if done]
        diff_by_node = _build_node_difficulty_map(done_ids)
        for tid in done_ids:
            task_xp += xp_for_task_type(
                None,
                tid,
                difficulty=diff_by_node.get(_extract_node_id_from_task_id(tid), "beginner"),
            )

    unlocked_map: dict[str, str | None] = {}
    for row in unlocked_rows:
        aid = str(row.get("achievement_id") or "")
        if aid:
            unlocked_map[aid] = row.get("unlocked_at")

    if user_id:
        groups_count, nodes_by_group = _load_user_groups_and_nodes(str(user_id))
        retro_candidates = evaluate_retroactive_achievement_ids(
            completed_tasks=completed_tasks if isinstance(completed_tasks, dict) else {},
            groups_count=groups_count,
            nodes_by_group=nodes_by_group,
        )
        missing_retro = [
            aid
            for aid in retro_candidates
            if aid in ACHIEVEMENTS_BY_ID and aid not in unlocked_map
        ]
        if missing_retro:
            now_iso = datetime.now(timezone.utc).isoformat()
            try:
                persisted_retro = DatabaseService.unlock_user_achievements(
                    str(user_id), missing_retro
                )
                for row in persisted_retro:
                    aid = str(row.get("achievement_id") or "")
                    if aid:
                        unlocked_map[aid] = str(row.get("unlocked_at") or now_iso)
                for aid in missing_retro:
                    unlocked_map.setdefault(aid, now_iso)
            except Exception:
                logger.warning("Could not persist retroactive achievements for user_id=%s", user_id)

    achievement_xp = 0
    achievements: list[dict[str, Any]] = []
    for item in ACHIEVEMENTS_CATALOG:
        aid = item["id"]
        is_unlocked = aid in unlocked_map
        if is_unlocked:
            achievement_xp += int(item.get("xpReward") or 0)
        achievements.append(
            {
                **item,
                "unlocked": is_unlocked,
                "unlockedAt": unlocked_map.get(aid),
            }
        )

    total_xp = task_xp + achievement_xp
    rank_info = calculate_level_and_rank(total_xp)
    hint_tokens = 0
    if user_id:
        try:
            hint_tokens = DatabaseService.get_user_hint_tokens(
                str(user_id),
                current_level=int(rank_info["level"]),
            )
        except Exception:
            hint_tokens = 0

    return {
        "totalXp": total_xp,
        "taskXp": task_xp,
        "achievementXp": achievement_xp,
        "level": rank_info["level"],
        "rankTitle": rank_info["rankTitle"],
        "rankName": rank_info["rankName"],
        "currentLevelXp": rank_info["currentLevelXp"],
        "nextLevelXp": rank_info["nextLevelXp"],
        "hintTokens": hint_tokens,
        "hint_tokens": hint_tokens,
        "unlockedCount": len(unlocked_map),
        "totalCount": len(ACHIEVEMENTS_CATALOG),
        "achievements": achievements,
    }
