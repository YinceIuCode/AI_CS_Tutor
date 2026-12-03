from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, UploadFile, status

from modules.authenticate.dependencies import require_role
from modules.common.config import (
    EMBEDDING_MODEL,
    EMBEDDING_NUM_GPU,
    EXTERNAL_LLM_FALLBACK_TO_OLLAMA,
    FAST_LLM_MODEL,
    STRONG_LLM_MODEL,
    SUPABASE_URL,
    USE_EXTERNAL_LLM,
    detect_provider_label,
)
from modules.common.response import error_response, success_response
from services.ai.llm_client import _get_runtime_settings
from services.database import (
    ADMIN_TABLE_COLUMNS,
    DatabaseError,
    DatabaseService,
)
from services.rag.ingestion import (
    _get_embedding_runtime,
    cache_document_bytes,
    cache_document_text,
    clear_cached_document_bytes,
    clear_ingestion_progress,
    compute_file_hash,
    extract_pdf_pages,
    get_ingestion_progress,
    process_uploaded_pdf_background,
    set_ingestion_progress,
)
from services.rag.roadmap_pipeline import resolve_node_expected_task_types

router = APIRouter(prefix="/api", tags=["Admin Console (RBAC)"])

ADMIN_ROLES = ("admin", "tutor")
MAX_PDF_BYTES = 25 * 1024 * 1024


def _format_file_size(num_bytes: int) -> str:
    mb = num_bytes / (1024 * 1024)
    if mb >= 0.1:
        return f"{mb:.1f} MB"
    return f"{max(1, round(num_bytes / 1024))} KB"


@router.get("/documents")
def list_knowledge_documents(current_user: dict = Depends(require_role(*ADMIN_ROLES))):
    try:
        rows = DatabaseService.list_table_rows("knowledge_documents")
        return success_response({"documents": rows, "source": "supabase"})
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)


@router.get("/admin/ai-status")
def admin_ai_status(current_user: dict = Depends(require_role(*ADMIN_ROLES))):
    docs_count = 0
    chunks_count = 0
    unique_content_hashes = 0
    dedup_saved_chunks = 0

    try:
        docs = DatabaseService.list_table_rows("knowledge_documents")
        docs_count = len(docs)
    except DatabaseError:
        docs_count = 0

    try:
        chunks = DatabaseService.list_table_rows("document_chunks")
        chunks_count = len(chunks)
        hashes = [str(c.get("content_hash")) for c in chunks if c.get("content_hash")]
        unique_content_hashes = len(set(hashes))
        dedup_saved_chunks = max(0, len(hashes) - unique_content_hashes)
    except DatabaseError:
        chunks_count = 0

    llm_cfg = _get_runtime_settings()
    embed_cfg = _get_embedding_runtime()
    embedding_provider = detect_provider_label(embed_cfg["base_url"])
    fast_provider = detect_provider_label(llm_cfg["llm_base_url"])
    strong_provider = (
        detect_provider_label(llm_cfg["external_base_url"], is_strong=True)
        if llm_cfg["use_external"] and llm_cfg["external_base_url"]
        else fast_provider
    )

    return success_response(
        {
            "models": {
                "embedding_model": embed_cfg["model"] or EMBEDDING_MODEL or "bge-m3",
                "embedding_provider": embedding_provider,
                "embedding_dimensions": embed_cfg["dimensions"],
                "embedding_batch_size": embed_cfg["batch_size"],
                "embedding_num_gpu": EMBEDDING_NUM_GPU,
                "fast_llm_model": llm_cfg["fast_model"] or FAST_LLM_MODEL,
                "fast_llm_provider": fast_provider,
                "strong_llm_model": llm_cfg["strong_model"] or STRONG_LLM_MODEL,
                "strong_llm_provider": strong_provider,
                "use_external_llm": llm_cfg["use_external"],
                "external_fallback_to_ollama": llm_cfg["fallback_to_ollama"],
            },
            "stats": {
                "documents_count": docs_count,
                "chunks_count": chunks_count,
                "unique_content_hashes": unique_content_hashes,
                "dedup_saved_chunks": dedup_saved_chunks,
            },
            "checkedAt": datetime.now(timezone.utc).isoformat(),
        }
    )


@router.post("/admin/knowledge/upload", status_code=status.HTTP_201_CREATED)
async def admin_upload_core_knowledge(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    role: Literal["syllabus", "lecture"] = Form("lecture"),
    course_tag: Optional[str] = Form(None),
    current_user: dict = Depends(require_role(*ADMIN_ROLES)),
):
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

    tag = (course_tag or "").strip()
    display_name = (
        f"[{tag}] {filename}"
        if tag and not filename.lower().startswith(f"[{tag.lower()}]")
        else filename
    )

    file_hash = compute_file_hash(file_bytes)
    size_label = _format_file_size(len(file_bytes))

    try:
        cached_chunks = DatabaseService.has_chunks_for_hash(file_hash)
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)

    if cached_chunks > 0:
        page_count = 0
        try:
            pages, page_count = extract_pdf_pages(file_bytes)
            full_text = "\n".join(f"(Page {p}) {txt}" for p, txt in pages)
            if full_text:
                cache_document_text(file_hash, full_text)
        except Exception:
            page_count = 0

        try:
            created_doc = DatabaseService.create_document(
                {
                    "user_id": current_user["id"],
                    "name": display_name,
                    "role": role,
                    "pinned_node_ids": [],
                    "file_hash": file_hash,
                    "file_size": size_label,
                    "page_count": page_count,
                    "chunks_count": cached_chunks,
                    "status": "cached",
                }
            )
        except DatabaseError as exc:
            return error_response(str(exc), status_code=exc.status_code, details=exc.details)

        return success_response(
            {"document": created_doc},
            status_code=status.HTTP_201_CREATED,
        )

    try:
        created_doc = DatabaseService.create_document(
            {
                "user_id": current_user["id"],
                "name": display_name,
                "role": role,
                "pinned_node_ids": [],
                "file_hash": file_hash,
                "file_size": size_label,
                "page_count": 0,
                "chunks_count": 0,
                "status": "indexing",
            }
        )
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)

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
        None,
        False,
        display_name,
    )

    return success_response(
        {"document": created_doc},
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/admin/knowledge/status/{doc_id}")
def admin_knowledge_status(
    doc_id: str,
    current_user: dict = Depends(require_role(*ADMIN_ROLES)),
):
    try:
        doc = DatabaseService.get_document_by_id(doc_id)
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)

    if not doc:
        return error_response("Document not found.", status_code=status.HTTP_404_NOT_FOUND)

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


@router.delete("/admin/knowledge/{doc_id}")
def admin_delete_core_knowledge(
    doc_id: str,
    current_user: dict = Depends(require_role(*ADMIN_ROLES)),
):
    try:
        doc = DatabaseService.get_document_by_id(doc_id)
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)

    if not doc:
        return error_response("Document not found.", status_code=status.HTTP_404_NOT_FOUND)

    file_hash = str(doc.get("file_hash") or "")
    try:
        DatabaseService.delete_document(doc_id)
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)

    clear_ingestion_progress(doc_id)
    clear_cached_document_bytes(doc_id)

    chunks_deleted = False
    if file_hash:
        try:
            remaining = DatabaseService.list_table_rows("knowledge_documents")
            still_referenced = any(
                str(r.get("file_hash") or "") == file_hash and str(r.get("id")) != str(doc_id)
                for r in remaining
            )
            if not still_referenced:
                chunks_deleted = DatabaseService.delete_chunks_by_file_hash(file_hash)
        except Exception:
            chunks_deleted = False

    return success_response({"deleted": True, "id": doc_id, "chunksDeleted": chunks_deleted})


@router.get("/admin/tables/{table_name}")
def admin_list_table(
    table_name: str,
    current_user: dict = Depends(require_role(*ADMIN_ROLES)),
):
    if table_name not in ADMIN_TABLE_COLUMNS:
        return error_response(f"Unsupported table: {table_name}", status_code=status.HTTP_400_BAD_REQUEST)

    try:
        rows = DatabaseService.list_table_rows(table_name)
        return success_response({"data": rows, "source": "supabase"})
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)


@router.post("/admin/tables/{table_name}")
def admin_upsert_record(
    table_name: str,
    payload: Dict[str, Any],
    current_user: dict = Depends(require_role(*ADMIN_ROLES)),
):
    if table_name not in ADMIN_TABLE_COLUMNS:
        return error_response(f"Unsupported table: {table_name}", status_code=status.HTTP_400_BAD_REQUEST)

    if table_name == "users" and current_user.get("role") != "admin":
        return error_response("Only system admins can modify user accounts.", status_code=status.HTTP_403_FORBIDDEN)

    try:
        saved = DatabaseService.upsert_table_row(table_name, payload)
        if not saved:
            return error_response("Record could not be saved on Supabase.", status_code=status.HTTP_502_BAD_GATEWAY)
        return success_response({"record": saved, "syncedSupabase": True})
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)


@router.delete("/admin/tables/{table_name}/{record_id}")
def admin_delete_record(
    table_name: str,
    record_id: str,
    current_user: dict = Depends(require_role(*ADMIN_ROLES)),
):
    if table_name not in ADMIN_TABLE_COLUMNS:
        return error_response(f"Unsupported table: {table_name}", status_code=status.HTTP_400_BAD_REQUEST)

    if table_name == "users" and current_user.get("role") != "admin":
        return error_response("Only system admins can delete user accounts.", status_code=status.HTTP_403_FORBIDDEN)

    try:
        DatabaseService.delete_table_row(table_name, record_id)
        return success_response({"deleted": True, "id": record_id})
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)


@router.get("/admin/inspect")
def admin_inspect_database(current_user: dict = Depends(require_role(*ADMIN_ROLES))):
    raw_data: Dict[str, List[Dict[str, Any]]] = {}
    errors: Dict[str, str] = {}

    for tbl in ADMIN_TABLE_COLUMNS:
        try:
            raw_data[tbl] = DatabaseService.list_table_rows(tbl)
        except DatabaseError as exc:
            errors[tbl] = f"HTTP {exc.status_code}: {exc.details or exc}"
            raw_data[tbl] = []

    is_connected = len(errors) == 0
    counts = {tbl: len(raw_data.get(tbl, [])) for tbl in ADMIN_TABLE_COLUMNS}

    doc_ids = {str(d.get("id")) for d in raw_data.get("knowledge_documents", [])}
    group_ids = {str(g.get("id")) for g in raw_data.get("course_groups", [])}
    orphan_nodes = []
    for n in raw_data.get("roadmap_nodes", []):
        gid = str(n.get("group_id") or "")
        did = str(n.get("document_id") or "")
        if gid and gid in group_ids:
            continue
        if did and (did in doc_ids or "dsa" in did or "oop" in did or "000" in did):
            continue
        orphan_nodes.append(n)

    node_ids = {str(n.get("id")) for n in raw_data.get("roadmap_nodes", [])}
    orphan_tasks = [
        t for t in raw_data.get("tasks", [])
        if not t.get("node_id") or str(t.get("node_id")) not in node_ids
    ]

    tasks_by_node: Dict[str, List[Dict[str, Any]]] = {}
    for t in raw_data.get("tasks", []):
        nid = str(t.get("node_id") or "")
        tasks_by_node.setdefault(nid, []).append(t)

    incomplete_nodes = []
    for n in raw_data.get("roadmap_nodes", []):
        node_tasks = tasks_by_node.get(str(n.get("id")), [])
        existing_types = {str(t.get("task_type") or "").lower() for t in node_tasks}
        _, expected_types = resolve_node_expected_task_types(n, existing_tasks=node_tasks)
        if not set(expected_types).issubset(existing_types):
            incomplete_nodes.append(n)

    return success_response(
        {
            "connected": is_connected,
            "endpoint": SUPABASE_URL.rstrip("/") if SUPABASE_URL else "",
            "error": None if is_connected else "; ".join(f"{k}: {v}" for k, v in errors.items()),
            "tables": raw_data,
            "counts": counts,
            "audit": {
                "orphanNodes": orphan_nodes,
                "orphanTasks": orphan_tasks,
                "incompleteNodes": incomplete_nodes,
            },
            "exportedAt": datetime.now(timezone.utc).isoformat(),
        }
    )


@router.delete("/admin/progress/cleanup-admin")
def admin_cleanup_stray_progress(current_user: dict = Depends(require_role(*ADMIN_ROLES))):
    admin_uuids = [
        "00000001-0000-4000-8000-000000000003",
        "00000003-0000-4000-8000-000000000001",
    ]
    for uid in admin_uuids:
        DatabaseService.delete_user_progress_by_user_id(uid)
    return success_response({"cleaned": True})
