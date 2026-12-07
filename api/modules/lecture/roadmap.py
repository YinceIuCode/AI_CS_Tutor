from __future__ import annotations

import copy
import logging
from typing import Annotated, Any

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel

from modules.authenticate.deps import (
    get_current_user,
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
from services.rag.roadmap_pipeline import (
    prefetch_unlocked_nodes_for_user,
    resolve_node_expected_task_types,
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


def _sanitize_coding_content(content: dict[str, Any]) -> None:
    for key in _CODING_SOLUTION_KEYS:
        content.pop(key, None)

    problem = content.get("problem")
    if isinstance(problem, dict):
        for key in _CODING_SOLUTION_KEYS:
            problem.pop(key, None)

    for key in ("testCases", "test_cases"):
        test_cases = content.get(key)
        if isinstance(test_cases, list):
            content[key] = [
                test_case
                for test_case in test_cases
                if isinstance(test_case, dict)
                and bool(test_case.get("isPublic", test_case.get("is_public", True)))
            ]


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


def _sanitize_task_content(task_type: str, raw_content: Any) -> dict[str, Any]:
    content = copy.deepcopy(raw_content) if isinstance(raw_content, dict) else {}
    if task_type == "theory":
        _sanitize_theory_content(content)
    elif task_type == "quiz":
        _sanitize_quiz_content(content)
    elif task_type == "coding":
        _sanitize_coding_content(content)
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
def get_roadmap(document_id: str | None = None):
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
        if group and str(group.get("user_id")) != str(current_user["id"]):
            return error_response(
                "Access denied. You do not own this course group.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

    raw_tasks = DatabaseService.get_tasks_by_node_id(node_id)
    formatted_tasks = []
    for idx, t in enumerate(raw_tasks):
        t_type = str(t.get("task_type") or "theory")
        sanitized = _sanitize_task_content(t_type, t.get("content"))
        formatted_tasks.append(
            {
                **sanitized,
                "id": t["id"],
                "nodeId": t.get("node_id") or node_id,
                "title": t.get("title") or sanitized.get("title") or f"Task {idx + 1}",
                "description": t.get("description") or sanitized.get("description") or "",
                "type": t_type,
                "status": "current" if idx == 0 else "locked",
            }
        )

    complexity = node.get("target_complexity") or node.get("complexity") or ""
    has_coding, expected_task_types = resolve_node_expected_task_types(
        node, existing_tasks=raw_tasks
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
            "prerequisites": node.get("prerequisites") if isinstance(node.get("prerequisites"), list) else [],
            "groundingStatus": node.get("grounding_status") or "ungrounded",
            "hasCoding": has_coding,
            "expectedTaskTypes": expected_task_types,
            "totalTasks": len(formatted_tasks),
            "completedTasks": 0,
            "progress": 0,
            "status": "current",
            "tasks": formatted_tasks,
            "socraticProfile": node.get("socratic_profile") or {},
        }
    )


@router.get("/tasks/{task_id}")
def get_task_detail(task_id: str):
    try:
        task = _load_task(task_id)
    except DatabaseError as exc:
        return _database_error_response(f"tasks.get: {exc}")

    if not task:
        return error_response(message="Task not found.", status_code=404)

    task_type = str(task.get("task_type") or "theory")
    content = _sanitize_task_content(task_type, task.get("content"))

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


@router.post("/quiz/evaluate")
def evaluate_quiz(request: QuizEvaluateRequest):
    task = DatabaseService.get_task_by_id(request.taskId)
    if not task:
        return error_response("Task không tồn tại.", status_code=status.HTTP_404_NOT_FOUND)

    content = task.get("content") if isinstance(task.get("content"), dict) else {}
    questions = content.get("questions") if isinstance(content.get("questions"), list) else []
    target_q: dict[str, Any] = content
    if questions:
        q_idx = request.questionIndex if request.questionIndex is not None else 0
        if 0 <= q_idx < len(questions) and isinstance(questions[q_idx], dict):
            target_q = questions[q_idx]

    options = target_q.get("options") if isinstance(target_q.get("options"), list) else []
    correct_opt = target_q.get("correctOption")
    explanation = target_q.get("explanation") or content.get("explanation") or "Đáp án chính xác!"

    if not correct_opt:
        for opt in options:
            if isinstance(opt, dict) and opt.get("isCorrect") is True:
                correct_opt = opt.get("id")
                break

    is_correct = str(request.selectedOption).strip().upper() == str(correct_opt or "").strip().upper()

    result = {
        "isCorrect": is_correct,
        "selectedOption": request.selectedOption,
        "correctOption": correct_opt,
        "explanation": explanation,
    }
    return success_response(result)


@router.post("/tasks/{task_id}/quiz-attempts")
def create_quiz_attempt(task_id: str, request: QuizAttemptRequest):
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


@router.put("/progress/{user_id}")
def update_user_progress_legacy(user_id: str, payload: dict[str, Any], current_user: dict = Depends(get_current_user)):
    if current_user["id"] != user_id and current_user.get("role") not in ("admin", "tutor"):
        return error_response("Access denied. You can only modify your own progress.", status_code=status.HTTP_403_FORBIDDEN)

    hints = payload.get("hintsRemaining", {})
    if isinstance(hints, int):
        hints = {"default": hints}
    elif not isinstance(hints, dict):
        hints = {}

    progress_data = {
        "user_id": user_id,
        "completed_tasks": payload.get("completedTasks") if payload.get("completedTasks") is not None else {},
        "quiz_answers": payload.get("quizAnswers") if payload.get("quizAnswers") is not None else {},
        "code_drafts": payload.get("codeDrafts") if payload.get("codeDrafts") is not None else {},
        "hints_remaining": hints if hints is not None else {},
        "roadmap_flow_state": payload.get("roadmapFlowState") if payload.get("roadmapFlowState") is not None else {},
    }
    synced = DatabaseService.upsert_user_progress(progress_data)
    if synced and isinstance(progress_data.get("completed_tasks"), dict) and progress_data["completed_tasks"]:
        prefetch_unlocked_nodes_for_user(user_id, progress_data["completed_tasks"])
    return success_response({"status": "synced" if synced else "skipped", "userId": user_id})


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
    if isinstance(update_data.get("completed_tasks"), dict) and update_data["completed_tasks"]:
        prefetch_unlocked_nodes_for_user(user_id, update_data["completed_tasks"])
    return success_response(
        data={"status": "synced", "userId": user_id},
        message="Progress synced.",
    )


legacy_router = APIRouter(prefix="/api", tags=["Lecture"])
legacy_router.add_api_route("/roadmap/generate", generate_roadmap_tier1, methods=["POST"])
legacy_router.add_api_route("/roadmap/modules/{module_id}/generate", generate_module_detail_tier2, methods=["POST"])
legacy_router.add_api_route("/roadmap", get_roadmap, methods=["GET"])
legacy_router.add_api_route("/roadmap/nodes/{node_id}", get_roadmap_node_detail, methods=["GET"])
legacy_router.add_api_route("/tasks/{task_id}", get_task_detail, methods=["GET"])
legacy_router.add_api_route("/quiz/evaluate", evaluate_quiz, methods=["POST"])
legacy_router.add_api_route("/progress/{user_id}", get_user_progress_legacy, methods=["GET"])
legacy_router.add_api_route("/progress/{user_id}", update_user_progress_legacy, methods=["PUT"])


__all__ = ["legacy_router", "router"]
