import copy
from typing import Dict, Any, List, Optional
from fastapi import APIRouter, Depends, status
from pydantic import BaseModel
from modules.authenticate.dependencies import get_current_user
from modules.common.request import QuizEvaluateRequest
from modules.common.response import TaskDetailDTO, UserProgressDTO, success_response, error_response
from modules.lecture.roadmap_generator import (
    generate_module_tasks,
    generate_roadmap_skeleton,
)
from services.database import DatabaseService
from services.rag.roadmap_pipeline import (
    prefetch_unlocked_nodes_for_user,
    resolve_node_expected_task_types,
)

router = APIRouter(prefix="/api", tags=["Roadmap & Lectures"])


class RoadmapGenerateRequest(BaseModel):
    topic: str = "Cấu trúc dữ liệu & Giải thuật bằng C++"
    language: str = "C++"
    moduleCount: int = 3
    targetModules: Optional[List[str]] = None


class ModuleDetailGenerateRequest(BaseModel):
    courseTitle: str = "Cấu trúc dữ liệu & Giải thuật bằng C++"
    language: str = "C++"
    module: Dict[str, Any]
    forceRegenerate: bool = False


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

@router.get("/roadmap")
def get_roadmap(document_id: Optional[str] = None):
    raw_nodes = DatabaseService.get_roadmap_nodes()
    tasks = DatabaseService.get_tasks_for_roadmap()

    # Filter nodes strictly according to document_id
    if document_id:
        doc_str = str(document_id).lower()
        if "oop" in doc_str or "0002" in doc_str:
            nodes = [n for n in raw_nodes if n.get("document_id") == "00000005-0000-4000-8000-000000000002" or str(n.get("id", "")).startswith("oop-")]
        else:
            nodes = [n for n in raw_nodes if not str(n.get("id", "")).startswith("oop-")]
    else:
        # Default to CS101 DSA
        nodes = [n for n in raw_nodes if not str(n.get("id", "")).startswith("oop-")]

    # Map tasks to nodes
    tasks_by_node = {}
    for t in tasks:
        node_id = t.get("node_id")
        if node_id not in tasks_by_node:
            tasks_by_node[node_id] = []
        tasks_by_node[node_id].append({
            "id": t["id"],
            "title": t["title"],
            "description": t.get("description", ""),
            "type": t.get("task_type", "theory"),
            "status": "locked"
        })

    formatted_nodes = []
    for n in nodes:
        node_tasks = tasks_by_node.get(n["id"], [])
        formatted_nodes.append({
            "id": n["id"],
            "shortCode": n.get("short_code", ""),
            "label": n.get("label", ""),
            "description": n.get("description", ""),
            "complexity": n.get("target_complexity") or n.get("complexity", "O(N)"),
            "prerequisites": n.get("prerequisites", []),
            "totalTasks": len(node_tasks),
            "completedTasks": 0,
            "progress": 0,
            "status": "locked",
            "tasks": node_tasks,
            "socraticProfile": n.get("socratic_profile", {})
        })

    payload = {
        "courseTitle": "Data Structures & Algorithms",
        "nodes": formatted_nodes,
        "documentMeta": {
            "name": "CS101_DSA_Syllabus_HCMUS.pdf",
            "size": "2.4 MB",
            "status": "indexed"
        }
    }
    return success_response(payload)

def _sanitize_task_content(task_type: str, raw_content: Any) -> dict[str, Any]:
    content = copy.deepcopy(raw_content) if isinstance(raw_content, dict) else {}
    if task_type == "quiz":
        if "options" in content and isinstance(content["options"], list):
            for opt in content["options"]:
                if isinstance(opt, dict):
                    opt.pop("isCorrect", None)
        if "questions" in content and isinstance(content["questions"], list):
            for q in content["questions"]:
                if isinstance(q, dict):
                    q.pop("correctOption", None)
                    q.pop("explanation", None)
                    if isinstance(q.get("options"), list):
                        for opt in q["options"]:
                            if isinstance(opt, dict):
                                opt.pop("isCorrect", None)
        content.pop("explanation", None)
    elif task_type == "coding":
        if "testCases" in content and isinstance(content["testCases"], list):
            content["testCases"] = [
                tc for tc in content["testCases"]
                if tc.get("isPublic", True)
            ]
    return content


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
    task = DatabaseService.get_task_by_id(task_id)
    if not task:
        return error_response(f"Task '{task_id}' không tồn tại.", status_code=status.HTTP_404_NOT_FOUND)

    t_type = str(task.get("task_type") or "theory")
    content = _sanitize_task_content(t_type, task.get("content"))

    merged_payload = {
        **content,
        "id": task["id"],
        "nodeId": task.get("node_id"),
        "title": task.get("title") or content.get("title") or "",
        "type": t_type,
        "description": task.get("description") or content.get("description"),
    }
    dto = TaskDetailDTO(**merged_payload)
    return success_response(dto)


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
        "correctOption": correct_opt if is_correct else None,
        "explanation": explanation if is_correct else "Chưa chính xác. Hãy xem lại lý thuyết và trích dẫn từ slide bài giảng.",
    }
    return success_response(result)

@router.get("/progress/{user_id}")
def get_user_progress(user_id: str, current_user: dict = Depends(get_current_user)):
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
def update_user_progress(user_id: str, payload: Dict[str, Any], current_user: dict = Depends(get_current_user)):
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
