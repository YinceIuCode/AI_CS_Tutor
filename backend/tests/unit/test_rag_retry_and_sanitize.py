import asyncio
import json
import math
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi import BackgroundTasks

API_DIR = Path(__file__).resolve().parents[1]
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from modules.lecture.groups import retry_group_document
from services.database import DatabaseService
from services.database.chunks import sanitize_postgres_text, validate_embedding_vector
from services.rag.document_gatekeeper import GatekeeperResult
from services.rag.ingestion import cache_document_bytes, chunk_pages


def test_sanitize_postgres_text_removes_null_bytes_controls_and_surrogates():
    dirty = "Hello\x00World\x07\x1f\ud800\udfff\nLine 2\tOK"
    cleaned = sanitize_postgres_text(dirty)
    assert "\x00" not in cleaned
    assert "\x07" not in cleaned
    assert "\x1f" not in cleaned
    assert cleaned == "HelloWorld\nLine 2\tOK"
    cleaned.encode("utf-8")


def test_chunk_pages_sanitizes_and_reindexes_sequentially():
    pages = [
        (1, "\x00\x01\x02   "),
        (2, "AVL\x00Tree \ud800rotation"),
        (3, "Heap\x00Sort"),
    ]
    chunks = chunk_pages(pages, file_hash="hash_abc")
    assert len(chunks) == 2
    assert [c["chunk_index"] for c in chunks] == [0, 1]
    assert all("\x00" not in c["content"] for c in chunks)
    assert chunks[0]["content"] == "AVLTree rotation"
    assert chunks[1]["content"] == "HeapSort"


def test_upsert_document_chunks_sanitizes_dedups_and_validates_vectors():
    captured_payloads: list[dict] = []

    def fake_upsert_many(_action, _table, payloads, on_conflict=""):
        captured_payloads.extend(payloads)
        return payloads

    raw_chunks = [
        {
            "file_hash": "h1",
            "chunk_index": 0,
            "content": "First\x00chunk\ud800",
            "title": "Week\x003",
            "metadata": {"source": "HDBT\x00_W3.pdf", "tags": ["ok", "bad\x00tag"]},
            "embedding": [0.1, 0.2, 0.3],
        },
        {
            "file_hash": "h1",
            "chunk_index": 0,
            "content": "Updated\x00chunk",
            "title": "Week\x003",
            "metadata": {"source": "HDBT\x00_W3.pdf"},
            "embedding": [0.4, 0.5, 0.6],
        },
        {
            "file_hash": "h1",
            "chunk_index": 1,
            "content": "\x00   ",
            "embedding": [0.1, 0.2, 0.3],
        },
    ]

    with patch.object(DatabaseService, "_upsert_many", side_effect=fake_upsert_many):
        result = DatabaseService.upsert_document_chunks(raw_chunks)

    assert len(result) == 1
    assert len(captured_payloads) == 1
    row = captured_payloads[0]
    assert row["content"] == "Updatedchunk"
    assert row["title"] == "Week3"
    assert row["metadata"]["source"] == "HDBT_W3.pdf"
    assert row["embedding"] == [0.4, 0.5, 0.6]


def test_validate_embedding_vector_rejects_nan_inf_and_dim_mismatch():
    with pytest.raises(ValueError):
        validate_embedding_vector([0.1, math.nan, 0.3])
    with pytest.raises(ValueError):
        validate_embedding_vector([0.1, math.inf, 0.3])
    with pytest.raises(ValueError):
        validate_embedding_vector([0.1, 0.2], expected_dim=3)


def test_retry_document_updates_in_place_without_creating_new_document():
    docs_store = {
        "doc-1": {
            "id": "doc-1",
            "group_id": "grp-1",
            "user_id": "user-1",
            "name": "HDBT_W3.pdf",
            "role": "lecture",
            "file_hash": "old_hash",
            "file_size": "12 KB",
            "page_count": 0,
            "chunks_count": 0,
            "status": "error",
            "pinned_node_ids": [],
        }
    }
    created_calls: list[dict] = []
    deleted_hashes: list[str] = []
    scheduled_jobs: list[tuple] = []

    def fake_update_doc(doc_id, data):
        docs_store[doc_id].update(data)
        return dict(docs_store[doc_id])

    cache_document_bytes("doc-1", b"%PDF-1.4 sample content")

    fake_db = MagicMock()
    fake_db.get_group_by_id.return_value = {"id": "grp-1", "user_id": "user-1"}
    fake_db.get_document_by_id.side_effect = lambda d: docs_store.get(d)
    fake_db.create_document.side_effect = lambda d: created_calls.append(d)
    fake_db.update_document.side_effect = fake_update_doc
    fake_db.delete_chunks_by_file_hash.side_effect = lambda h: deleted_hashes.append(h) or True

    bg_tasks = BackgroundTasks()
    with (
        patch("modules.lecture.groups.DatabaseService", fake_db),
        patch(
            "modules.lecture.groups.extract_pdf_pages",
            return_value=([(1, "Data structures lecture notes " * 20)], 1),
        ),
        patch(
            "modules.lecture.groups.validate_academic_document",
            return_value=GatekeeperResult(True, None, "lecture_slide", 0.95, "ok"),
        ),
        patch(
            "modules.lecture.groups.process_uploaded_pdf_background",
            side_effect=lambda *args: scheduled_jobs.append(args),
        ),
    ):
        res = asyncio.run(
            retry_group_document(
                group_id="grp-1",
                doc_id="doc-1",
                background_tasks=bg_tasks,
                file=None,
                current_user={"id": "user-1", "email": "u@test.dev"},
            )
        )
        for task in bg_tasks.tasks:
            task.func(*task.args, **task.kwargs)

    assert res.status_code == 200
    body = json.loads(res.body.decode("utf-8"))
    doc = body.get("document") or body.get("data", {}).get("document")
    assert doc["id"] == "doc-1"
    assert doc["status"] == "indexing"
    assert len(docs_store) == 1
    assert len(created_calls) == 0
    assert "old_hash" in deleted_hashes
    assert len(scheduled_jobs) == 1
    assert scheduled_jobs[0][0] == "doc-1"
    assert scheduled_jobs[0][5] is True
