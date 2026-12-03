import logging
import re
import time
from collections.abc import Callable
from functools import update_wrapper
from typing import Any, cast

import httpx

logger = logging.getLogger(__name__)

_TRANSIENT_HTTPX_ERRORS = (
    httpx.RemoteProtocolError,
    httpx.ConnectError,
    httpx.ReadTimeout,
)
_QUERY_RETRY_BACKOFFS = (0.5, 1.0)

_UNSET = object()
_UUID_REGEX = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)

ADMIN_TABLE_COLUMNS: dict[str, set[str]] = {
    "users": {
        "id",
        "email",
        "full_name",
        "role",
        "account_type",
        "policy_accepted_at",
        "policy_version",
        "created_at",
        "updated_at",
    },
    "course_groups": {
        "id",
        "user_id",
        "name",
        "source_syllabus_hash",
        "created_at",
        "updated_at",
    },
    "knowledge_documents": {
        "id",
        "group_id",
        "user_id",
        "name",
        "role",
        "pinned_node_ids",
        "file_hash",
        "page_count",
        "file_url",
        "file_size",
        "status",
        "chunks_count",
        "indexed_at",
        "created_at",
    },
    "document_chunks": {
        "id",
        "file_hash",
        "content_hash",
        "page_number",
        "chunk_index",
        "content_length",
        "created_at",
    },
    "roadmap_nodes": {
        "id",
        "group_id",
        "document_id",
        "short_code",
        "label",
        "description",
        "target_complexity",
        "sequence_order",
        "prerequisites",
        "socratic_profile",
        "grounding_status",
        "created_at",
    },
    "tasks": {
        "id",
        "node_id",
        "task_type",
        "title",
        "description",
        "sequence_order",
        "content",
        "created_at",
    },
    "user_progress": {
        "id",
        "user_id",
        "roadmap_flow_state",
        "completed_tasks",
        "quiz_answers",
        "code_drafts",
        "hints_remaining",
        "updated_at",
    },
    "code_submissions": {
        "id",
        "user_id",
        "task_id",
        "action_type",
        "status",
        "code",
        "language",
        "passed_test_cases",
        "total_test_cases",
        "runtime_ms",
        "memory_mb",
        "stdout",
        "error_details",
        "test_case_results",
        "submitted_at",
    },
}


def is_valid_uuid(value: Any) -> bool:
    return isinstance(value, str) and bool(_UUID_REGEX.match(value.strip()))


class DatabaseError(Exception):
    """Base exception for all database layer errors."""

    def __init__(self, message: str = "", status_code: int = 500, details: Any = None) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.details = details


class DatabaseUnavailableError(DatabaseError):
    """Raised when the database client is not initialized or unreachable."""

    def __init__(self, message: str = "", details: Any = None) -> None:
        super().__init__(message, status_code=503, details=details)


class DatabaseQueryError(DatabaseError):
    """Raised when a database query fails due to SQL, Supabase, or transport errors."""


class DuplicateRecordError(DatabaseQueryError):
    """Raised when an insert or update violates a unique constraint."""

    def __init__(self, message: str = "", details: Any = None) -> None:
        super().__init__(message, status_code=409, details=details)


def _is_duplicate_error(exc: Exception) -> bool:
    """Return True if the exception represents a unique-constraint violation."""
    code = getattr(exc, "code", None)
    if code == "23505":
        return True
    message = str(exc).lower()
    return "23505" in message or "duplicate key" in message or "unique constraint" in message


class _ClassOrInstanceMethod:
    """Descriptor allowing a method to be called on an instance (DI) or the class (lazy default)."""

    def __init__(self, func: Callable[..., Any]) -> None:
        self.func = func
        update_wrapper(cast(Any, self), func)

    def __get__(self, instance: Any | None, owner: type) -> Callable[..., Any]:
        target = instance if instance is not None else owner._get_default_instance()
        return self.func.__get__(target, owner)


class _BaseDatabase:
    """Shared Supabase query execution and CRUD helper primitives for domain."""

    _client: Any

    def _require_client(self) -> Any:
        """Ensure a database client is available, otherwise raise DatabaseUnavailableError."""
        if self._client is None:
            logger.error("Database operation attempted without an initialized client.")
            raise DatabaseUnavailableError("Database client is not initialized or unavailable.")
        return self._client

    def _execute_query(
        self,
        operation_name: str,
        query_fn: Callable[[Any], Any],
    ) -> list[dict[str, Any]]:
        client = self._require_client()
        max_attempts = len(_QUERY_RETRY_BACKOFFS) + 1
        for attempt in range(max_attempts):
            try:
                res = query_fn(client).execute()
                return cast(list[dict[str, Any]], res.data or [])
            except DatabaseError:
                raise
            except _TRANSIENT_HTTPX_ERRORS as exc:
                if attempt < max_attempts - 1:
                    delay = _QUERY_RETRY_BACKOFFS[attempt]
                    logger.warning(
                        "Transient network error during %s (attempt %d/%d): %s; retrying in %.1fs",
                        operation_name,
                        attempt + 1,
                        max_attempts,
                        exc,
                        delay,
                    )
                    time.sleep(delay)
                    continue
                logger.exception("Database error during %s after retries", operation_name)
                raise DatabaseQueryError(f"Database query failed in {operation_name}: {exc}") from exc
            except Exception as exc:
                logger.exception("Database error during %s", operation_name)
                if _is_duplicate_error(exc):
                    raise DuplicateRecordError(f"Duplicate record in {operation_name}: {exc}") from exc
                raise DatabaseQueryError(f"Database query failed in {operation_name}: {exc}") from exc
        return []

    def _rpc(
        self,
        operation_name: str,
        fn_name: str,
        params: dict[str, Any],
    ) -> list[dict[str, Any]]:
        return self._execute_query(
            operation_name,
            lambda client: client.rpc(fn_name, params),
        )

    def _get_one(
        self,
        operation_name: str,
        query_fn: Callable[[Any], Any],
    ) -> dict[str, Any] | None:
        """Fetch a single row or return None if no matching row exists."""
        data = self._execute_query(operation_name, query_fn)
        return data[0] if data else None

    def _get_many(
        self,
        operation_name: str,
        query_fn: Callable[[Any], Any],
    ) -> list[dict[str, Any]]:
        """Fetch a list of rows or return [] if no matching rows exist."""
        return self._execute_query(operation_name, query_fn)

    def _insert_one(
        self,
        operation_name: str,
        table: str,
        payload: dict[str, Any],
    ) -> dict[str, Any] | None:
        """Insert a single record into `table` and return the created row."""
        data = self._execute_query(
            operation_name,
            lambda client: client.table(table).insert(payload),
        )
        return data[0] if data else None

    def _update_one(
        self,
        operation_name: str,
        query_fn: Callable[[Any], Any],
    ) -> bool:
        """Execute an update query and return True if at least one row was updated."""
        data = self._execute_query(operation_name, query_fn)
        return len(data) > 0

    def _update_and_return_one(
        self,
        operation_name: str,
        query_fn: Callable[[Any], Any],
    ) -> dict[str, Any] | None:
        """Execute an update query and return the first updated row, or None."""
        data = self._execute_query(operation_name, query_fn)
        return data[0] if data else None

    def _upsert_one(
        self,
        operation_name: str,
        table: str,
        payload: dict[str, Any],
        on_conflict: str,
    ) -> bool:
        """Upsert a single record into `table` and return True if persisted."""
        data = self._execute_query(
            operation_name,
            lambda client: client.table(table).upsert(payload, on_conflict=on_conflict),
        )
        return len(data) > 0

    def _upsert_many(
        self,
        operation_name: str,
        table: str,
        payloads: list[dict[str, Any]],
        on_conflict: str,
    ) -> list[dict[str, Any]]:
        """Bulk upsert records into `table` and return persisted rows."""
        if not payloads:
            return []
        return self._execute_query(
            operation_name,
            lambda client: client.table(table).upsert(payloads, on_conflict=on_conflict),
        )

    def _delete_one(
        self,
        operation_name: str,
        query_fn: Callable[[Any], Any],
    ) -> bool:
        """Execute a delete query and return True if at least one row was deleted."""
        data = self._execute_query(operation_name, query_fn)
        return len(data) > 0

    @_ClassOrInstanceMethod
    def list_table_rows(self, table_name: str) -> list[dict[str, Any]]:
        if table_name not in ADMIN_TABLE_COLUMNS:
            raise DatabaseQueryError(f"Unsupported table: {table_name}", status_code=400)
        columns = ",".join(sorted(ADMIN_TABLE_COLUMNS[table_name]))
        return self._get_many(
            f"list_table_rows.{table_name}",
            lambda client: client.table(table_name).select(columns),
        )

    @_ClassOrInstanceMethod
    def upsert_table_row(self, table_name: str, payload: dict[str, Any]) -> dict[str, Any] | None:
        if table_name not in ADMIN_TABLE_COLUMNS:
            raise DatabaseQueryError(f"Unsupported table: {table_name}", status_code=400)
        allowed = ADMIN_TABLE_COLUMNS[table_name]
        sanitized = {k: v for k, v in payload.items() if k in allowed}
        rows = self._upsert_many(
            f"upsert_table_row.{table_name}",
            table_name,
            [sanitized],
            on_conflict="id",
        )
        return rows[0] if rows else None

    @_ClassOrInstanceMethod
    def delete_table_row(self, table_name: str, record_id: str) -> bool:
        if table_name not in ADMIN_TABLE_COLUMNS:
            raise DatabaseQueryError(f"Unsupported table: {table_name}", status_code=400)
        return self._delete_one(
            f"delete_table_row.{table_name}",
            lambda client: client.table(table_name).delete().eq("id", record_id),
        )
