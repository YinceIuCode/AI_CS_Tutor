import hashlib
import logging
import re
import threading
from typing import Any

import httpx

from modules.common.config import EMBEDDING_MODEL, EMBEDDING_NUM_GPU, LLM_BASE_URL
from services.database import DatabaseService

logger = logging.getLogger(__name__)

CHUNK_TARGET_SIZE = 700
CHUNK_OVERLAP = 100
EMBED_BATCH_SIZE = 4
UPSERT_BATCH_SIZE = 50
OLLAMA_KEEP_ALIVE = "5s"

_PROGRESS_LOCK = threading.Lock()
_INGESTION_LOCK = threading.Lock()
_INGESTION_PROGRESS: dict[str, dict[str, Any]] = {}
_DOCUMENT_TEXT_CACHE: dict[str, str] = {}


def cache_document_text(file_hash: str, text: str) -> None:
    if not file_hash or not text:
        return
    with _PROGRESS_LOCK:
        _DOCUMENT_TEXT_CACHE[file_hash] = text[:8000]


def get_cached_document_text(file_hash: str) -> str | None:
    if not file_hash:
        return None
    with _PROGRESS_LOCK:
        return _DOCUMENT_TEXT_CACHE.get(file_hash)


def set_ingestion_progress(
    doc_id: str,
    stage: str,
    processed_chunks: int = 0,
    total_chunks: int = 0,
    error_message: str | None = None,
) -> None:
    with _PROGRESS_LOCK:
        _INGESTION_PROGRESS[doc_id] = {
            "stage": stage,
            "processed_chunks": processed_chunks,
            "total_chunks": total_chunks,
            "error_message": error_message,
        }


def get_ingestion_progress(doc_id: str) -> dict[str, Any] | None:
    with _PROGRESS_LOCK:
        entry = _INGESTION_PROGRESS.get(doc_id)
        return dict(entry) if entry else None


def clear_ingestion_progress(doc_id: str) -> None:
    with _PROGRESS_LOCK:
        _INGESTION_PROGRESS.pop(doc_id, None)


def compute_file_hash(file_bytes: bytes) -> str:
    return hashlib.sha256(file_bytes).hexdigest()


def _resolve_ollama_base_url() -> str:
    base = (LLM_BASE_URL or "http://localhost:11434/v1").rstrip("/")
    if base.endswith("/v1"):
        return base[:-3]
    return base


def _build_ollama_options() -> dict[str, Any] | None:
    if EMBEDDING_NUM_GPU is not None:
        return {"num_gpu": EMBEDDING_NUM_GPU}
    return None


def extract_pdf_pages(file_bytes: bytes) -> tuple[list[tuple[int, str]], int]:
    import fitz

    pages: list[tuple[int, str]] = []
    with fitz.open(stream=file_bytes, filetype="pdf") as doc:
        page_count = len(doc)
        for idx in range(page_count):
            raw_text = doc[idx].get_text("text") or ""
            cleaned = re.sub(r"\s+", " ", raw_text).strip()
            if cleaned:
                pages.append((idx + 1, cleaned))
    return pages, page_count


def chunk_pages(
    pages: list[tuple[int, str]],
    file_hash: str,
    chunk_size: int = CHUNK_TARGET_SIZE,
    overlap: int = CHUNK_OVERLAP,
) -> list[dict[str, Any]]:
    chunks: list[dict[str, Any]] = []
    chunk_index = 0
    step = max(1, chunk_size - overlap)

    for page_number, text in pages:
        if len(text) <= chunk_size:
            chunks.append(
                {
                    "file_hash": file_hash,
                    "page_number": page_number,
                    "chunk_index": chunk_index,
                    "content": text,
                    "content_length": len(text),
                }
            )
            chunk_index += 1
            continue

        start = 0
        text_len = len(text)
        while start < text_len:
            end = min(start + chunk_size, text_len)
            segment = text[start:end].strip()
            if segment:
                chunks.append(
                    {
                        "file_hash": file_hash,
                        "page_number": page_number,
                        "chunk_index": chunk_index,
                        "content": segment,
                        "content_length": len(segment),
                    }
                )
                chunk_index += 1
            if end >= text_len:
                break
            start += step

    return chunks


def _embed_single_fallback(
    client: httpx.Client,
    ollama_base: str,
    model: str,
    text: str,
    options: dict[str, Any] | None,
) -> list[float]:
    payload: dict[str, Any] = {
        "model": model,
        "prompt": text,
        "keep_alive": OLLAMA_KEEP_ALIVE,
    }
    if options:
        payload["options"] = options

    resp = client.post(f"{ollama_base}/api/embeddings", json=payload)
    resp.raise_for_status()
    data = resp.json()
    embedding = data.get("embedding")
    if not isinstance(embedding, list) or not embedding:
        raise RuntimeError("Ollama returned an empty embedding vector.")
    return embedding


def embed_batch(texts: list[str], timeout: float = 90.0) -> list[list[float]]:
    if not texts:
        return []

    ollama_base = _resolve_ollama_base_url()
    model = EMBEDDING_MODEL or "bge-m3"
    options = _build_ollama_options()

    payload: dict[str, Any] = {
        "model": model,
        "input": texts,
        "keep_alive": OLLAMA_KEEP_ALIVE,
    }
    if options:
        payload["options"] = options

    with httpx.Client(timeout=timeout) as client:
        try:
            resp = client.post(f"{ollama_base}/api/embed", json=payload)
            if resp.status_code == 200:
                data = resp.json()
                embeddings = data.get("embeddings")
                if (
                    isinstance(embeddings, list)
                    and len(embeddings) == len(texts)
                    and all(isinstance(v, list) and len(v) > 0 for v in embeddings)
                ):
                    return embeddings
        except httpx.HTTPError:
            logger.warning("Batch /api/embed failed, falling back to /api/embeddings")

        return [
            _embed_single_fallback(client, ollama_base, model, text, options)
            for text in texts
        ]


def embed_text_cpu(text: str, timeout: float = 60.0) -> list[float]:
    vectors = embed_batch([text], timeout=timeout)
    return vectors[0]


def process_uploaded_pdf_background(
    doc_id: str,
    file_bytes: bytes,
    file_hash: str,
    role: str,
    group_id: str | None = None,
) -> None:
    set_ingestion_progress(doc_id, stage="queued", processed_chunks=0, total_chunks=0)
    with _INGESTION_LOCK:
        set_ingestion_progress(doc_id, stage="extracting", processed_chunks=0, total_chunks=0)
        try:
            pages, page_count = extract_pdf_pages(file_bytes)
            full_text = "\n".join(f"(Page {p}) {txt}" for p, txt in pages)
            if full_text:
                cache_document_text(file_hash, full_text)

            if role == "syllabus":
                DatabaseService.update_document(
                    doc_id,
                    {
                        "status": "indexed",
                        "page_count": page_count,
                        "chunks_count": 0,
                    },
                )
                set_ingestion_progress(doc_id, stage="done", processed_chunks=0, total_chunks=0)
                return

            cached_count = DatabaseService.has_chunks_for_hash(file_hash)
            if cached_count > 0:
                DatabaseService.update_document(
                    doc_id,
                    {
                        "status": "cached",
                        "page_count": page_count,
                        "chunks_count": cached_count,
                    },
                )
                set_ingestion_progress(
                    doc_id,
                    stage="done",
                    processed_chunks=cached_count,
                    total_chunks=cached_count,
                )
                if group_id:
                    from services.rag.roadmap_pipeline import refresh_ungrounded_nodes_for_group

                    refresh_ungrounded_nodes_for_group(group_id)
                return

            chunks = chunk_pages(pages, file_hash=file_hash)
            total_chunks = len(chunks)
            set_ingestion_progress(
                doc_id,
                stage="embedding",
                processed_chunks=0,
                total_chunks=total_chunks,
            )

            embedded_rows: list[dict[str, Any]] = []
            for start in range(0, total_chunks, EMBED_BATCH_SIZE):
                batch_chunks = chunks[start : start + EMBED_BATCH_SIZE]
                vectors = embed_batch([c["content"] for c in batch_chunks])
                for chunk, vector in zip(batch_chunks, vectors):
                    embedded_rows.append({**chunk, "embedding": vector})
                set_ingestion_progress(
                    doc_id,
                    stage="embedding",
                    processed_chunks=len(embedded_rows),
                    total_chunks=total_chunks,
                )

            set_ingestion_progress(
                doc_id,
                stage="saving",
                processed_chunks=total_chunks,
                total_chunks=total_chunks,
            )

            for i in range(0, len(embedded_rows), UPSERT_BATCH_SIZE):
                batch = embedded_rows[i : i + UPSERT_BATCH_SIZE]
                DatabaseService.upsert_document_chunks(batch)

            DatabaseService.update_document(
                doc_id,
                {
                    "status": "indexed",
                    "page_count": page_count,
                    "chunks_count": len(embedded_rows),
                },
            )
            set_ingestion_progress(
                doc_id,
                stage="done",
                processed_chunks=len(embedded_rows),
                total_chunks=total_chunks,
            )
            if group_id:
                from services.rag.roadmap_pipeline import refresh_ungrounded_nodes_for_group

                refresh_ungrounded_nodes_for_group(group_id)
        except Exception as exc:
            logger.exception("PDF background ingestion failed for doc_id=%s", doc_id)
            short_error = str(exc).strip()[:160] or "Embedding failed"
            set_ingestion_progress(
                doc_id,
                stage="error",
                processed_chunks=0,
                total_chunks=0,
                error_message=short_error,
            )
            try:
                DatabaseService.update_document(doc_id, {"status": "error"})
            except Exception:
                logger.exception("Failed to mark doc_id=%s as error", doc_id)
