from datetime import datetime, timezone
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, status
from modules.authenticate.dependencies import require_role
from modules.common.config import SUPABASE_URL
from modules.common.response import error_response, success_response
from services.database.database import (
    ADMIN_TABLE_COLUMNS,
    DatabaseError,
    DatabaseService,
)

router = APIRouter(prefix="/api", tags=["Admin Console (RBAC)"])

ADMIN_ROLES = ("admin", "tutor")


@router.get("/documents")
def list_knowledge_documents():
    """Public-safe syllabus metadata list for Roadmap page."""
    try:
        rows = DatabaseService.list_table_rows("knowledge_documents")
        return success_response({"documents": rows, "source": "supabase"})
    except DatabaseError as exc:
        return error_response(str(exc), status_code=exc.status_code, details=exc.details)


@router.get("/admin/tables/{table_name}")
def admin_list_table(
    table_name: str,
    current_user: dict = Depends(require_role(*ADMIN_ROLES)),
):
    """
    RBAC-protected table explorer endpoint.
    Strictly excludes `password_hash` when reading `users`.
    """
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
    """
    RBAC-protected upsert endpoint with column allowlist & UUID normalization.
    """
    if table_name not in ADMIN_TABLE_COLUMNS:
        return error_response(f"Unsupported table: {table_name}", status_code=status.HTTP_400_BAD_REQUEST)

    # Only full admin can alter user roles or user records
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
    """RBAC-protected delete endpoint."""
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
    """
    RBAC-protected Supabase health & relational integrity audit.
    Never exposes `password_hash`.
    """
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
    orphan_nodes = [
        n for n in raw_data.get("roadmap_nodes", [])
        if not n.get("document_id") or (
            str(n.get("document_id")) not in doc_ids
            and "dsa" not in str(n.get("document_id"))
            and "oop" not in str(n.get("document_id"))
            and "000" not in str(n.get("document_id"))
        )
    ]

    node_ids = {str(n.get("id")) for n in raw_data.get("roadmap_nodes", [])}
    orphan_tasks = [
        t for t in raw_data.get("tasks", [])
        if not t.get("node_id") or str(t.get("node_id")) not in node_ids
    ]

    tasks_by_node: Dict[str, List[Dict[str, Any]]] = {}
    for t in raw_data.get("tasks", []):
        nid = str(t.get("node_id") or "")
        tasks_by_node.setdefault(nid, []).append(t)

    incomplete_nodes = [
        n for n in raw_data.get("roadmap_nodes", [])
        if len(tasks_by_node.get(str(n.get("id")), [])) != 3
    ]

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
    """Remove any stray user_progress rows belonging to admin UUID accounts."""
    admin_uuids = [
        "00000001-0000-4000-8000-000000000003",
        "00000003-0000-4000-8000-000000000001",
    ]
    for uid in admin_uuids:
        DatabaseService.delete_user_progress_by_user_id(uid)
    return success_response({"cleaned": True})
