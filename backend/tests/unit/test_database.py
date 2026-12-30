import copy
import logging
import uuid
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import pytest

from services.database import (
    DatabaseError,
    DatabaseQueryError,
    DatabaseService,
    DatabaseUnavailableError,
    DuplicateRecordError,
)
from services.database.client import DatabaseService as ClientDatabaseService


class FakeQuery:
    """In-memory fluent query builder mimicking Supabase PostgREST table operations."""

    def __init__(
        self,
        store: dict[str, list[dict[str, Any]]],
        table_name: str,
        conflict_keys: dict[str, str],
    ):
        self._store = store
        self._table_name = table_name
        self._conflict_keys = conflict_keys
        self._op: str | None = None
        self._columns: str = "*"
        self._payload: Any = None
        self._on_conflict: str | None = None
        self._filters: list[tuple[str, str, Any]] = []
        self._order_by: tuple[str, bool] | None = None
        self._limit: int | None = None

    def select(self, columns: str = "*") -> "FakeQuery":
        self._op = "select"
        self._columns = columns
        return self

    def insert(self, payload: dict[str, Any] | list[dict[str, Any]]) -> "FakeQuery":
        self._op = "insert"
        self._payload = copy.deepcopy(payload)
        return self

    def update(self, payload: dict[str, Any]) -> "FakeQuery":
        self._op = "update"
        self._payload = copy.deepcopy(payload)
        return self

    def upsert(
        self,
        payload: dict[str, Any] | list[dict[str, Any]],
        on_conflict: str | None = None,
    ) -> "FakeQuery":
        self._op = "upsert"
        self._payload = copy.deepcopy(payload)
        self._on_conflict = on_conflict
        return self

    def delete(self) -> "FakeQuery":
        self._op = "delete"
        return self

    def eq(self, column: str, value: Any) -> "FakeQuery":
        self._filters.append(("eq", column, value))
        return self

    def in_(self, column: str, values: list[Any]) -> "FakeQuery":
        self._filters.append(("in", column, list(values)))
        return self

    def order(self, column: str, desc: bool = False) -> "FakeQuery":
        self._order_by = (column, desc)
        return self

    def limit(self, count: int) -> "FakeQuery":
        self._limit = count
        return self

    def _matches(self, row: dict[str, Any]) -> bool:
        for op, col, val in self._filters:
            if op == "eq" and row.get(col) != val:
                return False
            if op == "in" and row.get(col) not in val:
                return False
        return True

    def _project(self, row: dict[str, Any]) -> dict[str, Any]:
        if self._columns == "*":
            return copy.deepcopy(row)
        cols = [c.strip() for c in self._columns.split(",") if c.strip()]
        return {c: copy.deepcopy(row.get(c)) for c in cols if c in row}

    def execute(self) -> SimpleNamespace:
        rows = self._store.setdefault(self._table_name, [])

        if self._op == "select":
            matched = [row for row in rows if self._matches(row)]
            if self._order_by:
                col, desc = self._order_by
                matched.sort(
                    key=lambda r: (r.get(col) is None, r.get(col)), reverse=desc
                )
            if self._limit is not None:
                matched = matched[: self._limit]
            return SimpleNamespace(data=[self._project(r) for r in matched])

        if self._op == "insert":
            items = (
                self._payload if isinstance(self._payload, list) else [self._payload]
            )
            inserted = []
            for item in items:
                record = copy.deepcopy(item)
                record.setdefault("id", str(uuid.uuid4()))
                rows.append(record)
                inserted.append(copy.deepcopy(record))
            return SimpleNamespace(data=inserted)

        if self._op == "update":
            updated = []
            for row in rows:
                if self._matches(row):
                    row.update(copy.deepcopy(self._payload))
                    updated.append(copy.deepcopy(row))
            return SimpleNamespace(data=updated)

        if self._op == "upsert":
            conflict_col = self._on_conflict or self._conflict_keys.get(
                self._table_name, "id"
            )
            items = (
                self._payload if isinstance(self._payload, list) else [self._payload]
            )
            persisted = []
            for item in items:
                record = copy.deepcopy(item)
                key_val = record.get(conflict_col)
                existing = next(
                    (
                        r
                        for r in rows
                        if key_val is not None and r.get(conflict_col) == key_val
                    ),
                    None,
                )
                if existing is not None:
                    existing.update(record)
                    persisted.append(copy.deepcopy(existing))
                else:
                    if conflict_col == "id":
                        record.setdefault("id", str(uuid.uuid4()))
                    rows.append(record)
                    persisted.append(copy.deepcopy(record))
            return SimpleNamespace(data=persisted)

        if self._op == "delete":
            kept = []
            deleted = []
            for row in rows:
                if self._matches(row):
                    deleted.append(copy.deepcopy(row))
                else:
                    kept.append(row)
            self._store[self._table_name] = kept
            return SimpleNamespace(data=deleted)

        raise AssertionError(f"Unsupported query operation: {self._op}")


class FakeSupabaseClient:
    """In-memory Fake Supabase Client supporting chained table queries without network."""

    def __init__(self, initial_data: dict[str, list[dict[str, Any]]] | None = None):
        self.tables: dict[str, list[dict[str, Any]]] = copy.deepcopy(initial_data or {})
        self.conflict_keys = {"user_progress": "user_id"}

    def table(self, table_name: str) -> FakeQuery:
        return FakeQuery(self.tables, table_name, self.conflict_keys)


def _make_mock_client(
    data=None, error: Exception | None = None, side_effect_datas=None
):
    """Build a fluent mock Supabase client supporting table().select/insert/update/upsert/delete/eq/in_/limit/order.execute()."""
    client = MagicMock()
    query = MagicMock()
    for method in (
        "select",
        "insert",
        "update",
        "upsert",
        "delete",
        "eq",
        "in_",
        "limit",
        "order",
    ):
        getattr(query, method).return_value = query

    if error is not None:
        query.execute.side_effect = error
    elif side_effect_datas is not None:
        query.execute.side_effect = [
            SimpleNamespace(data=item) for item in side_effect_datas
        ]
    else:
        query.execute.return_value = SimpleNamespace(data=data)

    client.table.return_value = query
    return client, query


# ====================================================================
# FACADE, DI & ERROR HANDLING TESTS
# ====================================================================


def test_package_exports_same_facade():
    assert DatabaseService is ClientDatabaseService


def test_di_instance_uses_injected_client():
    mock_client, query = _make_mock_client(
        data=[{"id": "u1", "email": "alice@example.com"}]
    )
    db = DatabaseService(client=mock_client)

    user = db.get_user_by_email("  Alice@Example.com ")

    assert user == {"id": "u1", "email": "alice@example.com"}
    mock_client.table.assert_called_once_with("users")
    query.select.assert_called_once_with("*")
    query.eq.assert_called_once_with("email", "alice@example.com")
    query.limit.assert_called_once_with(1)


def test_classmethod_delegates_to_lazy_default_instance(monkeypatch):
    DatabaseService.reset_default_instance()
    mock_client, _ = _make_mock_client(data=[{"id": "u2", "email": "bob@example.com"}])
    monkeypatch.setattr(
        "services.database.client._create_supabase_client", lambda: mock_client
    )

    try:
        user = DatabaseService.get_user_by_id("u2")
        assert user == {"id": "u2", "email": "bob@example.com"}
    finally:
        DatabaseService.reset_default_instance()


def test_not_found_returns_none_or_empty_list():
    mock_client, _ = _make_mock_client(data=[])
    db = DatabaseService(client=mock_client)

    assert db.get_user_by_email("missing@example.com") is None
    assert db.get_user_by_id("missing-id") is None
    assert db.get_document_by_id("missing-doc") is None
    assert db.get_roadmap_node_by_id("missing-node") is None
    assert db.get_task_by_id("missing-task") is None
    assert db.get_user_progress("missing-user") is None
    assert db.get_submission_by_id("missing-sub") is None
    assert db.get_documents() == []
    assert db.get_roadmap_nodes() == []
    assert db.get_tasks_for_roadmap() == []
    assert db.get_submissions_by_user("u1") == []
    assert db.update_user_password("missing-id", "hash") is False
    assert db.delete_user("missing-id") is False
    assert db.delete_document("missing-doc") is False


def test_unavailable_client_raises_database_unavailable_error(caplog):
    db = DatabaseService(client=None)

    with caplog.at_level(logging.ERROR):
        for call in (
            lambda: db.get_user_by_email("test@example.com"),
            lambda: db.create_user({"email": "test@example.com"}),
            lambda: db.update_user_password("u1", "hash"),
            lambda: db.upsert_user_progress({"user_id": "u1"}),
            lambda: db.delete_user("u1"),
            lambda: db.record_submission({"user_id": "u1", "task_id": "t1"}),
        ):
            with pytest.raises(DatabaseUnavailableError) as exc_info:
                call()
            assert isinstance(exc_info.value, DatabaseError)

    assert any(
        "Database operation attempted without an initialized client." in r.message
        for r in caplog.records
    )


def test_query_failure_logs_and_raises_database_query_error(caplog):
    mock_client, _ = _make_mock_client(error=RuntimeError("connection reset by peer"))
    db = DatabaseService(client=mock_client)

    operations = [
        ("get_user_by_id", lambda: db.get_user_by_id("u1")),
        ("get_documents", lambda: db.get_documents()),
        ("create_document", lambda: db.create_document({"name": "CS101.pdf"})),
        ("update_user_password", lambda: db.update_user_password("u1", "hash")),
        ("update_document", lambda: db.update_document("doc-1", {"status": "indexed"})),
        ("upsert_user_progress", lambda: db.upsert_user_progress({"user_id": "u1"})),
        ("delete_document", lambda: db.delete_document("doc-1")),
    ]

    with caplog.at_level(logging.ERROR):
        for op_name, call in operations:
            with pytest.raises(DatabaseQueryError) as exc_info:
                call()
            assert isinstance(exc_info.value, DatabaseError)
            assert op_name in str(exc_info.value)
            assert any(op_name in r.message for r in caplog.records)


def test_duplicate_record_raises_duplicate_record_error():
    class PgError(Exception):
        code = "23505"

    mock_client, _ = _make_mock_client(
        error=PgError("duplicate key value violates unique constraint")
    )
    db = DatabaseService(client=mock_client)

    with pytest.raises(DuplicateRecordError) as exc_info:
        db.create_user({"email": "Dup@Example.com"})

    assert isinstance(exc_info.value, DatabaseQueryError)
    assert isinstance(exc_info.value, DatabaseError)


# ====================================================================
# USERS TESTS
# ====================================================================


def test_get_user_by_id_returns_user():
    user = {"id": "u1", "email": "alice@example.com"}
    mock_client, query = _make_mock_client(data=[user])
    db = DatabaseService(client=mock_client)

    result = db.get_user_by_id("u1")

    assert result == user
    mock_client.table.assert_called_once_with("users")
    query.select.assert_called_once_with("*")
    query.eq.assert_called_once_with("id", "u1")
    query.limit.assert_called_once_with(1)


def test_create_user_normalizes_email_without_mutating_input():
    created = {"id": "u1", "email": "new@example.com", "full_name": "New User"}
    mock_client, query = _make_mock_client(data=[created])
    db = DatabaseService(client=mock_client)

    payload = {"email": "  New@Example.COM ", "full_name": "New User"}
    result = db.create_user(payload)

    assert result == created
    assert payload["email"] == "  New@Example.COM "  # caller dict unchanged
    mock_client.table.assert_called_once_with("users")
    query.insert.assert_called_once_with(
        {"email": "new@example.com", "full_name": "New User"}
    )


def test_update_user_password_returns_true_on_success():
    mock_client, query = _make_mock_client(
        data=[{"id": "u1", "password_hash": "$2b$12$newhash"}]
    )
    db = DatabaseService(client=mock_client)

    assert db.update_user_password("u1", "$2b$12$newhash") is True
    mock_client.table.assert_called_once_with("users")
    query.update.assert_called_once_with({"password_hash": "$2b$12$newhash"})
    query.eq.assert_called_once_with("id", "u1")


def test_delete_user_returns_bool():
    mock_client, query = _make_mock_client(data=[{"id": "u1"}])
    db = DatabaseService(client=mock_client)

    assert db.delete_user("u1") is True
    mock_client.table.assert_called_once_with("users")
    query.delete.assert_called_once_with()
    query.eq.assert_called_once_with("id", "u1")


# ====================================================================
# KNOWLEDGE_DOCUMENTS TESTS
# ====================================================================


def test_get_documents_returns_ordered_list():
    docs = [
        {"id": "doc-1", "name": "CS101.pdf"},
        {"id": "doc-2", "name": "OOP.pdf"},
    ]
    mock_client, query = _make_mock_client(data=docs)
    db = DatabaseService(client=mock_client)

    result = db.get_documents()

    assert result == docs
    mock_client.table.assert_called_once_with("knowledge_documents")
    query.select.assert_called_once_with("*")
    query.order.assert_called_once_with("created_at")


def test_get_document_by_id_returns_document():
    doc = {"id": "doc-1", "name": "CS101.pdf", "status": "indexed"}
    mock_client, query = _make_mock_client(data=[doc])
    db = DatabaseService(client=mock_client)

    result = db.get_document_by_id("doc-1")

    assert result == doc
    mock_client.table.assert_called_once_with("knowledge_documents")
    query.eq.assert_called_once_with("id", "doc-1")
    query.limit.assert_called_once_with(1)


def test_create_document_inserts_and_returns_created_row():
    doc_input = {"name": "Algorithms.pdf", "file_size": "2.4 MB", "chunks_count": 48}
    created = {"id": "doc-10", **doc_input}
    mock_client, query = _make_mock_client(data=[created])
    db = DatabaseService(client=mock_client)

    result = db.create_document(doc_input)

    assert result == created
    mock_client.table.assert_called_once_with("knowledge_documents")
    query.insert.assert_called_once_with(doc_input)
    assert query.insert.call_args.args[0] is not doc_input


def test_update_document_strips_id_and_preserves_input():
    updated = {"id": "doc-1", "status": "indexed", "chunks_count": 64}
    mock_client, query = _make_mock_client(data=[updated])
    db = DatabaseService(client=mock_client)

    patch = {"id": "should-be-ignored", "status": "indexed", "chunks_count": 64}
    result = db.update_document("doc-1", patch)

    assert result == updated
    assert "id" in patch  # caller dict unchanged
    query.update.assert_called_once_with({"status": "indexed", "chunks_count": 64})
    query.eq.assert_called_once_with("id", "doc-1")


def test_update_document_with_empty_payload_fetches_existing():
    doc = {"id": "doc-1", "status": "processing"}
    mock_client, query = _make_mock_client(data=[doc])
    db = DatabaseService(client=mock_client)

    result = db.update_document("doc-1", {"id": "doc-1"})

    assert result == doc
    query.update.assert_not_called()
    query.select.assert_called_once_with("*")


def test_delete_document_returns_bool():
    mock_client, query = _make_mock_client(data=[{"id": "doc-1"}])
    db = DatabaseService(client=mock_client)

    assert db.delete_document("doc-1") is True
    mock_client.table.assert_called_once_with("knowledge_documents")
    query.delete.assert_called_once_with()
    query.eq.assert_called_once_with("id", "doc-1")


# ====================================================================
# ROADMAP_NODES & TASKS TESTS
# ====================================================================


def test_get_roadmap_nodes_without_document_id_returns_ordered_nodes():
    nodes = [{"id": "n1", "sequence_order": 1}, {"id": "n2", "sequence_order": 2}]
    mock_client, query = _make_mock_client(data=nodes)
    db = DatabaseService(client=mock_client)

    result = db.get_roadmap_nodes()

    assert result == nodes
    mock_client.table.assert_called_once_with("roadmap_nodes")
    query.select.assert_called_once_with("*")
    query.order.assert_called_once_with("sequence_order")
    query.eq.assert_not_called()


def test_get_roadmap_node_by_id_returns_node_with_socratic_profile():
    node = {
        "id": "avl-tree",
        "label": "AVL Tree",
        "socratic_profile": {"tone": "guiding"},
    }
    mock_client, query = _make_mock_client(data=[node])
    db = DatabaseService(client=mock_client)

    result = db.get_roadmap_node_by_id("avl-tree")

    assert result == node
    mock_client.table.assert_called_once_with("roadmap_nodes")
    query.eq.assert_called_once_with("id", "avl-tree")


def test_create_roadmap_nodes_and_create_tasks_bulk_upsert():
    nodes = [{"id": "n1", "label": "Arrays"}, {"id": "n2", "label": "Trees"}]
    tasks = [{"id": "t1", "node_id": "n1", "task_type": "theory"}]

    mock_client, query = _make_mock_client(side_effect_datas=[nodes, tasks])
    db = DatabaseService(client=mock_client)

    res_nodes = db.create_roadmap_nodes(nodes)
    res_tasks = db.create_tasks(tasks)

    assert res_nodes == nodes
    assert res_tasks == tasks
    assert query.upsert.call_args_list[0].kwargs == {"on_conflict": "id"}
    assert query.upsert.call_args_list[1].kwargs == {"on_conflict": "id"}


def test_bulk_methods_short_circuit_on_empty_inputs():
    mock_client, _ = _make_mock_client()
    db = DatabaseService(client=mock_client)

    assert db.create_roadmap_nodes([]) == []
    assert db.create_tasks([]) == []
    assert db.get_tasks_by_node_ids([]) == []
    assert db.get_tasks_by_node_ids(["", ""]) == []
    mock_client.table.assert_not_called()


def test_get_tasks_by_node_ids_deduplicates_and_supports_include_content():
    rows = [{"id": "t1", "node_id": "n1"}, {"id": "t2", "node_id": "n2"}]
    mock_client, query = _make_mock_client(data=rows)
    db = DatabaseService(client=mock_client)

    res = db.get_tasks_by_node_ids(["n1", "n2", "n1", ""])
    assert res == rows
    query.select.assert_called_with(
        "id,node_id,task_type,title,description,sequence_order,created_at"
    )
    query.in_.assert_called_with("node_id", ["n1", "n2"])
    query.order.assert_called_with("sequence_order")

    db.get_tasks_by_node_ids(["n1"], include_content=True)
    query.select.assert_called_with("*")


def test_get_tasks_for_roadmap_without_document_id_orders_by_sequence_order():
    rows = [{"id": "t1", "sequence_order": 1}, {"id": "t2", "sequence_order": 2}]
    mock_client, query = _make_mock_client(data=rows)
    db = DatabaseService(client=mock_client)

    result = db.get_tasks_for_roadmap()

    assert result == rows
    mock_client.table.assert_called_once_with("tasks")
    query.select.assert_called_once_with(
        "id,node_id,task_type,title,description,sequence_order,created_at"
    )
    query.order.assert_called_once_with("sequence_order")


def test_get_roadmap_nodes_and_tasks_for_roadmap_filter_by_document_id():
    mock_client, query = _make_mock_client(
        side_effect_datas=[
            [{"id": "n1"}],
            [{"id": "n1"}, {"id": "n2"}],
            [{"id": "t1", "node_id": "n1"}],
            [],
        ]
    )
    db = DatabaseService(client=mock_client)

    nodes = db.get_roadmap_nodes(document_id="doc-1")
    assert nodes == [{"id": "n1"}]
    query.eq.assert_called_with("document_id", "doc-1")

    tasks = db.get_tasks_for_roadmap(document_id="doc-1")
    assert tasks == [{"id": "t1", "node_id": "n1"}]
    query.in_.assert_called_with("node_id", ["n1", "n2"])

    empty_tasks = db.get_tasks_for_roadmap(document_id="doc-empty")
    assert empty_tasks == []


def test_get_task_by_id_returns_task_with_content():
    task = {
        "id": "08-code",
        "node_id": "08",
        "task_type": "coding",
        "content": {"starterCode": ""},
    }
    mock_client, query = _make_mock_client(data=[task])
    db = DatabaseService(client=mock_client)

    result = db.get_task_by_id("08-code")

    assert result == task
    mock_client.table.assert_called_once_with("tasks")
    query.select.assert_called_once_with("*")
    query.eq.assert_called_once_with("id", "08-code")
    query.limit.assert_called_once_with(1)


# ====================================================================
# USER_PROGRESS TESTS
# ====================================================================


def test_get_user_progress_returns_row():
    progress = {
        "user_id": "u1",
        "completed_tasks": {"t1": True},
        "hints_remaining": {"default": 3},
    }
    mock_client, query = _make_mock_client(data=[progress])
    db = DatabaseService(client=mock_client)

    result = db.get_user_progress("u1")

    assert result == progress
    mock_client.table.assert_called_once_with("user_progress")
    query.eq.assert_called_once_with("user_id", "u1")
    query.limit.assert_called_once_with(1)


def test_upsert_user_progress_normalizes_int_hints_without_mutating_input():
    mock_client, query = _make_mock_client(
        data=[{"user_id": "u1", "hints_remaining": {"default": 3}}]
    )
    db = DatabaseService(client=mock_client)

    caller_payload = {
        "user_id": "u1",
        "completed_tasks": {},
        "quiz_answers": {},
        "code_drafts": {},
        "hints_remaining": 3,
    }

    result = db.upsert_user_progress(caller_payload)

    assert result is True
    assert caller_payload["hints_remaining"] == 3  # caller dict unchanged
    upserted_payload = query.upsert.call_args.args[0]
    assert upserted_payload["hints_remaining"] == {"default": 3}
    assert query.upsert.call_args.kwargs == {"on_conflict": "user_id"}


def test_upsert_user_progress_preserves_dict_hints_and_returns_false_when_empty():
    mock_client, query = _make_mock_client(
        side_effect_datas=[[], [{"user_id": "u1"}], [], []]
    )
    db = DatabaseService(client=mock_client)

    assert (
        db.upsert_user_progress({"user_id": "u1", "hints_remaining": {"task-1": 2}})
        is True
    )
    upserted_payload = query.upsert.call_args.args[0]
    assert upserted_payload["hints_remaining"] == {"task-1": 2}

    assert db.upsert_user_progress({"user_id": "u2", "hints_remaining": 4}) is False


def test_upsert_user_progress_defaults_none_jsonb_columns_to_empty_dict():
    mock_client, query = _make_mock_client(data=[{"user_id": "u1"}])
    db = DatabaseService(client=mock_client)

    caller_payload = {
        "user_id": "u1",
        "completed_tasks": None,
        "quiz_answers": None,
        "code_drafts": None,
        "hints_remaining": None,
        "roadmap_flow_state": None,
    }

    assert db.upsert_user_progress(caller_payload) is True
    assert caller_payload["roadmap_flow_state"] is None
    upserted_payload = query.upsert.call_args.args[0]
    assert upserted_payload["roadmap_flow_state"] == {}
    assert upserted_payload["completed_tasks"] == {}
    assert upserted_payload["quiz_answers"] == {}
    assert upserted_payload["code_drafts"] == {}
    assert upserted_payload["hints_remaining"] == {}


def test_update_code_draft_updates_only_code_drafts_preserving_sibling_fields():
    existing = {
        "user_id": "u1",
        "completed_tasks": {"t0": True},
        "quiz_answers": {"q1": "A"},
        "code_drafts": {"t1": {"code": "old", "language": "C++"}},
        "hints_remaining": {"default": 3},
    }
    mock_client, query = _make_mock_client(
        side_effect_datas=[[existing], [{"user_id": "u1"}]]
    )
    db = DatabaseService(client=mock_client)

    draft = {"code": "int main() { return 0; }", "language": "C++"}
    assert db.update_code_draft("u1", "t2", draft) is True

    update_payload = query.update.call_args.args[0]
    assert list(update_payload.keys()) == ["code_drafts"]
    assert update_payload["code_drafts"] == {
        "t1": {"code": "old", "language": "C++"},
        "t2": {"code": "int main() { return 0; }", "language": "C++"},
    }


def test_mark_task_completed_bootstraps_progress_when_missing():
    mock_client, query = _make_mock_client(
        side_effect_datas=[[], [], [{"user_id": "u-new"}]]
    )
    db = DatabaseService(client=mock_client)

    assert db.mark_task_completed("u-new", "task-1", completed=True) is True

    upserted = query.upsert.call_args.args[0]
    assert upserted["user_id"] == "u-new"
    assert upserted["completed_tasks"] == {"task-1": True}
    assert upserted["quiz_answers"] == {}
    assert upserted["code_drafts"] == {}
    assert upserted["hints_remaining"] == {"default": 3}


def test_mark_task_completed_updates_existing_row():
    existing = {
        "user_id": "u1",
        "completed_tasks": {"task-1": True},
        "code_drafts": {"task-2": {"code": "keep"}},
    }
    mock_client, query = _make_mock_client(
        side_effect_datas=[[existing], [{"user_id": "u1"}]]
    )
    db = DatabaseService(client=mock_client)

    assert db.mark_task_completed("u1", "task-1", completed=False) is True
    assert query.update.call_args.args[0] == {"completed_tasks": {"task-1": False}}


def test_decrement_hint_decrements_safely_and_clamps_at_zero():
    # Case 1: Node not yet in dict -> uses "default": 3 -> becomes 2
    existing_default = {"user_id": "u1", "hints_remaining": {"default": 3}}
    mock_client, query = _make_mock_client(
        side_effect_datas=[[existing_default], [{"user_id": "u1"}]]
    )
    db = DatabaseService(client=mock_client)

    res1 = db.decrement_hint("u1", "avl-tree")
    assert res1 == {
        "node_id": "avl-tree",
        "previous": 3,
        "remaining": 2,
        "decremented": True,
        "hints_remaining": {"default": 3, "avl-tree": 2},
    }
    assert query.update.call_args.args[0] == {
        "hints_remaining": {"default": 3, "avl-tree": 2}
    }

    # Case 2: Already at 0 -> stays 0, decremented=False, no update write
    exhausted = {"user_id": "u1", "hints_remaining": {"default": 3, "avl-tree": 0}}
    mock_client2, query2 = _make_mock_client(side_effect_datas=[[exhausted]])
    db2 = DatabaseService(client=mock_client2)

    res2 = db2.decrement_hint("u1", "avl-tree")
    assert res2 == {
        "node_id": "avl-tree",
        "previous": 0,
        "remaining": 0,
        "decremented": False,
        "hints_remaining": {"default": 3, "avl-tree": 0},
    }
    query2.update.assert_not_called()


def test_decrement_hint_handles_legacy_int_missing_progress_and_errors():
    legacy = {"user_id": "u1", "hints_remaining": 1}
    mock_client, query = _make_mock_client(
        side_effect_datas=[[legacy], [{"user_id": "u1"}]]
    )
    db = DatabaseService(client=mock_client)

    res = db.decrement_hint("u1", "graph-bfs")
    assert res["previous"] == 1
    assert res["remaining"] == 0
    assert res["decremented"] is True
    assert query.update.call_args.args[0] == {
        "hints_remaining": {"default": 1, "graph-bfs": 0}
    }

    # Missing progress bootstraps via upsert
    mock_client_new, query_new = _make_mock_client(
        side_effect_datas=[[], [], [{"user_id": "u-new"}]]
    )
    db_new = DatabaseService(client=mock_client_new)
    res_new = db_new.decrement_hint("u-new", "stack")
    assert res_new["previous"] == 3
    assert res_new["remaining"] == 2
    assert res_new["decremented"] is True
    assert query_new.upsert.call_args.args[0]["hints_remaining"] == {
        "default": 3,
        "stack": 2,
    }

    # Empty persist response raises DatabaseQueryError
    mock_client_fail, _ = _make_mock_client(side_effect_datas=[[legacy], []])
    db_fail = DatabaseService(client=mock_client_fail)
    with pytest.raises(DatabaseQueryError):
        db_fail.decrement_hint("u1", "graph-bfs")

    with pytest.raises(ValueError):
        db.decrement_hint("u1", "   ")


# ====================================================================
# CODE_SUBMISSIONS TESTS
# ====================================================================


def test_record_submission_generates_uuid_when_missing_and_preserves_existing():
    mock_client, query = _make_mock_client(
        side_effect_datas=[[{"id": "generated"}], [{"id": "custom-id"}]]
    )
    db = DatabaseService(client=mock_client)

    payload = {
        "user_id": "u1",
        "task_id": "t1",
        "status": "success",
        "code": "int main(){}",
    }
    res = db.record_submission(payload)

    assert res == {"id": "generated"}
    assert "id" not in payload  # caller dict unchanged
    inserted_payload = query.insert.call_args_list[0].args[0]
    parsed_uuid = uuid.UUID(inserted_payload["id"])
    assert str(parsed_uuid) == inserted_payload["id"]

    res_explicit = db.record_submission(
        {"id": "custom-id", "user_id": "u1", "task_id": "t1"}
    )
    assert res_explicit == {"id": "custom-id"}
    assert query.insert.call_args_list[1].args[0]["id"] == "custom-id"


def test_get_submissions_by_user_filters_orders_and_clamps_limit():
    rows = [{"id": "s2"}, {"id": "s1"}]
    mock_client, query = _make_mock_client(side_effect_datas=[rows, rows])
    db = DatabaseService(client=mock_client)

    result = db.get_submissions_by_user("u1", task_id="task-3", limit=500)
    assert result == rows
    mock_client.table.assert_called_with("code_submissions")
    assert query.eq.call_args_list[0].args == ("user_id", "u1")
    assert query.eq.call_args_list[1].args == ("task_id", "task-3")
    query.order.assert_called_with("submitted_at", desc=True)
    query.limit.assert_called_with(100)

    # Without task_id and limit below 1 -> clamped to 1
    result_all = db.get_submissions_by_user("u1", limit=0)
    assert result_all == rows
    assert len(query.eq.call_args_list) == 3
    assert query.eq.call_args_list[2].args == ("user_id", "u1")
    query.limit.assert_called_with(1)


def test_get_submission_by_id_returns_record():
    row = {"id": "sub-1", "status": "success"}
    mock_client, query = _make_mock_client(data=[row])
    db = DatabaseService(client=mock_client)

    assert db.get_submission_by_id("sub-1") == row
    query.eq.assert_called_once_with("id", "sub-1")
    query.limit.assert_called_once_with(1)


# ====================================================================
# USERS WITH COMPENSATING ROLLBACK TESTS
# ====================================================================


def test_create_user_with_progress_success():
    created_user = {
        "id": "u-100",
        "email": "guest@example.com",
        "account_type": "guest",
    }
    mock_client, query = _make_mock_client(
        side_effect_datas=[[created_user], [], [{"user_id": "u-100"}]]
    )
    db = DatabaseService(client=mock_client)
    db._has_hint_tokens_column = lambda: False
    db._has_is_verified_column = lambda: False

    res = db.create_user_with_progress(
        {
            "email": "  Guest@Example.com ",
            "full_name": "Guest",
            "account_type": "guest",
        },
        initial_progress={"hints_remaining": 5},
    )

    assert res == created_user
    inserted_user = query.insert.call_args.args[0]
    assert inserted_user["email"] == "guest@example.com"
    upserted_progress = query.upsert.call_args.args[0]
    assert upserted_progress["user_id"] == "u-100"
    assert upserted_progress["hints_remaining"] == {"default": 5}
    query.delete.assert_not_called()


def test_create_user_with_progress_compensates_on_progress_failure():
    created_user = {"id": "u-orphan", "email": "fail@example.com"}
    mock_client = MagicMock()
    users_query = MagicMock()
    progress_query = MagicMock()
    for method in (
        "select",
        "insert",
        "update",
        "upsert",
        "delete",
        "eq",
        "in_",
        "limit",
        "order",
    ):
        getattr(users_query, method).return_value = users_query
        getattr(progress_query, method).return_value = progress_query

    users_query.execute.side_effect = [
        SimpleNamespace(data=[created_user]),  # create_user
        SimpleNamespace(data=[created_user]),  # compensating delete
    ]
    progress_query.execute.side_effect = RuntimeError("progress table write failed")

    def _table_router(name: str):
        return users_query if name == "users" else progress_query

    mock_client.table.side_effect = _table_router
    db = DatabaseService(client=mock_client)
    db._has_hint_tokens_column = lambda: False
    db._has_is_verified_column = lambda: False

    with pytest.raises(DatabaseQueryError):
        db.create_user_with_progress(
            {"email": "fail@example.com", "full_name": "Fail User"}
        )

    users_query.delete.assert_called_once_with()
    users_query.eq.assert_called_once_with("id", "u-orphan")


def test_create_user_with_progress_handles_empty_create_and_false_upsert():
    # Case 1: create_user returns None
    mock_client, _ = _make_mock_client(data=[])
    db = DatabaseService(client=mock_client)
    db._has_hint_tokens_column = lambda: False
    db._has_is_verified_column = lambda: False
    assert db.create_user_with_progress({"email": "none@example.com"}) is None

    # Case 2: upsert_user_progress returns False -> compensating delete + DatabaseQueryError
    created_user = {"id": "u-orphan-2", "email": "fail2@example.com"}
    mock_client2, query2 = _make_mock_client(
        side_effect_datas=[[created_user], [], [], [created_user]]
    )
    db2 = DatabaseService(client=mock_client2)
    db2._has_hint_tokens_column = lambda: False
    db2._has_is_verified_column = lambda: False
    with pytest.raises(DatabaseQueryError):
        db2.create_user_with_progress({"email": "fail2@example.com"})
    query2.delete.assert_called_once_with()
    query2.eq.assert_any_call("id", "u-orphan-2")


# ====================================================================
# END-TO-END IN-MEMORY FAKE SUPABASE CLIENT FLOW TEST
# ====================================================================


def test_fake_supabase_client_end_to_end_flow():
    fake = FakeSupabaseClient(
        initial_data={
            "knowledge_documents": [
                {
                    "id": "doc-1",
                    "name": "DSA.pdf",
                    "status": "processing",
                    "chunks_count": 0,
                    "created_at": "2026-01-01T00:00:00Z",
                },
            ],
            "roadmap_nodes": [
                {
                    "id": "node-1",
                    "document_id": "doc-1",
                    "label": "Arrays",
                    "sequence_order": 1,
                },
            ],
            "tasks": [
                {
                    "id": "task-1",
                    "node_id": "node-1",
                    "task_type": "coding",
                    "title": "Two Sum",
                    "description": "Solve",
                    "sequence_order": 1,
                    "content": {"secret": "test"},
                },
            ],
        }
    )
    db = DatabaseService(client=fake)

    # User + progress provisioning & auth queries
    user = db.create_user_with_progress(
        {
            "id": "u-1",
            "email": "  Student@HCMUS.EDU.VN ",
            "full_name": "Student",
            "password_hash": "old",
        }
    )
    assert user is not None
    assert db.get_user_by_email("student@hcmus.edu.vn")["full_name"] == "Student"
    assert db.update_user_password("u-1", "bcrypt-new") is True
    assert db.get_user_by_id("u-1")["password_hash"] == "bcrypt-new"

    # Document update
    updated_doc = db.update_document("doc-1", {"status": "indexed", "chunks_count": 48})
    assert updated_doc["chunks_count"] == 48

    # Roadmap & Tasks
    assert [n["id"] for n in db.get_roadmap_nodes("doc-1")] == ["node-1"]
    roadmap_tasks = db.get_tasks_for_roadmap("doc-1")
    assert len(roadmap_tasks) == 1
    assert "content" not in roadmap_tasks[0]
    assert db.get_task_by_id("task-1")["content"] == {"secret": "test"}

    # Progress partial updates & hint decrement
    assert db.update_code_draft("u-1", "task-1", {"code": "int main(){}"}) is True
    assert db.mark_task_completed("u-1", "task-1", True) is True
    hint_res = db.decrement_hint("u-1", "node-1")
    assert hint_res["remaining"] == 2
    progress = db.get_user_progress("u-1")
    assert progress["code_drafts"] == {"task-1": {"code": "int main(){}"}}
    assert progress["completed_tasks"] == {"task-1": True}

    # Submissions
    sub1 = db.record_submission(
        {
            "user_id": "u-1",
            "task_id": "task-1",
            "status": "failed",
            "submitted_at": "2026-01-01T00:01:00Z",
        }
    )
    sub2 = db.record_submission(
        {
            "user_id": "u-1",
            "task_id": "task-1",
            "status": "success",
            "submitted_at": "2026-01-01T00:02:00Z",
        }
    )
    assert sub1 is not None and sub2 is not None
    subs = db.get_submissions_by_user("u-1", task_id="task-1")
    assert [s["id"] for s in subs] == [sub2["id"], sub1["id"]]
    assert db.get_submission_by_id(sub1["id"])["status"] == "failed"

    # Delete user
    assert db.delete_user("u-1") is True
    assert db.get_user_by_id("u-1") is None


def test_groups_mixin_crud_and_pins():
    fake = FakeSupabaseClient(
        initial_data={
            "course_groups": [
                {"id": "g-1", "user_id": "u-1", "name": "CS101 - DSA", "created_at": "2026-01-01T00:00:00Z"},
                {"id": "g-2", "user_id": "u-2", "name": "Other User Course", "created_at": "2026-01-02T00:00:00Z"},
            ],
            "knowledge_documents": [
                {
                    "id": "d-1",
                    "group_id": "g-1",
                    "user_id": "u-1",
                    "name": "Lecture01.pdf",
                    "role": "lecture",
                    "pinned_node_ids": [],
                    "file_hash": "abc123",
                    "page_count": 20,
                    "status": "indexed",
                    "chunks_count": 15,
                    "created_at": "2026-01-01T00:01:00Z",
                }
            ],
        }
    )
    db = DatabaseService(client=fake)

    assert db.count_groups_by_user("u-1") == 1
    groups = db.list_groups_by_user("u-1")
    assert len(groups) == 1
    assert groups[0]["id"] == "g-1"
    assert len(groups[0]["documents"]) == 1
    assert groups[0]["documents"][0]["id"] == "d-1"

    created = db.create_group("u-1", "  CS102 - OOP  ")
    assert created is not None
    assert created["name"] == "CS102 - OOP"
    assert db.count_groups_by_user("u-1") == 2
    assert db.get_group_by_id("g-1")["name"] == "CS101 - DSA"

    updated_doc = db.update_document_pins("d-1", "g-1", ["avl-tree", "bst", "avl-tree"])
    assert updated_doc is not None
    assert updated_doc["pinned_node_ids"] == ["avl-tree", "bst"]

    assert db.delete_group("g-2", "u-1") is False
    assert db.delete_group("g-1", "u-1") is True
    assert db.get_group_by_id("g-1") is None


def test_chunks_mixin_and_rpc():
    mock_client = MagicMock()
    chunks_table = MagicMock()
    mock_client.table.return_value = chunks_table

    chunks_table.select.return_value.eq.return_value.execute.return_value = SimpleNamespace(
        data=[{"id": "c-1"}, {"id": "c-2"}]
    )
    chunks_table.upsert.return_value.execute.return_value = SimpleNamespace(
        data=[{"file_hash": "hash-1", "chunk_index": 0}]
    )
    mock_client.rpc.return_value.execute.return_value = SimpleNamespace(
        data=[{"id": "c-1", "content": "AVL rotation", "similarity": 0.88}]
    )

    db = DatabaseService(client=mock_client)

    assert db.has_chunks_for_hash("") == 0
    assert db.has_chunks_for_hash("hash-1") == 2

    saved = db.upsert_document_chunks(
        [{"file_hash": "hash-1", "chunk_index": 0, "page_number": 1, "content": "AVL", "content_length": 3}]
    )
    assert len(saved) == 1
    chunks_table.upsert.assert_called_once()

    matched = db.match_group_chunks("g-1", [0.1, 0.2], threshold=0.5, match_count=10, node_id="avl-tree")
    assert len(matched) == 1
    mock_client.rpc.assert_called_with(
        "match_group_chunks",
        {
            "p_group_id": "g-1",
            "p_query_embedding": [0.1, 0.2],
            "p_match_threshold": 0.5,
            "p_match_count": 10,
            "p_node_id": "avl-tree",
        },
    )

    reusable = db.match_reusable_syllabus_group([0.3, 0.4], threshold=0.95, match_count=5)
    assert len(reusable) == 1
    mock_client.rpc.assert_called_with(
        "match_reusable_syllabus_group",
        {
            "p_outline_embedding": [0.3, 0.4],
            "p_match_threshold": 0.95,
            "p_match_count": 5,
        },
    )


def test_clone_roadmap_to_group_and_grounding_helpers():
    source_gid = "11111111-1111-4111-8111-111111111111"
    target_gid = "22222222-2222-4222-8222-222222222222"

    fake = FakeSupabaseClient(
        initial_data={
            "course_groups": [
                {
                    "id": source_gid,
                    "user_id": "u-1",
                    "name": "CS101 Source",
                    "source_syllabus_hash": "sha256-dsa",
                    "created_at": "2026-01-01T00:00:00Z",
                },
                {
                    "id": target_gid,
                    "user_id": "u-2",
                    "name": "CS101 Clone",
                    "source_syllabus_hash": None,
                    "created_at": "2026-01-02T00:00:00Z",
                },
            ],
            "roadmap_nodes": [
                {
                    "id": "11111111_arrays",
                    "group_id": source_gid,
                    "short_code": "01",
                    "label": "Arrays",
                    "description": "Contiguous memory",
                    "target_complexity": "O(1)",
                    "sequence_order": 1,
                    "prerequisites": [],
                    "socratic_profile": {"retrieval_query": "arrays"},
                    "grounding_status": "grounded",
                },
                {
                    "id": "11111111_trees",
                    "group_id": source_gid,
                    "short_code": "02",
                    "label": "Trees",
                    "description": "Hierarchical structures",
                    "target_complexity": "O(log N)",
                    "sequence_order": 2,
                    "prerequisites": ["11111111_arrays"],
                    "socratic_profile": {"retrieval_query": "binary trees"},
                    "grounding_status": "grounded",
                },
            ],
            "tasks": [
                {
                    "id": "11111111_arrays-task-1",
                    "node_id": "11111111_arrays",
                    "task_type": "theory",
                    "title": "Arrays Theory",
                    "description": "Intro",
                    "sequence_order": 1,
                    "content": {"markdownContent": "# Arrays"},
                }
            ],
        }
    )
    db = DatabaseService(client=fake)

    reusable = db.find_reusable_group_by_hash("sha256-dsa", exclude_group_id=target_gid)
    assert reusable is not None
    assert reusable["id"] == source_gid
    assert db.find_reusable_group_by_hash("sha256-dsa", exclude_group_id=source_gid) is None

    cloned_nodes = db.clone_roadmap_to_group(source_gid, target_gid)
    assert len(cloned_nodes) == 2
    assert cloned_nodes[0]["id"] == "22222222_arrays"
    assert cloned_nodes[1]["id"] == "22222222_trees"
    assert cloned_nodes[1]["prerequisites"] == ["22222222_arrays"]
    assert cloned_nodes[0]["grounding_status"] == "ungrounded"
    assert len(cloned_nodes[0]["tasks"]) == 1
    assert cloned_nodes[0]["tasks"][0]["id"] == "22222222_arrays-task-1"
    assert cloned_nodes[0]["tasks"][0]["node_id"] == "22222222_arrays"

    updated_count = db.bulk_update_nodes_grounding(
        target_gid,
        {"22222222_arrays": "grounded", "22222222_trees": "ungrounded"},
    )
    assert updated_count == 2
    refreshed = db.get_roadmap_nodes_by_group(target_gid)
    assert refreshed[0]["grounding_status"] == "grounded"
    assert refreshed[1]["grounding_status"] == "ungrounded"

    meta = db.update_group_syllabus_metadata(
        target_gid,
        source_syllabus_hash="sha256-dsa",
        outline_embedding=[0.1, 0.2],
    )
    assert meta is not None
    assert meta["source_syllabus_hash"] == "sha256-dsa"


def test_upsert_document_chunks_splits_75_chunks_into_30_30_15_batches():
    batch_sizes: list[int] = []

    class _FakeExec:
        def __init__(self, rows):
            self.data = rows

    class _FakeTable:
        def upsert(self, payloads, on_conflict=None):
            batch_sizes.append(len(payloads))
            self._rows = payloads
            return self

        def execute(self):
            return _FakeExec(self._rows)

    class _FakeClient:
        def table(self, name):
            assert name == "document_chunks"
            return _FakeTable()

    db = DatabaseService(client=_FakeClient())
    chunks = [
        {
            "file_hash": "sha256-doc",
            "chunk_index": i,
            "content": f"Chunk content {i}",
            "content_length": 15,
            "embedding": [0.1, 0.2, 0.3],
        }
        for i in range(75)
    ]

    saved = db.upsert_document_chunks(chunks)
    assert len(saved) == 75
    assert batch_sizes == [30, 30, 15]


def test_execute_query_retries_on_transient_remote_protocol_error(monkeypatch):
    import httpx
    from services.database import base as db_base

    sleep_delays: list[float] = []
    monkeypatch.setattr(db_base.time, "sleep", lambda d: sleep_delays.append(d))

    attempts = {"count": 0}

    class _FakeQuery:
        def execute(self):
            attempts["count"] += 1
            if attempts["count"] == 1:
                raise httpx.RemoteProtocolError("Server disconnected")
            return SimpleNamespace(data=[{"id": "ok-1"}])

    class _FakeClient:
        def table(self, name):
            return self

        def select(self, cols):
            return _FakeQuery()

    db = DatabaseService(client=_FakeClient())
    rows = db._execute_query("test_retry_op", lambda client: client.table("users").select("*"))

    assert attempts["count"] == 2
    assert sleep_delays == [0.5]
    assert rows == [{"id": "ok-1"}]

# ====================================================================
# COURSE GROUPS, DOCUMENT CHUNKS & CONTENT-HASH EXTENSIONS
# ====================================================================


def test_get_document_by_content_hash_returns_matching_document():
    doc = {"id": "doc-1", "content_hash": "abc123"}
    mock_client, query = _make_mock_client(data=[doc])
    db = DatabaseService(client=mock_client)

    result = db.get_document_by_content_hash("abc123")

    assert result == doc
    mock_client.table.assert_called_once_with("knowledge_documents")
    query.eq.assert_called_once_with("content_hash", "abc123")
    query.limit.assert_called_once_with(1)


def test_get_course_groups_supports_user_and_reusable_filters():
    groups = [{"id": "g-1", "name": "CS101", "is_reusable": True}]
    mock_client, query = _make_mock_client(data=groups)
    db = DatabaseService(client=mock_client)

    result = db.get_course_groups(user_id="u-1", reusable_only=True)

    assert result == groups
    mock_client.table.assert_called_once_with("course_groups")
    query.order.assert_called_once_with("created_at")
    query.eq.assert_any_call("user_id", "u-1")
    query.eq.assert_any_call("is_reusable", True)


def test_course_group_crud_helpers():
    group = {"id": "g-1", "name": "CS101"}
    mock_client, query = _make_mock_client(data=[group])
    db = DatabaseService(client=mock_client)

    assert db.get_course_group_by_id("g-1") == group
    query.eq.assert_called_with("id", "g-1")

    assert db.get_course_group_by_syllabus_hash("hash") == group
    query.eq.assert_called_with("source_syllabus_hash", "hash")

    assert db.create_course_group({"name": "CS101"}) == group
    assert db.update_course_group("g-1", {"name": "CS102"}) == group
    assert db.delete_course_group("g-1") is True


def test_update_course_group_with_empty_payload_fetches_existing():
    group = {"id": "g-1", "name": "CS101"}
    mock_client, _ = _make_mock_client(data=[group])
    db = DatabaseService(client=mock_client)

    assert db.update_course_group("g-1", {}) == group


def test_document_chunk_helpers_assign_ids_and_upsert():
    chunks = [
        {"document_id": "doc-1", "chunk_index": 0, "content": "A", "token_count": 1},
        {"document_id": "doc-1", "chunk_index": 1, "content": "B", "token_count": 1},
    ]
    fake = FakeSupabaseClient(initial_data={"document_chunks": []})
    db = DatabaseService(client=fake)

    created = db.create_chunks(chunks)
    assert len(created) == 2
    assert all(chunk["id"] for chunk in created)

    stored = db.get_chunks_by_document("doc-1")
    assert [chunk["chunk_index"] for chunk in stored] == [0, 1]

    assert db.delete_chunks_by_document("doc-1") is True
    assert db.get_chunks_by_document("doc-1") == []


def test_document_chunks_short_circuits_on_empty_input():
    mock_client, _ = _make_mock_client(data=[])
    db = DatabaseService(client=mock_client)
    assert db.create_chunks([]) == []
    mock_client.table.assert_not_called()


def test_course_groups_and_chunks_present_on_facade():
    for name in (
        "get_course_groups",
        "get_course_group_by_id",
        "get_course_group_by_syllabus_hash",
        "create_course_group",
        "update_course_group",
        "delete_course_group",
        "get_chunks_by_document",
        "create_chunks",
        "delete_chunks_by_document",
        "get_document_by_content_hash",
    ):
        assert hasattr(DatabaseService, name), name
