import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

API_DIR = Path(__file__).resolve().parents[1]
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from services.database import DatabaseService
from services.rag.document_gatekeeper import GatekeeperResult
from services.rag.ingestion import (
    compute_content_hash,
    normalize_chunk_text,
    process_uploaded_pdf_background,
)


def test_normalize_and_compute_content_hash():
    a = "  AVL   Tree\n\tRotation\x00  "
    b = "avl tree rotation"
    c = "red black tree rotation"

    assert normalize_chunk_text(a) == "avl tree rotation"
    assert compute_content_hash(a) == compute_content_hash(b)
    assert compute_content_hash(a) != compute_content_hash(c)


def test_delta_embedding_reuses_hits_embeds_only_miss_and_unloads_vram(monkeypatch):
    monkeypatch.setenv("EMBEDDING_BASE_URL", "http://localhost:11434/v1")
    pages = [
        (1, "Chunk One AVL Tree"),
        (2, "Chunk Two Heap Sort"),
        (3, "Chunk Three Brand New Content"),
    ]
    h1 = compute_content_hash(pages[0][1])
    h2 = compute_content_hash(pages[1][1])
    h3 = compute_content_hash(pages[2][1])

    vec1 = [0.1, 0.2, 0.3]
    vec2 = [0.4, 0.5, 0.6]
    vec3 = [0.7, 0.8, 0.9]

    upserted_rows: list[dict] = []
    embed_calls: list[list[str]] = []

    fake_db = MagicMock()
    fake_db.has_chunks_for_hash.return_value = 0
    fake_db.get_embeddings_by_content_hashes.return_value = {
        h1: vec1,
        h2: vec2,
    }
    fake_db.upsert_document_chunks.side_effect = lambda batch: upserted_rows.extend(batch) or batch

    def fake_embed_batch(texts):
        embed_calls.append(list(texts))
        return [vec3 for _ in texts]

    with (
        patch("services.rag.ingestion.DatabaseService", fake_db),
        patch("services.rag.ingestion.extract_pdf_pages", return_value=(pages, 3)),
        patch(
            "services.rag.ingestion.validate_academic_document",
            return_value=GatekeeperResult(True, None, "lecture_slide", 0.95, "ok"),
        ),
        patch("services.rag.ingestion.embed_batch", side_effect=fake_embed_batch),
        patch("services.rag.ingestion.unload_embedding_model") as mock_unload,
    ):
        process_uploaded_pdf_background(
            doc_id="doc-delta-1",
            file_bytes=b"%PDF-1.4 fake",
            file_hash="file-hash-delta-1",
            role="lecture",
            file_name="Week3.pdf",
        )

    assert len(embed_calls) == 1
    assert embed_calls[0] == ["Chunk Three Brand New Content"]
    assert len(upserted_rows) == 3
    assert [r["content_hash"] for r in upserted_rows] == [h1, h2, h3]
    assert [r["embedding"] for r in upserted_rows] == [vec1, vec2, vec3]
    mock_unload.assert_called_once()


def test_delta_embedding_100_percent_cache_hit_skips_ollama_and_unload():
    pages = [
        (1, "Intro to Graphs"),
        (2, "BFS Traversal"),
        (3, "DFS Traversal"),
    ]
    cached_map = {
        compute_content_hash(pages[0][1]): [0.1, 0.2],
        compute_content_hash(pages[1][1]): [0.3, 0.4],
        compute_content_hash(pages[2][1]): [0.5, 0.6],
    }

    upserted_rows: list[dict] = []
    fake_db = MagicMock()
    fake_db.has_chunks_for_hash.return_value = 0
    fake_db.get_embeddings_by_content_hashes.return_value = cached_map
    fake_db.upsert_document_chunks.side_effect = lambda batch: upserted_rows.extend(batch) or batch

    with (
        patch("services.rag.ingestion.DatabaseService", fake_db),
        patch("services.rag.ingestion.extract_pdf_pages", return_value=(pages, 3)),
        patch(
            "services.rag.ingestion.validate_academic_document",
            return_value=GatekeeperResult(True, None, "lecture_slide", 0.95, "ok"),
        ),
        patch("services.rag.ingestion.embed_batch") as mock_embed,
        patch("services.rag.ingestion.unload_embedding_model") as mock_unload,
    ):
        process_uploaded_pdf_background(
            doc_id="doc-delta-hit",
            file_bytes=b"%PDF-1.4 fake",
            file_hash="file-hash-delta-hit",
            role="lecture",
            file_name="Graphs.pdf",
        )

    mock_embed.assert_not_called()
    mock_unload.assert_not_called()
    assert len(upserted_rows) == 3
    assert all(r["content_hash"] in cached_map for r in upserted_rows)


def test_get_embeddings_by_content_hashes_batches_over_100_hashes():
    hashes = [f"hash_{i}" for i in range(125)]
    query_calls: list[int] = []

    def fake_get_many(_action, _query_fn):
        query_calls.append(1)
        if len(query_calls) == 1:
            return [{"content_hash": "hash_0", "embedding": [0.1, 0.2]}]
        return [{"content_hash": "hash_120", "embedding": "[0.3, 0.4]"}]

    with patch.object(DatabaseService, "_get_many", side_effect=fake_get_many):
        found = DatabaseService.get_embeddings_by_content_hashes(hashes)

    assert len(query_calls) == 2
    assert found == {"hash_0": [0.1, 0.2], "hash_120": [0.3, 0.4]}
