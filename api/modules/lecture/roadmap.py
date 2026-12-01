"""Roadmap, task, quiz and progress endpoints."""

from __future__ import annotations

import copy
import logging
from typing import Annotated, Any

from fastapi import APIRouter, Depends

from modules.authenticate.dependencies import (
    get_current_user,
    require_self_or_admin,
)
from modules.common.request import QuizAttemptRequest, UpdateProgressRequest
from modules.common.response import error_response, success_response
from services.database import DatabaseError, DatabaseService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/lecture", tags=["Lecture"])

_DEFAULT_DOCUMENT_ID = "00000005-0000-4000-8000-000000000001"
_COURSE_TITLES = (
    (("oop", "cs102"), "CS102 - Object-Oriented Programming (HCMUS)"),
    (("dsa", "cs101"), "CS101 - Data Structures & Algorithms (HCMUS)"),
)


# ====================================================================
# Helpers
# ====================================================================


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


def _serialize_task(task: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": task.get("id"),
        "title": task.get("title"),
        "description": task.get("description"),
        "type": task.get("task_type"),
        "status": "locked",
        "sequenceOrder": task.get("sequence_order"),
    }


def _serialize_node(
    node: dict[str, Any],
    tasks: list[dict[str, Any]],
) -> dict[str, Any]:
    node_tasks = [_serialize_task(task) for task in tasks]
    if node_tasks:
        node_tasks[0]["status"] = "current"
    prerequisites = node.get("prerequisites")
    if not isinstance(prerequisites, list):
        prerequisites = []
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
        "status": "current" if not prerequisites else "locked",
        "totalTasks": len(node_tasks),
        "completedTasks": 0,
        "progress": 0,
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

    _sanitize_options(content)
    questions = content.get("questions")
    if isinstance(questions, list):
        for question in questions:
            if isinstance(question, dict):
                _sanitize_options(question)


def _sanitize_coding_content(content: dict[str, Any]) -> None:
    test_cases = content.get("testCases")
    if isinstance(test_cases, list):
        content["testCases"] = [
            test_case
            for test_case in test_cases
            if isinstance(test_case, dict)
            and bool(test_case.get("isPublic", test_case.get("is_public", True)))
        ]


def _find_correct_option(
    content: dict[str, Any],
) -> tuple[dict[str, Any] | None, dict[str, Any]]:
    """Return ``(correct_option, question)`` for the first quiz question."""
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


# ====================================================================
# Roadmap
# ====================================================================


@router.get("/roadmaps")
def get_roadmap(document_id: str | None = None):
    """Return the skill tree for a document, including its tasks."""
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

    serialized_nodes = [
        _serialize_node(node, tasks_by_node.get(str(node.get("id")), []))
        for node in nodes
    ]
    total_tasks = sum(node["totalTasks"] for node in serialized_nodes)
    unlocked = sum(1 for node in serialized_nodes if node["status"] != "locked")
    meta = _document_meta(document)
    title = _course_title(meta["name"])

    return success_response(
        data={
            "courseTitle": title,
            "title": title,
            "completionPercent": 0,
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


@router.get("/tasks/{task_id}")
def get_task_detail(task_id: str):
    """Return a sanitized task detail for the workspace."""
    try:
        task = _load_task(task_id)
    except DatabaseError as exc:
        return _database_error_response(f"tasks.get: {exc}")

    if not task:
        return error_response(message="Task not found.", status_code=404)

    content = copy.deepcopy(task.get("content") or {})
    if not isinstance(content, dict):
        content = {}

    task_type = task.get("task_type")
    if task_type == "quiz":
        _sanitize_quiz_content(content)
    elif task_type == "coding":
        _sanitize_coding_content(content)

    payload: dict[str, Any] = dict(content)
    payload.setdefault("id", task.get("id"))
    payload.setdefault("nodeId", task.get("node_id"))
    payload.setdefault("node_id", task.get("node_id"))
    payload.setdefault("title", task.get("title"))
    payload.setdefault("description", task.get("description"))
    payload.setdefault("type", task_type)
    payload.setdefault("taskType", task_type)
    payload.setdefault("sequenceOrder", task.get("sequence_order"))
    return success_response(data=payload, message="Task retrieved.")


# ====================================================================
# Quiz
# ====================================================================


@router.post("/tasks/{task_id}/quiz-attempts")
def create_quiz_attempt(task_id: str, request: QuizAttemptRequest):
    """Grade a quiz answer on the server without exposing the answer key."""
    try:
        task = _load_task(task_id)
    except DatabaseError as exc:
        return _database_error_response(f"quiz.get: {exc}")

    if not task:
        return error_response(message="Task not found.", status_code=404)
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
            "correctOption": correct_id,
            "explanation": explanation,
            "socraticHint": socratic_hint,
        },
        message="Quiz evaluated.",
    )


# ====================================================================
# Progress
# ====================================================================


@router.get("/users/{user_id}/progress")
def get_user_progress(
    user_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
):
    """Return a user's progress.  Callers may only read their own row."""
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
    """Persist a user's progress.  Callers may only write their own row."""
    require_self_or_admin(user_id, current_user)

    update_data: dict[str, Any] = {"user_id": user_id}
    if payload.completedTasks is not None:
        update_data["completed_tasks"] = payload.completedTasks
    if payload.quizAnswers is not None:
        update_data["quiz_answers"] = payload.quizAnswers
    if payload.codeDrafts is not None:
        update_data["code_drafts"] = payload.codeDrafts
    if payload.hintsRemaining is not None:
        update_data["hints_remaining"] = payload.hintsRemaining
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
    return success_response(
        data={"status": "synced", "userId": user_id},
        message="Progress synced.",
    )


__all__ = ["router"]
