import json
import logging
import urllib.error
import urllib.parse
import urllib.request
import uuid
from typing import Any, Dict, List, Optional, Set, Tuple

from modules.common.config import SUPABASE_BACKEND_KEY, SUPABASE_URL

logger = logging.getLogger("offbyone.database")

# Explicit column projections for every table (zero SELECT *)
PUBLIC_USER_COLUMNS = "id,email,full_name,role,account_type,created_at,updated_at"
AUTH_USER_COLUMNS = "id,email,full_name,password_hash,role,account_type,created_at,updated_at"
KNOWLEDGE_DOCUMENT_COLUMNS = "id,name,file_url,file_size,status,chunks_count,indexed_at,created_at"
ROADMAP_NODE_COLUMNS = (
    "id,short_code,label,description,target_complexity,"
    "sequence_order,prerequisites,socratic_profile,created_at,document_id"
)
TASK_ROADMAP_COLUMNS = "id,node_id,task_type,title,description,sequence_order"
TASK_DETAIL_COLUMNS = "id,node_id,task_type,title,description,sequence_order,content,created_at"
USER_PROGRESS_COLUMNS = (
    "id,user_id,roadmap_flow_state,completed_tasks,"
    "quiz_answers,code_drafts,hints_remaining,updated_at"
)
CODE_SUBMISSION_COLUMNS = (
    "id,user_id,task_id,action_type,status,code,language,"
    "passed_test_cases,total_test_cases,runtime_ms,memory_mb,"
    "stdout,error_details,test_case_results,submitted_at"
)

# Admin table whitelist -> safe selectable columns (password_hash is strictly excluded)
ADMIN_TABLE_COLUMNS: Dict[str, str] = {
    "users": PUBLIC_USER_COLUMNS,
    "knowledge_documents": KNOWLEDGE_DOCUMENT_COLUMNS,
    "roadmap_nodes": ROADMAP_NODE_COLUMNS,
    "tasks": TASK_DETAIL_COLUMNS,
    "user_progress": USER_PROGRESS_COLUMNS,
    "code_submissions": CODE_SUBMISSION_COLUMNS,
}

# Writable column allowlists per table to prevent PostgREST 400 Bad Request on unknown fields
TABLE_WRITABLE_COLUMNS: Dict[str, Set[str]] = {
    "users": {"id", "email", "full_name", "role", "account_type", "updated_at"},
    "knowledge_documents": {"id", "name", "file_url", "file_size", "status", "chunks_count", "indexed_at"},
    "roadmap_nodes": {
        "id", "short_code", "label", "description", "target_complexity",
        "sequence_order", "prerequisites", "socratic_profile", "document_id",
    },
    "tasks": {"id", "node_id", "task_type", "title", "description", "sequence_order", "content"},
    "user_progress": {
        "id", "user_id", "roadmap_flow_state", "completed_tasks",
        "quiz_answers", "code_drafts", "hints_remaining", "updated_at",
    },
    "code_submissions": {
        "id", "user_id", "task_id", "action_type", "status", "code", "language",
        "passed_test_cases", "total_test_cases", "runtime_ms", "memory_mb",
        "stdout", "error_details", "test_case_results",
    },
}

# Tables whose primary key `id` is a PostgreSQL UUID
UUID_PK_TABLES: Set[str] = {"users", "knowledge_documents", "user_progress", "code_submissions"}

DEFAULT_TIMEOUT_SECONDS = 10


class DatabaseError(Exception):
    """Structured exception raised when Supabase PostgREST returns an HTTP or network error."""

    def __init__(self, message: str, status_code: int = 500, details: Optional[str] = None):
        super().__init__(message)
        self.status_code = status_code
        self.details = details


def is_valid_uuid(value: Any) -> bool:
    if not value or not isinstance(value, str):
        return False
    try:
        uuid.UUID(value)
        return True
    except (ValueError, AttributeError):
        return False


def _encode_eq(value: str) -> str:
    """Safely URL-encode a PostgREST `eq.<value>` filter value to prevent filter injection."""
    return f"eq.{urllib.parse.quote(str(value), safe='')}"


def _build_query(params: List[Tuple[str, str]]) -> str:
    """Build a PostgREST query string while preserving PostgREST operator syntax."""
    return "&".join(f"{k}={v}" for k, v in params)


class DatabaseService:
    """
    Unified, single-transport Supabase PostgREST database service.
    - Enforces explicit column lists (zero SELECT *).
    - URL-encodes all filter values (prevents PostgREST filter injection).
    - Uses explicit HTTP timeout and raises/logs errors cleanly without faking success.
    """

    @staticmethod
    def _ensure_configured() -> None:
        if not SUPABASE_URL or not SUPABASE_BACKEND_KEY:
            raise DatabaseError(
                "Supabase is not configured. Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_KEY) in api/.env.",
                status_code=503,
            )

    @classmethod
    def _rest_request(
        cls,
        table: str,
        method: str = "GET",
        query_params: Optional[List[Tuple[str, str]]] = None,
        body: Optional[Any] = None,
        headers_extra: Optional[Dict[str, str]] = None,
        timeout: int = DEFAULT_TIMEOUT_SECONDS,
        raise_on_error: bool = False,
    ) -> Any:
        cls._ensure_configured()

        base = f"{SUPABASE_URL.rstrip('/')}/rest/v1/{urllib.parse.quote(table.strip('/'), safe='')}"
        url = f"{base}?{_build_query(query_params)}" if query_params else base

        headers = {
            "apikey": SUPABASE_BACKEND_KEY,
            "Authorization": f"Bearer {SUPABASE_BACKEND_KEY}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }
        if headers_extra:
            headers.update(headers_extra)

        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)

        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                res_body = resp.read().decode("utf-8")
                return json.loads(res_body) if res_body else None
        except urllib.error.HTTPError as he:
            err_msg = he.read().decode("utf-8", errors="replace")
            logger.error("[Database HTTP %s] %s %s -> %s", he.code, method, table, err_msg)
            if raise_on_error:
                raise DatabaseError(
                    f"Supabase request failed with HTTP {he.code}",
                    status_code=he.code,
                    details=err_msg,
                ) from he
            return None
        except Exception as ex:
            logger.error("[Database Exception] %s %s -> %s", method, table, ex)
            if raise_on_error:
                raise DatabaseError(f"Database connection error: {ex}", status_code=503) from ex
            return None

    # ====================================================================
    # 1. USER AUTHENTICATION QUERIES
    # ====================================================================

    @classmethod
    def get_user_by_email(cls, email: str) -> Optional[Dict[str, Any]]:
        """Fetch user including `password_hash` strictly for login verification."""
        norm_email = email.strip().lower()
        results = cls._rest_request(
            "users",
            query_params=[
                ("select", AUTH_USER_COLUMNS),
                ("email", _encode_eq(norm_email)),
                ("limit", "1"),
            ],
        )
        return results[0] if isinstance(results, list) and len(results) > 0 else None

    @classmethod
    def get_user_by_id(cls, user_id: str) -> Optional[Dict[str, Any]]:
        """Fetch public user profile (strictly excludes `password_hash`)."""
        if not is_valid_uuid(user_id):
            return None
        results = cls._rest_request(
            "users",
            query_params=[
                ("select", PUBLIC_USER_COLUMNS),
                ("id", _encode_eq(user_id)),
                ("limit", "1"),
            ],
        )
        return results[0] if isinstance(results, list) and len(results) > 0 else None

    @classmethod
    def create_user(cls, user_data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Insert a new user and return the public-safe record (None if insert failed)."""
        results = cls._rest_request(
            "users",
            method="POST",
            query_params=[("select", PUBLIC_USER_COLUMNS)],
            body=user_data,
        )
        if not isinstance(results, list) or len(results) == 0:
            return None
        record = results[0]
        return {k: v for k, v in record.items() if k != "password_hash"}

    @classmethod
    def update_user_password(cls, user_id: str, new_password_hash: str) -> bool:
        if not is_valid_uuid(user_id):
            return False
        results = cls._rest_request(
            "users",
            method="PATCH",
            query_params=[("id", _encode_eq(user_id)), ("select", "id")],
            body={"password_hash": new_password_hash},
        )
        return isinstance(results, list) and len(results) > 0

    # ====================================================================
    # 2. ROADMAP & TASKS QUERIES
    # ====================================================================

    @classmethod
    def get_roadmap_nodes(cls) -> List[Dict[str, Any]]:
        results = cls._rest_request(
            "roadmap_nodes",
            query_params=[
                ("select", ROADMAP_NODE_COLUMNS),
                ("order", "sequence_order.asc"),
            ],
        )
        return results if isinstance(results, list) else []

    @classmethod
    def get_tasks_for_roadmap(cls) -> List[Dict[str, Any]]:
        results = cls._rest_request(
            "tasks",
            query_params=[
                ("select", TASK_ROADMAP_COLUMNS),
                ("order", "sequence_order.asc"),
            ],
        )
        return results if isinstance(results, list) else []

    @classmethod
    def get_task_by_id(cls, task_id: str) -> Optional[Dict[str, Any]]:
        results = cls._rest_request(
            "tasks",
            query_params=[
                ("select", TASK_DETAIL_COLUMNS),
                ("id", _encode_eq(task_id)),
                ("limit", "1"),
            ],
        )
        return results[0] if isinstance(results, list) and len(results) > 0 else None

    @classmethod
    def get_tasks_by_node_id(cls, node_id: str) -> List[Dict[str, Any]]:
        results = cls._rest_request(
            "tasks",
            query_params=[
                ("select", TASK_DETAIL_COLUMNS),
                ("node_id", _encode_eq(node_id)),
                ("order", "sequence_order.asc"),
            ],
        )
        return results if isinstance(results, list) else []

    # ====================================================================
    # 3. USER PROGRESS & SUBMISSIONS
    # ====================================================================

    @classmethod
    def get_user_progress(cls, user_id: str) -> Optional[Dict[str, Any]]:
        if not is_valid_uuid(user_id):
            return None
        results = cls._rest_request(
            "user_progress",
            query_params=[
                ("select", USER_PROGRESS_COLUMNS),
                ("user_id", _encode_eq(user_id)),
                ("limit", "1"),
            ],
        )
        return results[0] if isinstance(results, list) and len(results) > 0 else None

    @classmethod
    def upsert_user_progress(cls, progress_data: Dict[str, Any]) -> bool:
        user_id = progress_data.get("user_id")
        if not is_valid_uuid(user_id):
            logger.warning("[Database] Skipping user_progress upsert for non-UUID user_id: %s", user_id)
            return False

        # Normalize hints_remaining to dict (matches jsonb schema in Supabase)
        hints = progress_data.get("hints_remaining")
        if isinstance(hints, int):
            hints = {"default": hints}
        elif not isinstance(hints, dict):
            hints = {"default": 3}

        clean_payload: Dict[str, Any] = {
            "user_id": user_id,
            "completed_tasks": progress_data.get("completed_tasks") or {},
            "quiz_answers": progress_data.get("quiz_answers") or {},
            "code_drafts": progress_data.get("code_drafts") or {},
            "hints_remaining": hints,
        }
        if progress_data.get("roadmap_flow_state"):
            clean_payload["roadmap_flow_state"] = progress_data["roadmap_flow_state"]
        if progress_data.get("updated_at"):
            clean_payload["updated_at"] = progress_data["updated_at"]
        if is_valid_uuid(progress_data.get("id")):
            clean_payload["id"] = progress_data["id"]

        res = cls._rest_request(
            "user_progress",
            method="POST",
            query_params=[("on_conflict", "user_id"), ("select", "id,user_id")],
            body=clean_payload,
            headers_extra={"Prefer": "resolution=merge-duplicates,return=representation"},
        )
        return isinstance(res, list) and len(res) > 0

    @classmethod
    def record_submission(cls, submission_data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Insert a code submission record matching the real Supabase schema."""
        if not is_valid_uuid(submission_data.get("user_id")):
            logger.warning("[Database] Skipping code_submissions insert for non-UUID user_id.")
            return None

        allowed = TABLE_WRITABLE_COLUMNS["code_submissions"]
        clean_payload = {k: v for k, v in submission_data.items() if k in allowed}
        if not is_valid_uuid(clean_payload.get("id")):
            clean_payload["id"] = str(uuid.uuid4())

        results = cls._rest_request(
            "code_submissions",
            method="POST",
            query_params=[("select", CODE_SUBMISSION_COLUMNS)],
            body=clean_payload,
        )
        return results[0] if isinstance(results, list) and len(results) > 0 else None

    # ====================================================================
    # 4. ADMIN RBAC CRUD QUERIES (SAFE PROJECTIONS + SCHEMA SANITIZATION)
    # ====================================================================

    @classmethod
    def list_table_rows(cls, table_name: str) -> List[Dict[str, Any]]:
        if table_name not in ADMIN_TABLE_COLUMNS:
            raise DatabaseError(f"Unsupported table: {table_name}", status_code=400)

        rows = cls._rest_request(
            table_name,
            query_params=[("select", ADMIN_TABLE_COLUMNS[table_name])],
            raise_on_error=True,
        )
        return rows if isinstance(rows, list) else []

    @classmethod
    def sanitize_record_for_table(cls, table_name: str, record: Dict[str, Any]) -> Dict[str, Any]:
        if table_name not in TABLE_WRITABLE_COLUMNS:
            raise DatabaseError(f"Unsupported table: {table_name}", status_code=400)

        allowed = TABLE_WRITABLE_COLUMNS[table_name]
        clean = {k: v for k, v in record.items() if k in allowed and v is not None}

        # Normalize primary key UUID for UUID-keyed tables
        if table_name in UUID_PK_TABLES:
            if "id" not in clean or not is_valid_uuid(clean.get("id")):
                clean["id"] = str(uuid.uuid4())

        # Normalize foreign-key UUIDs
        if table_name == "roadmap_nodes" and "document_id" in clean:
            if not is_valid_uuid(clean["document_id"]):
                clean.pop("document_id", None)

        if table_name == "user_progress":
            if "hints_remaining" in clean and isinstance(clean["hints_remaining"], int):
                clean["hints_remaining"] = {"default": clean["hints_remaining"]}

        return clean

    @classmethod
    def upsert_table_row(cls, table_name: str, record: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        clean = cls.sanitize_record_for_table(table_name, record)
        select_cols = ADMIN_TABLE_COLUMNS[table_name]
        results = cls._rest_request(
            table_name,
            method="POST",
            query_params=[("select", select_cols)],
            body=clean,
            headers_extra={"Prefer": "resolution=merge-duplicates,return=representation"},
            raise_on_error=True,
        )
        return results[0] if isinstance(results, list) and len(results) > 0 else None

    @classmethod
    def delete_table_row(cls, table_name: str, record_id: str) -> bool:
        if table_name not in ADMIN_TABLE_COLUMNS:
            raise DatabaseError(f"Unsupported table: {table_name}", status_code=400)
        if table_name in UUID_PK_TABLES and not is_valid_uuid(record_id):
            raise DatabaseError(f"Invalid UUID for table '{table_name}': {record_id}", status_code=400)

        cls._rest_request(
            table_name,
            method="DELETE",
            query_params=[("id", _encode_eq(record_id))],
            headers_extra={"Prefer": "return=minimal"},
            raise_on_error=True,
        )
        return True

    @classmethod
    def delete_user_progress_by_user_id(cls, user_id: str) -> bool:
        if not is_valid_uuid(user_id):
            return False
        cls._rest_request(
            "user_progress",
            method="DELETE",
            query_params=[("user_id", _encode_eq(user_id))],
            headers_extra={"Prefer": "return=minimal"},
        )
        return True
