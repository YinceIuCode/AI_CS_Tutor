from __future__ import annotations

import asyncio
import copy
import logging
from typing import Annotated, Any

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel

from modules.authenticate.deps import (
    get_current_user,
    get_optional_current_user,
    require_self_or_admin,
)
from modules.common.request import (
    QuizAttemptRequest,
    QuizEvaluateRequest,
    UpdateProgressRequest,
)
from modules.common.response import (
    UserProgressDTO,
    error_response,
    success_response,
)
from modules.lecture.roadmap_generator import (
    generate_module_tasks,
    generate_roadmap_skeleton,
)
from services.database import DatabaseError, DatabaseService
from services.exercise.problems import sanitize_problem_content
from services.gamification import evaluate_task_completion_rewards
from services.gamification.achievements_catalog import (
    extract_node_difficulty,
    xp_for_node,
)
from services.rag.roadmap_pipeline import (
    evaluate_roadmap_completion,
    is_node_prefetching,
    prefetch_unlocked_nodes_for_user,
    resolve_node_expected_task_types,
    schedule_node_prefetch,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/lecture", tags=["Lecture"])

_DEFAULT_DOCUMENT_ID = "00000005-0000-4000-8000-000000000001"
_COURSE_TITLES = (
    (("oop", "cs102"), "CS102 - Object-Oriented Programming (HCMUS)"),
    (("dsa", "cs101"), "CS101 - Data Structures & Algorithms (HCMUS)"),
)


class RoadmapGenerateRequest(BaseModel):
    topic: str = "Cấu trúc dữ liệu & Giải thuật bằng C++"
    language: str = "C++"
    moduleCount: int = 3
    targetModules: list[str] | None = None


class ModuleDetailGenerateRequest(BaseModel):
    courseTitle: str = "Cấu trúc dữ liệu & Giải thuật bằng C++"
    language: str = "C++"
    module: dict[str, Any]
    forceRegenerate: bool = False


def _database_error_response(action: str):
    logger.exception("Database error during %s", action)
    return error_response(
        message="Database service is currently unavailable. Please try again later.",
        status_code=503,
    )


def _load_task(task_id: str) -> dict[str, Any] | None:
    return DatabaseService.get_task_by_id(task_id)


def _course_title(document_name: str | None) -> str:
    lowered = (document_name or "").lower()
    for needles, title in _COURSE_TITLES:
        if any(needle in lowered for needle in needles):
            return title
    if document_name:
        return document_name.rsplit(".", 1)[0].replace("_", " ")
    return "Course Roadmap"


def _document_meta(document: dict[str, Any] | None) -> dict[str, Any]:
    document = document or {}
    return {
        "id": document.get("id") or _DEFAULT_DOCUMENT_ID,
        "name": document.get("name") or "CS101_DSA_Syllabus_HCMUS.pdf",
        "size": document.get("file_size") or "0 MB",
        "chunks": document.get("chunks_count") or 0,
        "status": document.get("status") or "indexed",
        "indexedAt": document.get("indexed_at"),
    }


def _load_completed_tasks(user_id: str | None) -> dict[str, bool]:
    if not user_id:
        return {}
    try:
        progress = DatabaseService.get_user_progress(str(user_id))
    except DatabaseError:
        logger.warning("Failed to load user_progress for user_id=%s", user_id)
        return {}
    raw_completed = progress.get("completed_tasks") if isinstance(progress, dict) else None
    if not isinstance(raw_completed, dict):
        return {}
    return {str(k): True for k, v in raw_completed.items() if v}


def _resolve_task_statuses(
    tasks: list[dict[str, Any]],
    completed_tasks: dict[str, bool],
    *,
    node_locked: bool = False,
) -> list[str]:
    if node_locked:
        return ["locked"] * len(tasks)
    statuses: list[str] = []
    found_current = False
    for task in tasks:
        tid = str(task.get("id") or "")
        if tid and completed_tasks.get(tid):
            statuses.append("completed")
        elif not found_current:
            statuses.append("current")
            found_current = True
        else:
            statuses.append("locked")
    return statuses


_TASK_TYPE_ORDER: dict[str, int] = {
    "theory": 0,
    "quiz": 1,
    "coding": 2,
}


def _sort_tasks_canonically(tasks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(
        tasks,
        key=lambda t: (
            _TASK_TYPE_ORDER.get(str(t.get("task_type") or t.get("type") or "").lower(), 99),
            int(t.get("sequence_order") or 99),
        ),
    )


def _serialize_task(task: dict[str, Any], task_status: str = "locked") -> dict[str, Any]:
    return {
        "id": task.get("id"),
        "title": task.get("title"),
        "description": task.get("description"),
        "type": task.get("task_type"),
        "status": task_status,
        "completed": task_status == "completed",
        "sequenceOrder": task.get("sequence_order"),
    }


def _serialize_node(
    node: dict[str, Any],
    tasks: list[dict[str, Any]],
    completed_tasks: dict[str, bool] | None = None,
) -> dict[str, Any]:
    done_map = completed_tasks or {}
    ordered_tasks = _sort_tasks_canonically(tasks)
    prerequisites = node.get("prerequisites")
    if not isinstance(prerequisites, list):
        prerequisites = []

    raw_status = node.get("status")
    node_status = raw_status if isinstance(raw_status, str) and raw_status else ("current" if not prerequisites else "locked")
    node_locked = node_status == "locked"

    task_statuses = _resolve_task_statuses(ordered_tasks, done_map, node_locked=node_locked)
    node_tasks = [
        _serialize_task(task, task_status)
        for task, task_status in zip(ordered_tasks, task_statuses)
    ]

    total_tasks = len(node_tasks)
    if node_locked:
        completed_count = 0
        progress_pct = 0
    else:
        completed_count = sum(1 for s in task_statuses if s == "completed")
        progress_pct = round((completed_count / total_tasks) * 100) if total_tasks > 0 else 0
        if total_tasks > 0 and completed_count >= total_tasks:
            node_status = "completed"

    return {
        "id": node.get("id"),
        "shortCode": node.get("short_code"),
        "label": node.get("label"),
        "description": node.get("description"),
        "complexity": node.get("target_complexity"),
        "prerequisites": prerequisites,
        "sequenceOrder": node.get("sequence_order"),
        "documentId": node.get("document_id"),
        "document_id": node.get("document_id"),
        "socraticProfile": node.get("socratic_profile") or {},
        "status": node_status,
        "totalTasks": total_tasks,
        "completedTasks": completed_count,
        "progress": progress_pct,
        "tasks": node_tasks,
    }


def _sanitize_quiz_content(content: dict[str, Any]) -> None:
    content.pop("explanation", None)
    content.pop("correctAnswer", None)
    content.pop("correctOption", None)
    content.pop("answer", None)

    def _sanitize_options(container: dict[str, Any]) -> None:
        options = container.get("options")
        if isinstance(options, list):
            for option in options:
                if isinstance(option, dict):
                    option.pop("isCorrect", None)
                    option.pop("is_correct", None)
        container.pop("explanation", None)
        container.pop("correctOption", None)
        container.pop("correctAnswer", None)
        container.pop("answer", None)

    _sanitize_options(content)
    questions = content.get("questions")
    if isinstance(questions, list):
        for question in questions:
            if isinstance(question, dict):
                _sanitize_options(question)


_CODING_SOLUTION_KEYS = (
    "solution_code",
    "solutionCode",
    "reference_solution",
    "referenceSolution",
)


def _sanitize_coding_content(content: dict[str, Any], *, title: str = "") -> None:
    sanitized = sanitize_problem_content(content, title=title)
    content.clear()
    content.update(sanitized)


def _sanitize_theory_content(content: dict[str, Any]) -> None:
    from services.rag.roadmap_pipeline import normalize_theory_markdown

    has_takeaways = bool(
        (isinstance(content.get("keyTakeaways"), list) and content.get("keyTakeaways"))
        or (isinstance(content.get("key_takeaways"), list) and content.get("key_takeaways"))
    )
    for key in ("markdownContent", "markdown", "content"):
        val = content.get(key)
        if isinstance(val, str) and val:
            content[key] = normalize_theory_markdown(val, has_key_takeaways=has_takeaways)


def _sanitize_task_content(
    task_type: str, raw_content: Any, *, title: str = ""
) -> dict[str, Any]:
    content = copy.deepcopy(raw_content) if isinstance(raw_content, dict) else {}
    if task_type == "theory":
        _sanitize_theory_content(content)
    elif task_type == "quiz":
        _sanitize_quiz_content(content)
    elif task_type == "coding":
        _sanitize_coding_content(content, title=title)
    return content


def _find_correct_option(
    content: dict[str, Any],
) -> tuple[dict[str, Any] | None, dict[str, Any]]:
    questions = content.get("questions")
    if isinstance(questions, list) and questions:
        first_question = next(
            (question for question in questions if isinstance(question, dict)),
            {},
        )
        return _find_correct_option(first_question)

    options = content.get("options")
    if isinstance(options, list):
        for option in options:
            if isinstance(option, dict) and bool(
                option.get("isCorrect", option.get("is_correct", False))
            ):
                return option, content
    return None, content


@router.post("/roadmap/generate")
def generate_roadmap_tier1(request: RoadmapGenerateRequest):
    try:
        skeleton = generate_roadmap_skeleton(
            topic=request.topic,
            language=request.language,
            module_count=request.moduleCount,
            target_modules=request.targetModules,
        )
        return success_response(skeleton)
    except Exception as exc:
        return error_response(
            f"Không thể sinh khung Roadmap: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )


@router.post("/roadmap/modules/{module_id}/generate")
def generate_module_detail_tier2(module_id: str, request: ModuleDetailGenerateRequest):
    if not request.forceRegenerate:
        existing_rows = DatabaseService.get_tasks_by_node_id(module_id)
        by_type = {row.get("task_type"): row for row in existing_rows if row.get("task_type")}
        if {"theory", "quiz"}.issubset(by_type.keys()):
            ordered_types = [t for t in ("theory", "quiz", "coding") if t in by_type]
            cached_tasks = {
                t_type: {
                    "id": by_type[t_type]["id"],
                    "type": t_type,
                    "title": by_type[t_type].get("title", ""),
                    **(by_type[t_type].get("content") or {}),
                }
                for t_type in ordered_types
            }
            return success_response(
                {
                    "moduleId": module_id,
                    "isGenerated": True,
                    "source": "database",
                    "retriesUsed": 0,
                    "tasks": cached_tasks,
                }
            )

    module_meta = {**request.module, "id": request.module.get("id") or module_id}
    try:
        tasks, retries_used, validation_errors = generate_module_tasks(
            course_title=request.courseTitle,
            module_meta=module_meta,
            language=request.language,
        )
        return success_response(
            {
                "moduleId": module_id,
                "isGenerated": True,
                "source": "llm",
                "retriesUsed": retries_used,
                "validationErrors": validation_errors,
                "tasks": tasks,
            }
        )
    except Exception as exc:
        return error_response(
            f"Không thể sinh chi tiết module '{module_id}': {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )


@router.get("/roadmaps")
@router.get("/roadmap")
def get_roadmap(
    document_id: str | None = None,
    current_user: dict[str, Any] | None = Depends(get_optional_current_user),
):
    try:
        documents = DatabaseService.get_documents()
        document = next(
            (doc for doc in documents if doc.get("id") == document_id), None
        )
        if document is None and document_id:
            document = DatabaseService.get_document_by_id(document_id)
        if document is None and documents:
            document = documents[0]
        if document is None:
            document = {"id": _DEFAULT_DOCUMENT_ID}

        effective_id = document.get("id") or document_id or _DEFAULT_DOCUMENT_ID
        nodes = DatabaseService.get_roadmap_nodes(effective_id)
        tasks = DatabaseService.get_tasks_for_roadmap(effective_id)
    except DatabaseError as exc:
        return _database_error_response(f"roadmap: {exc}")

    tasks_by_node: dict[str, list[dict[str, Any]]] = {}
    for task in tasks:
        node_id = task.get("node_id")
        if node_id:
            tasks_by_node.setdefault(str(node_id), []).append(task)

    completed_tasks = _load_completed_tasks(str(current_user["id"])) if current_user else {}
    nodes_with_tasks = [
        {**node, "tasks": tasks_by_node.get(str(node.get("id")), [])}
        for node in nodes
    ]
    evaluated_nodes = evaluate_roadmap_completion(nodes_with_tasks, completed_tasks)

    serialized_nodes = [
        _serialize_node(
            node,
            node.get("tasks") if isinstance(node.get("tasks"), list) else [],
            completed_tasks=completed_tasks,
        )
        for node in evaluated_nodes
    ]
    total_tasks = sum(node["totalTasks"] for node in serialized_nodes)
    completed_task_count = sum(node["completedTasks"] for node in serialized_nodes)
    completion_percent = (
        round((completed_task_count / total_tasks) * 100) if total_tasks > 0 else 0
    )
    unlocked = sum(1 for node in serialized_nodes if node["status"] != "locked")
    meta = _document_meta(document)
    title = _course_title(meta["name"])

    return success_response(
        data={
            "courseTitle": title,
            "title": title,
            "completionPercent": completion_percent,
            "unlockedCount": unlocked,
            "totalCount": len(serialized_nodes),
            "nodes": serialized_nodes,
            "documentMeta": meta,
            "knowledgeBase": {
                "documents": [meta],
                "totalDocuments": 1,
                "ragStatus": "RAG Citations Active",
            },
            "totalTasks": total_tasks,
        },
        message="Roadmap retrieved.",
    )


@router.get("/roadmap/nodes/{node_id}")
def get_roadmap_node_detail(
    node_id: str,
    current_user: dict = Depends(get_current_user),
):
    node = DatabaseService.get_roadmap_node_by_id(node_id)
    if not node:
        return error_response(
            f"Roadmap node '{node_id}' không tồn tại.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    group_id = node.get("group_id")
    if group_id and current_user.get("role") not in ("admin", "tutor"):
        group = DatabaseService.get_group_by_id(str(group_id))
        if not group or str(group.get("user_id")) != str(current_user["id"]):
            return error_response(
                "Access denied. You do not own this course group.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

    raw_tasks = _sort_tasks_canonically(DatabaseService.get_tasks_by_node_id(node_id))
    completed_tasks = _load_completed_tasks(str(current_user["id"]))
    task_statuses = _resolve_task_statuses(raw_tasks, completed_tasks)

    formatted_tasks = []
    for idx, (t, task_status) in enumerate(zip(raw_tasks, task_statuses)):
        t_type = str(t.get("task_type") or "theory")
        sanitized = _sanitize_task_content(
            t_type, t.get("content"), title=str(t.get("title") or "")
        )
        formatted_tasks.append(
            {
                **sanitized,
                "id": t["id"],
                "nodeId": t.get("node_id") or node_id,
                "title": t.get("title") or sanitized.get("title") or f"Task {idx + 1}",
                "description": t.get("description") or sanitized.get("description") or "",
                "type": t_type,
                "status": task_status,
                "completed": task_status == "completed",
            }
        )

    total_tasks = len(formatted_tasks)
    completed_count = sum(1 for t in formatted_tasks if t["status"] == "completed")
    progress_pct = round((completed_count / total_tasks) * 100) if total_tasks > 0 else 0
    node_status = "completed" if (total_tasks > 0 and completed_count >= total_tasks) else "current"

    complexity = node.get("target_complexity") or node.get("complexity") or ""
    has_coding, expected_task_types = resolve_node_expected_task_types(
        node, existing_tasks=raw_tasks
    )
    present_types = {str(t.get("type") or "").lower() for t in formatted_tasks}
    missing_expected = [t for t in expected_task_types if t not in present_types]
    is_generating = is_node_prefetching(node_id)
    if (
        group_id
        and "theory" in present_types
        and missing_expected
        and not is_generating
    ):
        scheduled = schedule_node_prefetch(str(group_id), [node_id], max_nodes=1)
        if scheduled:
            is_generating = True

    node_difficulty = extract_node_difficulty(node)
    node_xp_reward = xp_for_node(
        node_difficulty,
        has_coding=has_coding,
        task_types=expected_task_types or None,
    )
    return success_response(
        {
            "id": node["id"],
            "groupId": node.get("group_id"),
            "shortCode": node.get("short_code") or "01",
            "label": node.get("label") or node_id,
            "description": node.get("description") or "",
            "complexity": complexity,
            "target_complexity": complexity,
            "difficulty": node_difficulty.capitalize(),
            "xpReward": node_xp_reward,
            "xp_reward": node_xp_reward,
            "prerequisites": node.get("prerequisites") if isinstance(node.get("prerequisites"), list) else [],
            "groundingStatus": node.get("grounding_status") or "ungrounded",
            "hasCoding": has_coding,
            "expectedTaskTypes": expected_task_types,
            "isGenerating": is_generating,
            "totalTasks": total_tasks,
            "completedTasks": completed_count,
            "progress": progress_pct,
            "status": node_status,
            "tasks": formatted_tasks,
            "socraticProfile": node.get("socratic_profile") or {},
        }
    )


def _check_task_access(
    task: dict[str, Any],
    current_user: dict[str, Any],
):
    if current_user.get("role") in ("admin", "tutor"):
        return None
    node_id = task.get("node_id")
    if not node_id:
        return None
    try:
        node = DatabaseService.get_roadmap_node_by_id(str(node_id))
    except DatabaseError:
        return None
    if not node or not node.get("group_id"):
        return None
    group = DatabaseService.get_group_by_id(str(node["group_id"]))
    if not group or str(group.get("user_id")) != str(current_user["id"]):
        return error_response(
            "Access denied. You do not own this course group.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return None


def _is_privileged_completion_task(task_id: str) -> bool:
    lowered = str(task_id or "").strip().lower()
    if lowered.endswith(("-task-2", "-task-3", "_quiz", "_coding", "-quiz", "-coding")):
        return True
    try:
        task = DatabaseService.get_task_by_id(task_id)
        if task and str(task.get("task_type") or "").lower() in ("quiz", "coding"):
            return True
    except DatabaseError:
        pass
    return False


def _filter_client_completed_tasks(
    prev_completed: dict[str, bool],
    incoming_completed: dict[str, Any],
    current_user: dict[str, Any],
) -> dict[str, bool]:
    merged = dict(prev_completed)
    is_privileged = current_user.get("role") in ("admin", "tutor")
    for raw_k, v in incoming_completed.items():
        if not v:
            continue
        key = str(raw_k)
        if is_privileged or prev_completed.get(key) or not _is_privileged_completion_task(key):
            merged[key] = True
    return merged


@router.get("/tasks/{task_id}")
def get_task_detail(
    task_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    try:
        task = _load_task(task_id)
    except DatabaseError as exc:
        return _database_error_response(f"tasks.get: {exc}")

    if not task:
        return error_response(message="Task not found.", status_code=404)

    denied = _check_task_access(task, current_user)
    if denied is not None:
        return denied

    task_type = str(task.get("task_type") or "theory")
    content = _sanitize_task_content(
        task_type, task.get("content"), title=str(task.get("title") or "")
    )

    payload: dict[str, Any] = dict(content)
    payload["id"] = task.get("id")
    payload.setdefault("nodeId", task.get("node_id"))
    payload.setdefault("node_id", task.get("node_id"))
    payload["title"] = task.get("title") or content.get("title") or ""
    payload["description"] = task.get("description") or content.get("description")
    payload["type"] = task_type
    payload.setdefault("taskType", task_type)
    payload.setdefault("sequenceOrder", task.get("sequence_order"))
    return success_response(data=payload, message="Task retrieved.")


def _resolve_correct_option_id(
    target_q: dict[str, Any],
) -> str | None:
    correct_opt = target_q.get("correctOption")
    if correct_opt:
        return str(correct_opt).strip()
    options = target_q.get("options") if isinstance(target_q.get("options"), list) else []
    for opt in options:
        if isinstance(opt, dict) and opt.get("isCorrect") is True:
            opt_id = opt.get("id")
            if opt_id is not None:
                return str(opt_id).strip()
    return None


def _persist_verified_quiz_completion(
    *,
    user_id: str,
    task_id: str,
    quiz_answer_record: dict[str, Any] | None = None,
    node_metrics: dict[str, Any] | None = None,
) -> tuple[dict[str, bool], dict[str, Any], int]:
    prev_progress: dict[str, Any] | None = None
    try:
        prev_progress = DatabaseService.get_user_progress(user_id)
    except DatabaseError:
        prev_progress = None

    prev_completed_raw = (prev_progress or {}).get("completed_tasks")
    prev_completed = (
        {str(k): True for k, v in prev_completed_raw.items() if v}
        if isinstance(prev_completed_raw, dict)
        else {}
    )
    already_completed = bool(prev_completed.get(str(task_id)))
    new_completed = {**prev_completed, str(task_id): True}

    prev_quiz_raw = (prev_progress or {}).get("quiz_answers")
    merged_quiz = dict(prev_quiz_raw) if isinstance(prev_quiz_raw, dict) else {}
    existing_entry = merged_quiz.get(str(task_id))
    prev_attempts = (
        int(existing_entry.get("attempts") or 0)
        if isinstance(existing_entry, dict)
        else 0
    )

    if already_completed:
        frozen_attempts = max(1, prev_attempts)
        rewards = evaluate_task_completion_rewards(
            user_id,
            task_id=task_id,
            event_type="quiz_passed",
            prev_completed_tasks=prev_completed,
            new_completed_tasks=new_completed,
            quiz_answers=merged_quiz,
            progress_row=prev_progress,
            node_metrics=node_metrics,
        )
        return new_completed, rewards, frozen_attempts

    next_attempts = prev_attempts + 1
    if quiz_answer_record is not None:
        merged_quiz[str(task_id)] = {
            **quiz_answer_record,
            "attempts": next_attempts,
            "passedAttempts": next_attempts,
        }

    update_payload: dict[str, Any] = {
        "user_id": user_id,
        "completed_tasks": new_completed,
        "quiz_answers": merged_quiz,
    }
    try:
        DatabaseService.upsert_user_progress(update_payload)
    except DatabaseError:
        pass

    prefetch_unlocked_nodes_for_user(user_id, new_completed)
    rewards = evaluate_task_completion_rewards(
        user_id,
        task_id=task_id,
        event_type="quiz_passed",
        prev_completed_tasks=prev_completed,
        new_completed_tasks=new_completed,
        quiz_answers=merged_quiz,
        progress_row=prev_progress,
        node_metrics=node_metrics,
    )
    return new_completed, rewards, next_attempts


def _record_failed_quiz_attempt(
    *,
    user_id: str,
    task_id: str,
) -> tuple[dict[str, bool], int, bool]:
    prev_progress: dict[str, Any] | None = None
    try:
        prev_progress = DatabaseService.get_user_progress(user_id)
    except DatabaseError:
        prev_progress = None

    prev_completed_raw = (prev_progress or {}).get("completed_tasks")
    completed_tasks = (
        {str(k): True for k, v in prev_completed_raw.items() if v}
        if isinstance(prev_completed_raw, dict)
        else {}
    )
    already_completed = bool(completed_tasks.get(str(task_id)))

    prev_quiz_raw = (prev_progress or {}).get("quiz_answers")
    merged_quiz = dict(prev_quiz_raw) if isinstance(prev_quiz_raw, dict) else {}
    existing_entry = merged_quiz.get(str(task_id))
    prev_attempts = (
        int(existing_entry.get("attempts") or 0)
        if isinstance(existing_entry, dict)
        else 0
    )

    if already_completed:
        return completed_tasks, max(1, prev_attempts), True

    next_attempts = prev_attempts + 1
    next_entry = dict(existing_entry) if isinstance(existing_entry, dict) else {}
    next_entry["attempts"] = next_attempts
    merged_quiz[str(task_id)] = next_entry
    try:
        DatabaseService.upsert_user_progress(
            {
                "user_id": user_id,
                "quiz_answers": merged_quiz,
            }
        )
    except DatabaseError:
        pass
    return completed_tasks, next_attempts, False


@router.post("/quiz/evaluate")
def evaluate_quiz(
    request: QuizEvaluateRequest,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    task = DatabaseService.get_task_by_id(request.taskId)
    if not task:
        return error_response("Task not found.", status_code=status.HTTP_404_NOT_FOUND)

    denied = _check_task_access(task, current_user)
    if denied is not None:
        return denied

    user_id = str(current_user["id"])
    content = task.get("content") if isinstance(task.get("content"), dict) else {}
    questions = content.get("questions") if isinstance(content.get("questions"), list) else []

    if request.answers is not None:
        effective_questions: list[dict[str, Any]] = (
            [q for q in questions if isinstance(q, dict)]
            if questions
            else ([content] if isinstance(content, dict) else [])
        )
        total_count = len(effective_questions)
        results_map: dict[str, dict[str, Any]] = {}
        correct_count = 0

        for idx, q_obj in enumerate(effective_questions):
            q_key = f"Q{idx + 1}"
            if isinstance(request.answers, dict):
                raw_selected = (
                    request.answers.get(q_key)
                    if q_key in request.answers
                    else request.answers.get(str(idx))
                )
            elif isinstance(request.answers, list) and idx < len(request.answers):
                raw_selected = request.answers[idx]
            else:
                raw_selected = None

            selected = str(raw_selected).strip() if raw_selected is not None and str(raw_selected).strip() else None
            correct_opt = _resolve_correct_option_id(q_obj)
            explanation = q_obj.get("explanation") or content.get("explanation") or "Correct answer!"
            is_correct = bool(
                selected
                and correct_opt
                and selected.upper() == correct_opt.upper()
            )
            if is_correct:
                correct_count += 1
            results_map[q_key] = {
                "selected": selected,
                "checked": True,
                "isCorrect": is_correct,
                "correctOption": correct_opt if is_correct else None,
                "explanation": explanation if is_correct else "",
            }

        required_pass = max(1, (total_count * 3 + 3) // 4) if total_count > 0 else 0
        passed = total_count > 0 and correct_count >= required_pass

        completed_tasks: dict[str, bool] = {}
        rewards: dict[str, Any] = {
            "newlyUnlocked": [],
            "xpEarned": 0,
            "tokensEarned": 0,
            "tokens_earned": 0,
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
        if passed:
            completed_tasks, rewards, attempt_count = _persist_verified_quiz_completion(
                user_id=user_id,
                task_id=request.taskId,
                quiz_answer_record={
                    "questionsMap": results_map,
                    "isSubmitted": True,
                    "quizSubmitted": True,
                },
                node_metrics=request.nodeMetrics,
            )
            attempts_frozen = True
        else:
            completed_tasks, attempt_count, attempts_frozen = _record_failed_quiz_attempt(
                user_id=user_id,
                task_id=request.taskId,
            )

        return success_response(
            {
                "passed": passed,
                "correctCount": correct_count,
                "totalCount": total_count,
                "requiredPass": required_pass,
                "results": results_map,
                "completedTasks": completed_tasks,
                "attempts": attempt_count,
                "attemptsFrozen": attempts_frozen,
                "rewards": rewards,
                **rewards,
            }
        )

    if not request.selectedOption:
        return error_response(
            "Either selectedOption or answers is required.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )

    target_q: dict[str, Any] = content
    if questions:
        q_idx = request.questionIndex if request.questionIndex is not None else 0
        if 0 <= q_idx < len(questions) and isinstance(questions[q_idx], dict):
            target_q = questions[q_idx]

    correct_opt = _resolve_correct_option_id(target_q)
    explanation = target_q.get("explanation") or content.get("explanation") or "Correct answer!"
    is_correct = str(request.selectedOption).strip().upper() == str(correct_opt or "").strip().upper()

    result: dict[str, Any] = {
        "isCorrect": is_correct,
        "selectedOption": request.selectedOption,
        "correctOption": correct_opt if is_correct else None,
        "explanation": explanation if is_correct else "",
    }
    if is_correct and len(questions) <= 1:
        completed_tasks, rewards, attempt_count = _persist_verified_quiz_completion(
            user_id=user_id,
            task_id=request.taskId,
            quiz_answer_record={
                "selectedOption": request.selectedOption,
                "isSubmitted": True,
                "quizSubmitted": True,
            },
            node_metrics=request.nodeMetrics,
        )
        result.update(
            {
                "passed": True,
                "completedTasks": completed_tasks,
                "attempts": attempt_count,
                "attemptsFrozen": True,
                "rewards": rewards,
                **rewards,
            }
        )
    return success_response(result)


@router.post("/tasks/{task_id}/quiz-attempts")
def create_quiz_attempt(
    task_id: str,
    request: QuizAttemptRequest,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    try:
        task = _load_task(task_id)
    except DatabaseError as exc:
        return _database_error_response(f"quiz.get: {exc}")

    if not task:
        return error_response(message="Task not found.", status_code=404)
    denied = _check_task_access(task, current_user)
    if denied is not None:
        return denied
    if task.get("task_type") != "quiz":
        return error_response(message="This task is not a quiz.", status_code=400)

    content = task.get("content") or {}
    if not isinstance(content, dict):
        content = {}
    correct_option, question = _find_correct_option(content)
    if correct_option is None:
        return error_response(
            message="Quiz answer key is not configured for this task.",
            status_code=422,
        )

    selected = request.selectedOption.strip()
    correct_id = str(correct_option.get("id", "")).strip()
    is_correct = selected == correct_id

    hints = content.get("hints") if isinstance(content.get("hints"), dict) else {}
    explanation = (
        question.get("explanation")
        or content.get("explanation")
        or (hints.get("correct") if is_correct else hints.get("incorrect"))
        or ""
    )
    socratic_hint = (
        question.get("socraticHint")
        or content.get("socraticHint")
        or (hints.get("incorrect") if not is_correct else hints.get("correct"))
        or ""
    )

    return success_response(
        data={
            "isCorrect": is_correct,
            "selectedOption": selected,
            "correctOption": correct_id if is_correct else None,
            "explanation": explanation if is_correct else "",
            "socraticHint": socratic_hint,
        },
        message="Quiz evaluated.",
    )


@router.get("/progress/{user_id}")
def get_user_progress_legacy(user_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["id"] != user_id and current_user.get("role") not in ("admin", "tutor"):
        return error_response("Access denied. You can only view your own progress.", status_code=status.HTTP_403_FORBIDDEN)

    progress = DatabaseService.get_user_progress(user_id)
    if not progress:
        return success_response(UserProgressDTO(userId=user_id))

    hints = progress.get("hints_remaining")
    if isinstance(hints, int):
        hints = {"default": hints}
    elif not isinstance(hints, dict):
        hints = {}

    return success_response(
        UserProgressDTO(
            userId=str(progress.get("user_id") or user_id),
            completedTasks=progress.get("completed_tasks") or {},
            quizAnswers=progress.get("quiz_answers") or {},
            codeDrafts=progress.get("code_drafts") or {},
            hintsRemaining=hints,
            roadmapFlowState=progress.get("roadmap_flow_state"),
            updatedAt=progress.get("updated_at"),
        )
    )


def _merge_quiz_answers_preserving_passed(
    prev_quiz: dict[str, Any],
    incoming_quiz: dict[str, Any],
    completed_map: dict[str, bool],
) -> dict[str, Any]:
    merged = dict(prev_quiz)
    for k, v in incoming_quiz.items():
        key = str(k)
        prev_entry = merged.get(key)
        if completed_map.get(key) and isinstance(prev_entry, dict) and prev_entry.get("passedAttempts"):
            continue
        merged[key] = v
    return merged


def _merge_code_drafts_preserving_passed(
    prev_drafts: dict[str, Any],
    incoming_drafts: dict[str, Any],
    completed_map: dict[str, bool],
) -> dict[str, Any]:
    merged = dict(prev_drafts)
    for k, v in incoming_drafts.items():
        key = str(k)
        prev_entry = merged.get(key)
        if (
            completed_map.get(key)
            and isinstance(prev_entry, dict)
            and prev_entry.get("passedAttempts")
            and isinstance(v, dict)
        ):
            preserved = dict(v)
            preserved["attempts"] = prev_entry.get("attempts", prev_entry["passedAttempts"])
            preserved["passedAttempts"] = prev_entry["passedAttempts"]
            if prev_entry.get("passedSubmissionId"):
                preserved["passedSubmissionId"] = prev_entry["passedSubmissionId"]
            merged[key] = preserved
        else:
            merged[key] = v
    return merged


@router.put("/progress/{user_id}")
def update_user_progress_legacy(user_id: str, payload: dict[str, Any], current_user: dict = Depends(get_current_user)):
    if current_user["id"] != user_id and current_user.get("role") not in ("admin", "tutor"):
        return error_response("Access denied. You can only modify your own progress.", status_code=status.HTTP_403_FORBIDDEN)

    hints = payload.get("hintsRemaining", {})
    if isinstance(hints, int):
        hints = {"default": hints}
    elif not isinstance(hints, dict):
        hints = {}

    prev_progress: dict[str, Any] | None = None
    try:
        prev_progress = DatabaseService.get_user_progress(user_id)
    except DatabaseError:
        prev_progress = None

    prev_completed = (prev_progress or {}).get("completed_tasks")
    prev_completed_map = (
        {str(k): True for k, v in prev_completed.items() if v}
        if isinstance(prev_completed, dict)
        else {}
    )
    incoming_completed = payload.get("completedTasks")
    merged_completed = (
        _filter_client_completed_tasks(prev_completed_map, incoming_completed, current_user)
        if isinstance(incoming_completed, dict)
        else dict(prev_completed_map)
    )

    prev_quiz = (prev_progress or {}).get("quiz_answers")
    prev_quiz_map = dict(prev_quiz) if isinstance(prev_quiz, dict) else {}
    merged_quiz = (
        _merge_quiz_answers_preserving_passed(prev_quiz_map, payload["quizAnswers"], prev_completed_map)
        if isinstance(payload.get("quizAnswers"), dict)
        else prev_quiz_map
    )

    prev_drafts = (prev_progress or {}).get("code_drafts")
    prev_drafts_map = dict(prev_drafts) if isinstance(prev_drafts, dict) else {}
    merged_drafts = (
        _merge_code_drafts_preserving_passed(prev_drafts_map, payload["codeDrafts"], prev_completed_map)
        if isinstance(payload.get("codeDrafts"), dict)
        else prev_drafts_map
    )

    prev_hints = (prev_progress or {}).get("hints_remaining")
    merged_hints = dict(prev_hints) if isinstance(prev_hints, dict) else {}
    if isinstance(hints, dict):
        merged_hints.update(hints)

    progress_data = {
        "user_id": user_id,
        "completed_tasks": merged_completed,
        "quiz_answers": merged_quiz,
        "code_drafts": merged_drafts,
        "hints_remaining": merged_hints,
        "roadmap_flow_state": (
            payload.get("roadmapFlowState")
            if payload.get("roadmapFlowState") is not None
            else (prev_progress or {}).get("roadmap_flow_state") or "ready"
        ),
    }
    synced = DatabaseService.upsert_user_progress(progress_data)
    rewards: dict[str, Any] = {
        "newlyUnlocked": [],
        "xpEarned": 0,
        "nodeCompleted": False,
        "completedNode": None,
        "nextNodes": [],
    }
    if synced and isinstance(progress_data.get("completed_tasks"), dict) and progress_data["completed_tasks"]:
        prefetch_unlocked_nodes_for_user(user_id, progress_data["completed_tasks"])
        rewards = evaluate_task_completion_rewards(
            user_id,
            event_type="progress_updated",
            prev_completed_tasks=(prev_progress or {}).get("completed_tasks"),
            new_completed_tasks=progress_data.get("completed_tasks"),
            quiz_answers=progress_data.get("quiz_answers"),
            progress_row=prev_progress,
            node_metrics=payload.get("nodeMetrics") if isinstance(payload.get("nodeMetrics"), dict) else None,
        )
    return success_response(
        {"status": "synced" if synced else "skipped", "userId": user_id, **rewards}
    )


@router.get("/users/{user_id}/progress")
def get_user_progress(
    user_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    require_self_or_admin(user_id, current_user)
    try:
        progress = DatabaseService.get_user_progress(user_id)
    except DatabaseError as exc:
        return _database_error_response(f"progress.get: {exc}")

    progress = progress or {}
    return success_response(
        data={
            "userId": user_id,
            "completedTasks": progress.get("completed_tasks") or {},
            "quizAnswers": progress.get("quiz_answers") or {},
            "codeDrafts": progress.get("code_drafts") or {},
            "hintsRemaining": progress.get("hints_remaining") or {},
            "roadmapFlowState": progress.get("roadmap_flow_state") or "ready",
            "accountType": current_user.get("accountType", "registered"),
            "updatedAt": progress.get("updated_at"),
        },
        message="Progress retrieved.",
    )


@router.patch("/users/{user_id}/progress")
def update_user_progress(
    user_id: str,
    payload: UpdateProgressRequest,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    require_self_or_admin(user_id, current_user)

    prev_progress: dict[str, Any] | None = None
    try:
        prev_progress = DatabaseService.get_user_progress(user_id)
    except DatabaseError:
        prev_progress = None

    prev_completed_raw = (prev_progress or {}).get("completed_tasks")
    prev_completed_map = (
        {str(k): True for k, v in prev_completed_raw.items() if v}
        if isinstance(prev_completed_raw, dict)
        else {}
    )
    update_data: dict[str, Any] = {"user_id": user_id}
    if payload.completedTasks is not None:
        update_data["completed_tasks"] = (
            _filter_client_completed_tasks(
                prev_completed_map, payload.completedTasks, current_user
            )
            if isinstance(payload.completedTasks, dict)
            else dict(prev_completed_map)
        )
    if payload.quizAnswers is not None:
        prev_quiz = (prev_progress or {}).get("quiz_answers")
        prev_quiz_map = dict(prev_quiz) if isinstance(prev_quiz, dict) else {}
        update_data["quiz_answers"] = (
            _merge_quiz_answers_preserving_passed(
                prev_quiz_map, payload.quizAnswers, prev_completed_map
            )
            if isinstance(payload.quizAnswers, dict)
            else prev_quiz_map
        )
    if payload.codeDrafts is not None:
        prev_drafts = (prev_progress or {}).get("code_drafts")
        prev_drafts_map = dict(prev_drafts) if isinstance(prev_drafts, dict) else {}
        update_data["code_drafts"] = (
            _merge_code_drafts_preserving_passed(
                prev_drafts_map, payload.codeDrafts, prev_completed_map
            )
            if isinstance(payload.codeDrafts, dict)
            else prev_drafts_map
        )
    if payload.hintsRemaining is not None:
        prev_hints = (prev_progress or {}).get("hints_remaining")
        merged_hints = dict(prev_hints) if isinstance(prev_hints, dict) else {}
        if isinstance(payload.hintsRemaining, dict):
            merged_hints.update(payload.hintsRemaining)
        update_data["hints_remaining"] = merged_hints
    if payload.roadmapFlowState is not None:
        update_data["roadmap_flow_state"] = payload.roadmapFlowState

    try:
        persisted = DatabaseService.upsert_user_progress(update_data)
    except DatabaseError as exc:
        return _database_error_response(f"progress.patch: {exc}")

    if not persisted:
        return error_response(
            message="Could not persist progress.",
            status_code=500,
        )
    rewards: dict[str, Any] = {
        "newlyUnlocked": [],
        "xpEarned": 0,
        "nodeCompleted": False,
        "completedNode": None,
        "nextNodes": [],
    }
    if isinstance(update_data.get("completed_tasks"), dict) and update_data["completed_tasks"]:
        prefetch_unlocked_nodes_for_user(user_id, update_data["completed_tasks"])
        rewards = evaluate_task_completion_rewards(
            user_id,
            event_type="progress_updated",
            prev_completed_tasks=(prev_progress or {}).get("completed_tasks"),
            new_completed_tasks=update_data.get("completed_tasks"),
            quiz_answers=update_data.get("quiz_answers"),
            progress_row=prev_progress,
            node_metrics=payload.nodeMetrics,
        )
    return success_response(
        data={"status": "synced", "userId": user_id, **rewards},
        message="Progress synced.",
    )


async def _handle_regenerate_single_task(
    node_id: str,
    task_type: str,
    current_user: dict[str, Any],
):
    from services.rag.roadmap_pipeline import regenerate_single_node_task

    try:
        node = DatabaseService.get_roadmap_node_by_id(node_id)
    except DatabaseError as exc:
        return _handle_db_error(exc, f"regenerate_node_{task_type}.get_node")

    if not node:
        return error_response(
            "Roadmap node not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    group_id = str(node.get("group_id") or "")
    if group_id and current_user.get("role") not in ("admin", "tutor"):
        try:
            group = DatabaseService.get_group_by_id(group_id)
        except DatabaseError as exc:
            return _handle_db_error(exc, f"regenerate_node_{task_type}.get_group")
        if not group or str(group.get("user_id")) != str(current_user["id"]):
            return error_response(
                "Access denied for this course group.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

    try:
        result = await asyncio.to_thread(
            regenerate_single_node_task,
            node_id,
            task_type,
            current_user["id"],
        )
    except ValueError as exc:
        return error_response(str(exc), status_code=status.HTTP_400_BAD_REQUEST)
    except Exception as exc:
        return error_response(
            f"Failed to generate a new {task_type}: {exc}",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    raw_task = result.get("task") if isinstance(result, dict) else None
    if isinstance(raw_task, dict):
        sanitized_content = _sanitize_task_content(
            task_type,
            raw_task.get("content"),
            title=str(raw_task.get("title") or ""),
        )
        formatted_task: dict[str, Any] = dict(sanitized_content)
        formatted_task["id"] = raw_task.get("id")
        formatted_task["nodeId"] = raw_task.get("node_id") or node_id
        formatted_task["node_id"] = raw_task.get("node_id") or node_id
        formatted_task["title"] = raw_task.get("title") or sanitized_content.get("title") or ""
        formatted_task["description"] = raw_task.get("description") or sanitized_content.get("description")
        formatted_task["type"] = task_type
        formatted_task["taskType"] = task_type
        formatted_task["sequenceOrder"] = raw_task.get("sequence_order")
        formatted_task["content"] = sanitized_content
        formatted_task["updatedAt"] = raw_task.get("updated_at")
        result["task"] = formatted_task

    return success_response(
        data=result,
        message=f"Generated new {task_type} practice set.",
    )


async def regenerate_node_quiz_endpoint(
    node_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    return await _handle_regenerate_single_task(node_id, "quiz", current_user)


async def regenerate_node_coding_endpoint(
    node_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    return await _handle_regenerate_single_task(node_id, "coding", current_user)


legacy_router = APIRouter(prefix="/api", tags=["Lecture"])
legacy_router.add_api_route("/roadmap/generate", generate_roadmap_tier1, methods=["POST"])
legacy_router.add_api_route("/roadmap/modules/{module_id}/generate", generate_module_detail_tier2, methods=["POST"])
legacy_router.add_api_route("/roadmap", get_roadmap, methods=["GET"])
legacy_router.add_api_route("/roadmap/nodes/{node_id}", get_roadmap_node_detail, methods=["GET"])
legacy_router.add_api_route("/nodes/{node_id}/quiz/regenerate", regenerate_node_quiz_endpoint, methods=["POST"])
legacy_router.add_api_route("/nodes/{node_id}/coding/regenerate", regenerate_node_coding_endpoint, methods=["POST"])
legacy_router.add_api_route("/tasks/{task_id}", get_task_detail, methods=["GET"])
legacy_router.add_api_route("/quiz/evaluate", evaluate_quiz, methods=["POST"])
legacy_router.add_api_route("/progress/{user_id}", get_user_progress_legacy, methods=["GET"])
legacy_router.add_api_route("/progress/{user_id}", update_user_progress_legacy, methods=["PUT"])
legacy_router.add_api_route("/users/{user_id}/progress", get_user_progress, methods=["GET"])
legacy_router.add_api_route("/users/{user_id}/progress", update_user_progress, methods=["PATCH"])


__all__ = ["legacy_router", "router"]
