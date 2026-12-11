import asyncio
import json
import logging
import queue
import threading
from typing import Any, Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from modules.authenticate.dependencies import get_current_user
from modules.common.response import error_response, success_response
from services.database import DatabaseError, DatabaseService, DatabaseUnavailableError
from services.gamification.achievements_catalog import (
    extract_node_difficulty,
    xp_for_node,
)
from services.rag.document_gatekeeper import validate_academic_document
from services.rag.ingestion import (
    cache_document_bytes,
    cache_document_text,
    chunk_pages,
    clear_cached_document_bytes,
    clear_ingestion_progress,
    compute_file_hash,
    extract_pdf_pages,
    get_cached_document_bytes,
    get_ingestion_progress,
    process_uploaded_pdf_background,
    set_ingestion_progress,
)
from services.rag.roadmap_pipeline import (
    bump_group_generation_epoch,
    compute_update_available_node_ids,
    evaluate_group_grounding,
    evaluate_roadmap_completion,
    generate_group_skeleton,
    generate_node_tasks,
    get_roadmap_generation_progress,
    is_node_prefetching,
    refresh_ungrounded_nodes_for_group,
    resolve_node_expected_task_types,
    sync_group_roadmap,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/groups", tags=["Course Groups & RAG"])

MAX_GROUPS_PER_USER = 5
MAX_PDF_BYTES = 25 * 1024 * 1024


class CreateGroupRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)


class PinNodesRequest(BaseModel):
    pinned_node_ids: list[str] = Field(default_factory=list)


class UpdateDocumentRequest(BaseModel):
    role: Optional[Literal["syllabus", "lecture"]] = None
    pinned_node_ids: Optional[list[str]] = None


class GenerateNodeTasksRequest(BaseModel):
    force: bool = False


def _format_file_size(num_bytes: int) -> str:
    mb = num_bytes / (1024 * 1024)
    if mb >= 0.1:
        return f"{mb:.1f} MB"
    return f"{max(1, round(num_bytes / 1024))} KB"


def _handle_db_error(exc: DatabaseError, action: str):
    if isinstance(exc, DatabaseUnavailableError):
        return error_response(
            "Database service is currently unavailable.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    logger.exception("Database error during %s", action)
    return error_response(
        "Internal database error.",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def _require_owned_group(group_id: str, user_id: str) -> tuple[dict[str, Any] | None, Any]:
    try:
        group = DatabaseService.get_group_by_id(group_id)
    except DatabaseError as exc:
        return None, _handle_db_error(exc, "get_group_by_id")

    if not group:
        return None, error_response(
            "Course group not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    if str(group.get("user_id")) != str(user_id):
        return None, error_response(
            "Access denied. You do not own this course group.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    return group, None


@router.get("")
def list_groups(current_user: dict = Depends(get_current_user)):
    try:
        groups = DatabaseService.list_groups_by_user(current_user["id"])
        return success_response({"groups": groups})
    except DatabaseError as exc:
        return _handle_db_error(exc, "list_groups")


@router.post("", status_code=status.HTTP_201_CREATED)
def create_group(
    request: CreateGroupRequest,
    current_user: dict = Depends(get_current_user),
):
    name = request.name.strip()
    if not name:
        return error_response(
            "Group name cannot be empty.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    try:
        current_count = DatabaseService.count_groups_by_user(current_user["id"])
        if current_count >= MAX_GROUPS_PER_USER:
            return error_response(
                f"Maximum limit of {MAX_GROUPS_PER_USER} course groups per user reached.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        created = DatabaseService.create_group(current_user["id"], name)
        if not created:
            return error_response(
                "Failed to create course group.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return success_response(
            {"group": {**created, "documents": []}},
            status_code=status.HTTP_201_CREATED,
        )
    except DatabaseError as exc:
        return _handle_db_error(exc, "create_group")


@router.delete("/{group_id}")
def delete_group(
    group_id: str,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        bump_group_generation_epoch(group_id)
        try:
            DatabaseService.clear_user_progress_for_group(current_user["id"], group_id)
        except Exception:
            pass
        deleted = DatabaseService.delete_group(group_id, current_user["id"])
        if not deleted:
            return error_response(
                "Course group not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return success_response({"deleted": True, "id": group_id})
    except DatabaseError as exc:
        return _handle_db_error(exc, "delete_group")


@router.post("/{group_id}/documents", status_code=status.HTTP_201_CREATED)
async def upload_group_document(
    group_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    role: Literal["syllabus", "lecture"] = Form("lecture"),
    pinned_node_ids: Optional[str] = Form(None),
    replace_document_id: Optional[str] = Form(None),
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    filename = (file.filename or "").strip()
    if not filename.lower().endswith(".pdf"):
        return error_response(
            "Only PDF files (.pdf) are supported.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    file_bytes = await file.read()
    if not file_bytes:
        return error_response(
            "Uploaded PDF file is empty.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if len(file_bytes) > MAX_PDF_BYTES:
        return error_response(
            "PDF file exceeds maximum size of 25 MB.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    parsed_pins: list[str] = []
    if pinned_node_ids:
        try:
            raw_pins = json.loads(pinned_node_ids)
            if isinstance(raw_pins, list):
                parsed_pins = [str(x) for x in raw_pins if x]
        except Exception:
            parsed_pins = []

    file_hash = compute_file_hash(file_bytes)
    size_label = _format_file_size(len(file_bytes))

    try:
        pages, page_count = await asyncio.to_thread(extract_pdf_pages, file_bytes)
    except Exception as exc:
        logger.warning("PDF extraction failed during upload for file=%s: %s", filename, exc)
        pages, page_count = [], 0
    full_text = "\n".join(f"(Page {p}) {txt}" for p, txt in pages)
    chunks = chunk_pages(pages, file_hash=file_hash)

    gate_result = await asyncio.to_thread(
        validate_academic_document,
        filename,
        full_text,
        chunks,
    )
    if not gate_result.is_valid:
        raise HTTPException(
            status_code=422,
            detail=gate_result.reason_vi,
        )

    if full_text:
        cache_document_text(file_hash, full_text)

    target_replace_doc: dict[str, Any] | None = None
    if replace_document_id:
        try:
            existing = DatabaseService.get_document_by_id(replace_document_id)
        except DatabaseError as exc:
            return _handle_db_error(exc, "upload_group_document.get_replace_doc")
        if not existing or str(existing.get("group_id")) != str(group_id):
            return error_response(
                "Document to replace not found in this course group.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        target_replace_doc = existing
        old_hash = str(existing.get("file_hash") or "")
        if old_hash:
            try:
                DatabaseService.delete_chunks_by_file_hash(old_hash)
            except Exception:
                logger.warning("Failed to clear old chunks for replace_document_id=%s", replace_document_id)

    try:
        cached_chunks = 0 if target_replace_doc else DatabaseService.has_chunks_for_hash(file_hash)
    except DatabaseError as exc:
        return _handle_db_error(exc, "upload_group_document.has_chunks_for_hash")

    if cached_chunks > 0:
        try:
            created_doc = DatabaseService.create_document(
                {
                    "group_id": group_id,
                    "user_id": current_user["id"],
                    "name": filename,
                    "role": role,
                    "pinned_node_ids": parsed_pins,
                    "file_hash": file_hash,
                    "file_size": size_label,
                    "page_count": page_count,
                    "chunks_count": cached_chunks,
                    "status": "cached",
                }
            )
        except DatabaseError as exc:
            return _handle_db_error(exc, "upload_group_document.create_cached")

        if role == "lecture":
            background_tasks.add_task(refresh_ungrounded_nodes_for_group, group_id)

        return success_response(
            {"document": created_doc},
            status_code=status.HTTP_201_CREATED,
        )

    try:
        if target_replace_doc:
            created_doc = DatabaseService.update_document(
                str(target_replace_doc["id"]),
                {
                    "name": filename,
                    "role": role,
                    "pinned_node_ids": parsed_pins or target_replace_doc.get("pinned_node_ids") or [],
                    "file_hash": file_hash,
                    "file_size": size_label,
                    "page_count": 0,
                    "chunks_count": 0,
                    "status": "indexing",
                },
            )
        else:
            created_doc = DatabaseService.create_document(
                {
                    "group_id": group_id,
                    "user_id": current_user["id"],
                    "name": filename,
                    "role": role,
                    "pinned_node_ids": parsed_pins,
                    "file_hash": file_hash,
                    "file_size": size_label,
                    "page_count": 0,
                    "chunks_count": 0,
                    "status": "indexing",
                }
            )
    except DatabaseError as exc:
        return _handle_db_error(exc, "upload_group_document.create_indexing")

    if not created_doc or not created_doc.get("id"):
        return error_response(
            "Failed to create document record.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    doc_id = str(created_doc["id"])
    cache_document_bytes(doc_id, file_bytes)
    set_ingestion_progress(doc_id, stage="queued", processed_chunks=0, total_chunks=0)
    background_tasks.add_task(
        process_uploaded_pdf_background,
        doc_id,
        file_bytes,
        file_hash,
        role,
        group_id,
        bool(target_replace_doc),
        filename,
        pages,
        page_count,
        chunks,
        True,
    )

    return success_response(
        {"document": created_doc},
        status_code=status.HTTP_200_OK if target_replace_doc else status.HTTP_201_CREATED,
    )


@router.post("/{group_id}/documents/{doc_id}/retry")
async def retry_group_document(
    group_id: str,
    doc_id: str,
    background_tasks: BackgroundTasks,
    file: Optional[UploadFile] = File(None),
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        doc = DatabaseService.get_document_by_id(doc_id)
    except DatabaseError as exc:
        return _handle_db_error(exc, "retry_group_document.get")

    if not doc or str(doc.get("group_id")) != str(group_id):
        return error_response(
            "Document not found in this course group.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    file_bytes: bytes | None = None
    filename = str(doc.get("name") or "document.pdf")
    size_label = str(doc.get("file_size") or "0 KB")

    if file is not None:
        uploaded_name = (file.filename or "").strip()
        if uploaded_name and not uploaded_name.lower().endswith(".pdf"):
            return error_response(
                "Only PDF files (.pdf) are supported.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        file_bytes = await file.read()
        if not file_bytes:
            return error_response(
                "Uploaded PDF file is empty.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if len(file_bytes) > MAX_PDF_BYTES:
            return error_response(
                "PDF file exceeds maximum size of 25 MB.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if uploaded_name:
            filename = uploaded_name
        size_label = _format_file_size(len(file_bytes))
    else:
        file_bytes = get_cached_document_bytes(doc_id)

    if not file_bytes:
        return error_response(
            "Original PDF file is no longer cached in memory. Please re-select the PDF to retry.",
            status_code=status.HTTP_400_BAD_REQUEST,
            details={"code": "REUPLOAD_REQUIRED"},
        )

    old_hash = str(doc.get("file_hash") or "")
    file_hash = compute_file_hash(file_bytes)
    role = "syllabus" if str(doc.get("role") or "").lower() == "syllabus" else "lecture"

    try:
        pages, page_count = await asyncio.to_thread(extract_pdf_pages, file_bytes)
    except Exception as exc:
        logger.warning("PDF extraction failed during retry for file=%s: %s", filename, exc)
        pages, page_count = [], 0
    full_text = "\n".join(f"(Page {p}) {txt}" for p, txt in pages)
    chunks = chunk_pages(pages, file_hash=file_hash)

    gate_result = await asyncio.to_thread(
        validate_academic_document,
        filename,
        full_text,
        chunks,
    )
    if not gate_result.is_valid:
        raise HTTPException(
            status_code=422,
            detail=gate_result.reason_vi,
        )

    for h in dict.fromkeys(x for x in (old_hash, file_hash) if x):
        try:
            DatabaseService.delete_chunks_by_file_hash(h)
        except Exception:
            logger.warning("Failed to clear partial chunks for retry doc_id=%s", doc_id)

    try:
        updated_doc = DatabaseService.update_document(
            doc_id,
            {
                "name": filename,
                "file_hash": file_hash,
                "file_size": size_label,
                "page_count": 0,
                "chunks_count": 0,
                "status": "indexing",
            },
        )
    except DatabaseError as exc:
        return _handle_db_error(exc, "retry_group_document.update")

    if not updated_doc:
        return error_response(
            "Document not found in this course group.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    cache_document_bytes(doc_id, file_bytes)
    set_ingestion_progress(doc_id, stage="queued", processed_chunks=0, total_chunks=0)
    background_tasks.add_task(
        process_uploaded_pdf_background,
        doc_id,
        file_bytes,
        file_hash,
        role,
        group_id,
        True,
        filename,
        pages,
        page_count,
        chunks,
        True,
    )

    return success_response({"document": updated_doc})


@router.get("/{group_id}/documents/{doc_id}/status")
def get_document_status(
    group_id: str,
    doc_id: str,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        doc = DatabaseService.get_document_by_id(doc_id)
    except DatabaseError as exc:
        return _handle_db_error(exc, "get_document_status")

    if not doc or str(doc.get("group_id")) != str(group_id):
        return error_response(
            "Document not found in this course group.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    doc_status = doc.get("status")
    chunks_count = doc.get("chunks_count", 0)
    progress = get_ingestion_progress(doc_id)

    if doc_status in ("indexed", "cached"):
        stage = "done"
        processed_chunks = chunks_count
        total_chunks = chunks_count
        error_message = None
    elif doc_status == "error":
        stage = "error"
        processed_chunks = progress.get("processed_chunks", 0) if progress else 0
        total_chunks = progress.get("total_chunks", 0) if progress else 0
        error_message = progress.get("error_message") if progress else "Indexing failed."
    elif progress:
        stage = progress.get("stage", "queued")
        processed_chunks = progress.get("processed_chunks", 0)
        total_chunks = progress.get("total_chunks", 0)
        error_message = progress.get("error_message")
    else:
        stage = "queued"
        processed_chunks = 0
        total_chunks = 0
        error_message = None

    return success_response(
        {
            "id": doc.get("id"),
            "status": doc_status,
            "chunks_count": chunks_count,
            "page_count": doc.get("page_count", 0),
            "stage": stage,
            "processed_chunks": processed_chunks,
            "total_chunks": total_chunks,
            "error_message": error_message,
        }
    )


@router.patch("/{group_id}/documents/{doc_id}")
def update_group_document(
    group_id: str,
    doc_id: str,
    request: UpdateDocumentRequest,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        doc = DatabaseService.get_document_by_id(doc_id)
    except DatabaseError as exc:
        return _handle_db_error(exc, "update_group_document.get")

    if not doc or str(doc.get("group_id")) != str(group_id):
        return error_response(
            "Document not found in this course group.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    update_payload: dict[str, Any] = {}
    if request.role is not None:
        update_payload["role"] = request.role
    if request.pinned_node_ids is not None:
        update_payload["pinned_node_ids"] = list(
            dict.fromkeys(str(nid) for nid in request.pinned_node_ids if nid)
        )

    try:
        updated = DatabaseService.update_document(doc_id, update_payload)
    except DatabaseError as exc:
        return _handle_db_error(exc, "update_group_document.update")

    if not updated:
        return error_response(
            "Document not found in this course group.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    if request.pinned_node_ids is not None:
        try:
            group_nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
            if group_nodes:
                pinned_set = {str(pid) for pid in request.pinned_node_ids if pid}
                patch_map: dict[str, str] = {}
                for n in group_nodes:
                    nid = str(n.get("id") or "")
                    if not nid:
                        continue
                    has_tasks = isinstance(n.get("tasks"), list) and len(n["tasks"]) > 0
                    if nid in pinned_set:
                        patch_map[nid] = "update_available" if has_tasks else "grounded"
                    elif n.get("grounding_status") == "update_available":
                        patch_map[nid] = "grounded"
                if patch_map:
                    DatabaseService.bulk_update_nodes_grounding(group_id, patch_map)
        except Exception:
            logger.warning("Failed to refresh node grounding after pin update for doc_id=%s", doc_id)

    return success_response({"document": updated})


@router.patch("/{group_id}/documents/{doc_id}/pin")
def pin_document_nodes(
    group_id: str,
    doc_id: str,
    request: PinNodesRequest,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        updated = DatabaseService.update_document_pins(
            doc_id=doc_id,
            group_id=group_id,
            pinned_node_ids=request.pinned_node_ids,
        )
    except DatabaseError as exc:
        return _handle_db_error(exc, "pin_document_nodes")

    if not updated:
        return error_response(
            "Document not found in this course group.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    try:
        group_nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
        if group_nodes:
            pinned_set = {str(pid) for pid in (request.pinned_node_ids or []) if pid}
            patch_map: dict[str, str] = {}
            for n in group_nodes:
                nid = str(n.get("id") or "")
                if not nid:
                    continue
                has_tasks = isinstance(n.get("tasks"), list) and len(n["tasks"]) > 0
                if nid in pinned_set:
                    patch_map[nid] = "update_available" if has_tasks else "grounded"
                elif n.get("grounding_status") == "update_available":
                    patch_map[nid] = "grounded"
            if patch_map:
                DatabaseService.bulk_update_nodes_grounding(group_id, patch_map)
    except Exception:
        logger.warning("Failed to refresh node grounding after pin update for doc_id=%s", doc_id)

    return success_response({"document": updated})


@router.delete("/{group_id}/documents/{doc_id}")
def delete_group_document(
    group_id: str,
    doc_id: str,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        deleted = DatabaseService.delete_document_in_group(doc_id, group_id)
    except DatabaseError as exc:
        return _handle_db_error(exc, "delete_group_document")

    if not deleted:
        return error_response(
            "Document not found in this course group.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    clear_ingestion_progress(doc_id)
    clear_cached_document_bytes(doc_id)
    return success_response({"deleted": True, "id": doc_id})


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


def _format_roadmap_node(
    node: dict[str, Any],
    completed_tasks: dict[str, bool] | None = None,
) -> dict[str, Any]:
    done_map = completed_tasks or {}
    raw_tasks = _sort_tasks_canonically(
        node.get("tasks") if isinstance(node.get("tasks"), list) else []
    )
    prerequisites = node.get("prerequisites") if isinstance(node.get("prerequisites"), list) else []

    raw_status = node.get("status")
    node_status = raw_status if isinstance(raw_status, str) and raw_status else ("current" if not prerequisites else "locked")
    node_locked = node_status == "locked"

    task_statuses = _resolve_task_statuses(raw_tasks, done_map, node_locked=node_locked)
    formatted_tasks = [
        {
            "id": t.get("id"),
            "title": t.get("title") or "Task",
            "description": t.get("description") or "",
            "type": t.get("task_type") or "theory",
            "status": task_status,
            "completed": task_status == "completed",
        }
        for t, task_status in zip(raw_tasks, task_statuses)
    ]

    total_tasks = len(formatted_tasks)
    if node_locked:
        completed_count = 0
        progress_pct = 0
    else:
        completed_count = sum(1 for s in task_statuses if s == "completed")
        progress_pct = round((completed_count / total_tasks) * 100) if total_tasks > 0 else 0
        if total_tasks > 0 and completed_count >= total_tasks:
            node_status = "completed"

    has_coding, expected_task_types = resolve_node_expected_task_types(
        node, existing_tasks=raw_tasks
    )
    node_difficulty = extract_node_difficulty(node)
    node_xp_reward = xp_for_node(
        node_difficulty,
        has_coding=has_coding,
        task_types=expected_task_types or None,
    )
    return {
        "id": node.get("id"),
        "groupId": node.get("group_id"),
        "shortCode": node.get("short_code") or "01",
        "label": node.get("label") or "",
        "description": node.get("description") or "",
        "complexity": node.get("target_complexity") or "O(N)",
        "difficulty": node_difficulty.capitalize(),
        "xpReward": node_xp_reward,
        "xp_reward": node_xp_reward,
        "prerequisites": prerequisites,
        "totalTasks": total_tasks,
        "completedTasks": completed_count,
        "progress": progress_pct,
        "status": node_status,
        "groundingStatus": node.get("grounding_status") or "ungrounded",
        "isPrefetching": is_node_prefetching(str(node.get("id") or "")),
        "hasCoding": has_coding,
        "expectedTaskTypes": expected_task_types,
        "tasks": formatted_tasks,
        "hasGeneratedTasks": any(t["type"] == "theory" for t in formatted_tasks) or len(formatted_tasks) >= 1,
        "socraticProfile": node.get("socratic_profile") or {},
    }


def _format_roadmap_nodes_with_progress(
    nodes: list[dict[str, Any]],
    user_id: str | None,
) -> list[dict[str, Any]]:
    completed_tasks = _load_completed_tasks(user_id)
    evaluated = evaluate_roadmap_completion(nodes, completed_tasks)
    return [_format_roadmap_node(n, completed_tasks=completed_tasks) for n in evaluated]


@router.get("/{group_id}/roadmap/status")
def get_group_roadmap_generation_status(
    group_id: str,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err
    return success_response(get_roadmap_generation_progress(group_id))


@router.get("/{group_id}/roadmap")
def get_group_roadmap(
    group_id: str,
    current_user: dict = Depends(get_current_user),
):
    group, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
        docs = DatabaseService.get_documents_by_group(group_id)
        valid_update_ids = compute_update_available_node_ids(nodes, docs)

        reconciled_nodes: list[dict[str, Any]] = []
        stale_patch: dict[str, str] = {}
        for node in nodes:
            nid = str(node.get("id") or "")
            if node.get("grounding_status") == "update_available" and nid not in valid_update_ids:
                node = {**node, "grounding_status": "grounded"}
                if nid:
                    stale_patch[nid] = "grounded"
            reconciled_nodes.append(node)

        if stale_patch:
            try:
                DatabaseService.bulk_update_nodes_grounding(group_id, stale_patch)
            except Exception:
                logger.warning("Failed to clear stale update_available flags for group_id=%s", group_id)

        return success_response(
            {
                "groupId": group_id,
                "courseTitle": (group or {}).get("name") or "Course Roadmap",
                "nodes": _format_roadmap_nodes_with_progress(reconciled_nodes, str(current_user["id"])),
            }
        )
    except DatabaseError as exc:
        return _handle_db_error(exc, "get_group_roadmap")


@router.post("/{group_id}/roadmap/sync")
def sync_group_roadmap_endpoint(
    group_id: str,
    current_user: dict = Depends(get_current_user),
):
    group, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        result = sync_group_roadmap(group_id=group_id, user_id=str(current_user["id"]))
        formatted_nodes = _format_roadmap_nodes_with_progress(
            result.get("nodes") or [], str(current_user["id"])
        )
        return success_response(
            {
                "groupId": group_id,
                "courseTitle": (group or {}).get("name") or "Course Roadmap",
                "synced": result.get("synced", False),
                "message": result.get("message"),
                "added_nodes_count": result.get("added_nodes_count", 0),
                "updated_nodes_count": result.get("updated_nodes_count", 0),
                "added_nodes": result.get("added_nodes", []),
                "updated_nodes": result.get("updated_nodes", []),
                "nodes": formatted_nodes,
            }
        )
    except DatabaseError as exc:
        return _handle_db_error(exc, "sync_group_roadmap")
    except Exception as exc:
        logger.exception("Roadmap incremental sync failed for group_id=%s", group_id)
        return error_response(
            f"Failed to sync roadmap: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )


@router.post("/{group_id}/roadmap/generate")
def generate_group_roadmap(
    group_id: str,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        result = generate_group_skeleton(group_id, current_user["id"])
        return success_response(
            {
                "groupId": group_id,
                "courseTitle": result.get("courseTitle") or "Course Roadmap",
                "nodes": _format_roadmap_nodes_with_progress(
                    result.get("nodes") or [], str(current_user["id"])
                ),
                "reused": bool(result.get("reused", False)),
                "reuseMode": result.get("reuse_mode") or "generated",
            }
        )
    except HTTPException:
        raise
    except ValueError as exc:
        return error_response(str(exc), status_code=status.HTTP_400_BAD_REQUEST)
    except DatabaseError as exc:
        return _handle_db_error(exc, "generate_group_roadmap")
    except Exception as exc:
        logger.exception("Roadmap generation failed for group=%s", group_id)
        return error_response(
            f"Failed to generate roadmap: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )


@router.post("/{group_id}/roadmap/generate/stream")
def generate_group_roadmap_stream(
    group_id: str,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    event_queue: queue.Queue[dict[str, Any] | None] = queue.Queue()

    def _worker() -> None:
        try:
            result = generate_group_skeleton(
                group_id,
                current_user["id"],
                emit=event_queue.put,
            )
            event_queue.put(
                {
                    "stage": "done",
                    "groupId": group_id,
                    "courseTitle": result.get("courseTitle") or "Course Roadmap",
                    "nodes": _format_roadmap_nodes_with_progress(
                        result.get("nodes") or [], str(current_user["id"])
                    ),
                    "reused": bool(result.get("reused", False)),
                    "reuse_mode": result.get("reuse_mode") or "generated",
                    "ready": bool(result.get("ready", True)),
                    "completedNodes": int(result.get("completedNodes") or len(result.get("nodes") or [])),
                    "totalNodes": int(result.get("totalNodes") or len(result.get("nodes") or [])),
                    "backgroundGenerating": bool(result.get("backgroundGenerating", False)),
                }
            )
        except HTTPException as exc:
            logger.info("SSE roadmap generation rejected for group=%s: %s", group_id, exc.detail)
            event_queue.put(
                {
                    "stage": "error",
                    "message": str(exc.detail),
                    "status_code": exc.status_code,
                }
            )
        except Exception as exc:
            logger.exception("SSE roadmap generation failed for group=%s", group_id)
            event_queue.put({"stage": "error", "message": str(exc)})
        finally:
            event_queue.put(None)

    threading.Thread(target=_worker, daemon=True).start()

    def _event_generator():
        while True:
            item = event_queue.get()
            if item is None:
                break
            yield f"data: {json.dumps(item, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/{group_id}/roadmap/reset")
def reset_group_roadmap(
    group_id: str,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        bump_group_generation_epoch(group_id)
        DatabaseService.delete_roadmap_nodes_by_group(group_id)
        DatabaseService.clear_user_progress_for_group(current_user["id"], group_id)
        return success_response({"reset": True, "groupId": group_id})
    except DatabaseError as exc:
        return _handle_db_error(exc, "reset_group_roadmap")


@router.post("/{group_id}/roadmap/reground")
def reground_group_roadmap(
    group_id: str,
    current_user: dict = Depends(get_current_user),
):
    group, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    try:
        updates = evaluate_group_grounding(group_id, only_ungrounded=False)
        nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
        return success_response(
            {
                "groupId": group_id,
                "courseTitle": (group or {}).get("name") or "Course Roadmap",
                "updatedCount": len(updates),
                "nodes": _format_roadmap_nodes_with_progress(nodes, str(current_user["id"])),
            }
        )
    except DatabaseError as exc:
        return _handle_db_error(exc, "reground_group_roadmap")
    except Exception as exc:
        logger.exception("Regrounding failed for group=%s", group_id)
        return error_response(
            f"Failed to reground roadmap: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )


@router.post("/{group_id}/nodes/{node_id}/generate")
def generate_group_node_tasks(
    group_id: str,
    node_id: str,
    request: Optional[GenerateNodeTasksRequest] = None,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    force = bool(request.force) if request else False
    try:
        result = generate_node_tasks(
            group_id,
            node_id,
            force=force,
            user_id=str(current_user["id"]),
        )
        raw_tasks = _sort_tasks_canonically(result.get("tasks") or [])
        completed_tasks = _load_completed_tasks(str(current_user["id"]))
        task_statuses = _resolve_task_statuses(raw_tasks, completed_tasks)
        tasks = [
            {
                "id": t.get("id"),
                "title": t.get("title") or "Task",
                "description": t.get("description") or "",
                "type": t.get("task_type") or "theory",
                "status": task_status,
                "completed": task_status == "completed",
            }
            for t, task_status in zip(raw_tasks, task_statuses)
        ]
        return success_response(
            {
                "groupId": group_id,
                "nodeId": node_id,
                "source": result.get("source") or "llm",
                "groundingStatus": result.get("groundingStatus") or "ungrounded",
                "tasks": tasks,
            }
        )
    except ValueError as exc:
        return error_response(str(exc), status_code=status.HTTP_404_NOT_FOUND)
    except DatabaseError as exc:
        return _handle_db_error(exc, "generate_group_node_tasks")
    except Exception as exc:
        logger.exception("Node task generation failed for group=%s node=%s", group_id, node_id)
        return error_response(
            f"Failed to generate node tasks: {exc}",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )


@router.post("/{group_id}/nodes/{node_id}/generate/stream")
def generate_group_node_tasks_stream(
    group_id: str,
    node_id: str,
    request: Optional[GenerateNodeTasksRequest] = None,
    current_user: dict = Depends(get_current_user),
):
    _, err = _require_owned_group(group_id, current_user["id"])
    if err:
        return err

    force = bool(request.force) if request else False
    event_queue: queue.Queue[dict[str, Any] | None] = queue.Queue()

    def _worker() -> None:
        try:
            result = generate_node_tasks(
                group_id,
                node_id,
                force=force,
                emit=event_queue.put,
                user_id=str(current_user["id"]),
            )
            raw_tasks = _sort_tasks_canonically(result.get("tasks") or [])
            completed_tasks = _load_completed_tasks(str(current_user["id"]))
            task_statuses = _resolve_task_statuses(raw_tasks, completed_tasks)
            tasks = [
                {
                    "id": t.get("id"),
                    "title": t.get("title") or "Task",
                    "description": t.get("description") or "",
                    "type": t.get("task_type") or "theory",
                    "status": task_status,
                    "completed": task_status == "completed",
                }
                for t, task_status in zip(raw_tasks, task_statuses)
            ]
            event_queue.put(
                {
                    "stage": "done",
                    "groupId": group_id,
                    "nodeId": node_id,
                    "source": result.get("source") or "llm",
                    "cached": bool(result.get("cached", False)),
                    "groundingStatus": result.get("groundingStatus") or "ungrounded",
                    "tasks": tasks,
                }
            )
        except Exception as exc:
            logger.exception("SSE node task generation failed for group=%s node=%s", group_id, node_id)
            event_queue.put({"stage": "error", "message": str(exc)})
        finally:
            event_queue.put(None)

    threading.Thread(target=_worker, daemon=True).start()

    def _event_generator():
        while True:
            item = event_queue.get()
            if item is None:
                break
            yield f"data: {json.dumps(item, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
