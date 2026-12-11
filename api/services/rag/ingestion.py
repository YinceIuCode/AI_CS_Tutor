import asyncio
import hashlib
import logging
import os
import re
import threading
import time
import weakref
from typing import Any, Literal

import httpx
from fastapi import HTTPException

from modules.common.config import (
    EMBEDDING_API_KEY,
    EMBEDDING_BASE_URL,
    EMBEDDING_BATCH_SIZE,
    EMBEDDING_DIMENSIONS,
    EMBEDDING_MODEL,
    EMBEDDING_NUM_GPU,
    LLM_BASE_URL,
    is_local_ollama,
)
from services.database import DatabaseService
from services.database.chunks import sanitize_postgres_text, validate_embedding_vector
from services.rag.document_gatekeeper import validate_academic_document

logger = logging.getLogger(__name__)

CHUNK_TARGET_SIZE = 700
CHUNK_OVERLAP = 100
EMBED_BATCH_SIZE = EMBEDDING_BATCH_SIZE
UPSERT_BATCH_SIZE = 20
OLLAMA_KEEP_ALIVE = "5s"
MAX_CACHED_PDF_BYTES_ENTRIES = 16
EMBED_MAX_RETRIES = 3

_PROGRESS_LOCK = threading.Lock()
_INGESTION_LOCK = threading.Lock()
_SYNC_EMBED_SEMAPHORE = threading.Semaphore(2)
_LOOP_EMBED_SEMAPHORES: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore]" = (
    weakref.WeakKeyDictionary()
)
_INGESTION_PROGRESS: dict[str, dict[str, Any]] = {}
_DOCUMENT_TEXT_CACHE: dict[str, str] = {}
_DOCUMENT_BYTES_CACHE: dict[str, bytes] = {}


def _get_embed_async_semaphore() -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    sem = _LOOP_EMBED_SEMAPHORES.get(loop)
    if sem is None:
        sem = asyncio.Semaphore(2)
        _LOOP_EMBED_SEMAPHORES[loop] = sem
    return sem


def _get_embedding_runtime() -> dict[str, Any]:
    base_url = (
        os.getenv("EMBEDDING_BASE_URL", "").strip()
        or os.getenv("OLLAMA_BASE_URL", "").strip()
        or EMBEDDING_BASE_URL
        or os.getenv("LLM_BASE_URL", "").strip()
        or LLM_BASE_URL
        or "http://localhost:11434/v1"
    ).rstrip("/")
    api_key = os.getenv("EMBEDDING_API_KEY", "").strip() or EMBEDDING_API_KEY or "ollama"
    model = os.getenv("EMBEDDING_MODEL", "").strip() or EMBEDDING_MODEL or "bge-m3"
    raw_dims = os.getenv("EMBEDDING_DIMENSIONS", "").strip()
    dimensions = int(raw_dims) if raw_dims.isdigit() and int(raw_dims) > 0 else EMBEDDING_DIMENSIONS
    raw_batch = (
        os.getenv("EMBEDDING_BATCH_SIZE", "").strip()
        or os.getenv("EMBED_BATCH_SIZE", "").strip()
    )
    batch_size = int(raw_batch) if raw_batch.isdigit() and int(raw_batch) > 0 else EMBEDDING_BATCH_SIZE
    return {
        "base_url": base_url,
        "api_key": api_key,
        "model": model,
        "dimensions": dimensions,
        "batch_size": max(1, batch_size),
        "is_local": is_local_ollama(base_url),
    }


def _normalize_embeddings_url(base_url: str) -> str:
    cleaned = base_url.rstrip("/")
    if cleaned.lower().endswith("/embeddings"):
        return cleaned
    return f"{cleaned}/embeddings"


def _parse_openai_embeddings(data: dict[str, Any], expected_count: int) -> list[list[float]]:
    items = data.get("data")
    if not isinstance(items, list) or len(items) != expected_count:
        raise RuntimeError("OpenAI-compatible embedding endpoint returned unexpected item count.")
    ordered = sorted(enumerate(items), key=lambda pair: pair[1].get("index", pair[0]))
    vectors = [item.get("embedding") for _, item in ordered]
    if not all(isinstance(v, list) and len(v) > 0 for v in vectors):
        raise RuntimeError("OpenAI-compatible embedding endpoint returned empty vector.")
    return vectors


def cache_document_bytes(doc_id: str, file_bytes: bytes) -> None:
    if not doc_id or not file_bytes:
        return
    with _PROGRESS_LOCK:
        if len(_DOCUMENT_BYTES_CACHE) >= MAX_CACHED_PDF_BYTES_ENTRIES and doc_id not in _DOCUMENT_BYTES_CACHE:
            oldest_key = next(iter(_DOCUMENT_BYTES_CACHE))
            _DOCUMENT_BYTES_CACHE.pop(oldest_key, None)
        _DOCUMENT_BYTES_CACHE[doc_id] = file_bytes


def get_cached_document_bytes(doc_id: str) -> bytes | None:
    if not doc_id:
        return None
    with _PROGRESS_LOCK:
        return _DOCUMENT_BYTES_CACHE.get(doc_id)


def clear_cached_document_bytes(doc_id: str) -> None:
    with _PROGRESS_LOCK:
        _DOCUMENT_BYTES_CACHE.pop(doc_id, None)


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


def normalize_chunk_text(text: str) -> str:
    cleaned = sanitize_postgres_text(text or "")
    return re.sub(r"\s+", " ", cleaned).strip().lower()


def compute_content_hash(text: str) -> str:
    return hashlib.sha256(normalize_chunk_text(text).encode("utf-8")).hexdigest()


def _resolve_ollama_base_url() -> str:
    base = _get_embedding_runtime()["base_url"]
    if base.endswith("/v1"):
        return base[:-3]
    return base


def _build_ollama_options() -> dict[str, Any] | None:
    if EMBEDDING_NUM_GPU is not None:
        return {"num_gpu": EMBEDDING_NUM_GPU}
    return None


def unload_embedding_model(timeout: float = 15.0) -> None:
    cfg = _get_embedding_runtime()
    if not cfg["is_local"]:
        return
    ollama_base = _resolve_ollama_base_url()
    model = cfg["model"]
    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(
                f"{ollama_base}/api/embed",
                json={"model": model, "input": "", "keep_alive": 0},
            )
            if resp.status_code >= 400:
                client.post(
                    f"{ollama_base}/api/embeddings",
                    json={"model": model, "prompt": "", "keep_alive": 0},
                )
    except Exception:
        logger.warning("Failed to unload embedding model=%s from VRAM", model)


def extract_pdf_pages(file_bytes: bytes) -> tuple[list[tuple[int, str]], int]:
    import fitz

    pages: list[tuple[int, str]] = []
    with fitz.open(stream=file_bytes, filetype="pdf") as doc:
        page_count = len(doc)
        for idx in range(page_count):
            raw_text = sanitize_postgres_text(doc[idx].get_text("text") or "")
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

    for page_number, raw_text in pages:
        text = sanitize_postgres_text(raw_text).strip()
        if not text:
            continue
        if len(text) <= chunk_size:
            chunks.append(
                {
                    "file_hash": file_hash,
                    "page_number": page_number,
                    "chunk_index": chunk_index,
                    "content": text,
                    "content_length": len(text),
                    "content_hash": compute_content_hash(text),
                }
            )
            chunk_index += 1
            continue

        start = 0
        text_len = len(text)
        while start < text_len:
            end = min(start + chunk_size, text_len)
            segment = sanitize_postgres_text(text[start:end]).strip()
            if segment:
                chunks.append(
                    {
                        "file_hash": file_hash,
                        "page_number": page_number,
                        "chunk_index": chunk_index,
                        "content": segment,
                        "content_length": len(segment),
                        "content_hash": compute_content_hash(segment),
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


_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_MAX_REMOTE_EMBED_BATCH_SIZE = 32
_MAX_EMBED_TEXT_CHARS = 8000


def _sanitize_embed_text(text: Any) -> str:
    cleaned = sanitize_postgres_text(str(text or ""))
    cleaned = _CONTROL_CHARS_RE.sub(" ", cleaned)
    cleaned = cleaned.encode("utf-8", errors="ignore").decode("utf-8", errors="ignore")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if len(cleaned) > _MAX_EMBED_TEXT_CHARS:
        cleaned = cleaned[:_MAX_EMBED_TEXT_CHARS].strip()
    return cleaned


def _build_remote_embed_payload(
    texts: list[str],
    cfg: dict[str, Any],
    endpoint: str,
    input_type: Literal["passage", "query"],
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "model": cfg["model"],
        "input": texts,
        "dimensions": cfg["dimensions"],
        "input_type": input_type,
    }
    if "integrate.api.nvidia.com" in endpoint.lower():
        payload["truncate"] = "END"
    return payload


def _is_retryable_status(status_code: int) -> bool:
    return status_code == 429 or status_code >= 500


def _embed_batch_openai_sync(
    texts: list[str],
    cfg: dict[str, Any],
    input_type: Literal["passage", "query"],
    timeout: float,
) -> list[list[float] | None]:
    if not texts:
        return []

    sanitized_all = [_sanitize_embed_text(t) or " " for t in texts]
    if len(sanitized_all) > _MAX_REMOTE_EMBED_BATCH_SIZE:
        merged: list[list[float] | None] = []
        for start in range(0, len(sanitized_all), _MAX_REMOTE_EMBED_BATCH_SIZE):
            merged.extend(
                _embed_batch_openai_sync(
                    sanitized_all[start : start + _MAX_REMOTE_EMBED_BATCH_SIZE],
                    cfg,
                    input_type=input_type,
                    timeout=timeout,
                )
            )
        return merged

    endpoint = _normalize_embeddings_url(cfg["base_url"])
    headers = {
        "Authorization": f"Bearer {cfg['api_key']}",
        "Content-Type": "application/json",
    }
    payload = _build_remote_embed_payload(sanitized_all, cfg, endpoint, input_type)

    last_exc: Exception | None = None
    rejected_422_body: str | None = None
    with _SYNC_EMBED_SEMAPHORE:
        with httpx.Client(timeout=timeout) as client:
            for attempt in range(EMBED_MAX_RETRIES):
                try:
                    resp = client.post(endpoint, headers=headers, json=payload)
                    if _is_retryable_status(resp.status_code) and attempt < EMBED_MAX_RETRIES - 1:
                        time.sleep(min(2**attempt, 8))
                        continue
                    if resp.status_code == 422:
                        rejected_422_body = resp.text[:500]
                        if len(sanitized_all) > 1:
                            logger.warning(
                                "Embedding API returned 422 for batch=%d; binary-splitting to isolate rejected chunk(s). body=%s",
                                len(sanitized_all),
                                rejected_422_body,
                            )
                        break
                    if resp.is_error:
                        logger.error(
                            "Embedding API error (sync) status=%s endpoint=%s batch=%d body=%s",
                            resp.status_code,
                            endpoint,
                            len(sanitized_all),
                            resp.text[:1000],
                        )
                    resp.raise_for_status()
                    return _parse_openai_embeddings(resp.json(), len(sanitized_all))
                except httpx.HTTPStatusError as exc:
                    last_exc = exc
                    if _is_retryable_status(exc.response.status_code) and attempt < EMBED_MAX_RETRIES - 1:
                        time.sleep(min(2**attempt, 8))
                        continue
                    raise
                except httpx.TransportError as exc:
                    last_exc = exc
                    if attempt < EMBED_MAX_RETRIES - 1:
                        time.sleep(min(2**attempt, 8))
                        continue
                    raise

    if rejected_422_body is not None:
        if len(sanitized_all) > 1:
            mid = len(sanitized_all) // 2
            left = _embed_batch_openai_sync(
                sanitized_all[:mid], cfg, input_type=input_type, timeout=timeout
            )
            right = _embed_batch_openai_sync(
                sanitized_all[mid:], cfg, input_type=input_type, timeout=timeout
            )
            return left + right
        logger.warning(
            "Skipping chunk rejected by embedding API (HTTP 422): preview=%r body=%s",
            sanitized_all[0][:80],
            rejected_422_body,
        )
        return [None]

    if last_exc:
        raise last_exc
    raise RuntimeError("Embedding request failed.")


async def aembed_batch(
    texts: list[str],
    timeout: float = 90.0,
    input_type: Literal["passage", "query"] = "passage",
) -> list[list[float] | None]:
    if not texts:
        return []

    cfg = _get_embedding_runtime()
    if cfg["is_local"]:
        return await asyncio.to_thread(embed_batch, texts, timeout, input_type)

    sanitized_all = [_sanitize_embed_text(t) or " " for t in texts]
    if len(sanitized_all) > _MAX_REMOTE_EMBED_BATCH_SIZE:
        merged: list[list[float] | None] = []
        for start in range(0, len(sanitized_all), _MAX_REMOTE_EMBED_BATCH_SIZE):
            merged.extend(
                await aembed_batch(
                    sanitized_all[start : start + _MAX_REMOTE_EMBED_BATCH_SIZE],
                    timeout=timeout,
                    input_type=input_type,
                )
            )
        return merged

    endpoint = _normalize_embeddings_url(cfg["base_url"])
    headers = {
        "Authorization": f"Bearer {cfg['api_key']}",
        "Content-Type": "application/json",
    }
    payload = _build_remote_embed_payload(sanitized_all, cfg, endpoint, input_type)

    last_exc: Exception | None = None
    rejected_422_body: str | None = None
    async with _get_embed_async_semaphore():
        async with httpx.AsyncClient(timeout=timeout) as client:
            for attempt in range(EMBED_MAX_RETRIES):
                try:
                    resp = await client.post(endpoint, headers=headers, json=payload)
                    if _is_retryable_status(resp.status_code) and attempt < EMBED_MAX_RETRIES - 1:
                        await asyncio.sleep(min(2**attempt, 8))
                        continue
                    if resp.status_code == 422:
                        rejected_422_body = resp.text[:500]
                        if len(sanitized_all) > 1:
                            logger.warning(
                                "Embedding API (async) returned 422 for batch=%d; binary-splitting to isolate rejected chunk(s). body=%s",
                                len(sanitized_all),
                                rejected_422_body,
                            )
                        break
                    if resp.is_error:
                        logger.error(
                            "Embedding API error (async) status=%s endpoint=%s batch=%d body=%s",
                            resp.status_code,
                            endpoint,
                            len(sanitized_all),
                            resp.text[:1000],
                        )
                    resp.raise_for_status()
                    return _parse_openai_embeddings(resp.json(), len(sanitized_all))
                except httpx.HTTPStatusError as exc:
                    last_exc = exc
                    if _is_retryable_status(exc.response.status_code) and attempt < EMBED_MAX_RETRIES - 1:
                        await asyncio.sleep(min(2**attempt, 8))
                        continue
                    raise
                except httpx.TransportError as exc:
                    last_exc = exc
                    if attempt < EMBED_MAX_RETRIES - 1:
                        await asyncio.sleep(min(2**attempt, 8))
                        continue
                    raise

    if rejected_422_body is not None:
        if len(sanitized_all) > 1:
            mid = len(sanitized_all) // 2
            left = await aembed_batch(
                sanitized_all[:mid], timeout=timeout, input_type=input_type
            )
            right = await aembed_batch(
                sanitized_all[mid:], timeout=timeout, input_type=input_type
            )
            return left + right
        logger.warning(
            "Skipping chunk rejected by embedding API (async HTTP 422): preview=%r body=%s",
            sanitized_all[0][:80],
            rejected_422_body,
        )
        return [None]

    if last_exc:
        raise last_exc
    raise RuntimeError("Async embedding request failed.")


def embed_batch(
    texts: list[str],
    timeout: float = 90.0,
    input_type: Literal["passage", "query"] = "passage",
) -> list[list[float] | None]:
    if not texts:
        return []

    cfg = _get_embedding_runtime()
    if not cfg["is_local"]:
        return _embed_batch_openai_sync(texts, cfg, input_type=input_type, timeout=timeout)

    ollama_base = _resolve_ollama_base_url()
    model = cfg["model"]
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
    vectors = embed_batch([text], timeout=timeout, input_type="query")
    return vectors[0]


def process_uploaded_pdf_background(
    doc_id: str,
    file_bytes: bytes,
    file_hash: str,
    role: str,
    group_id: str | None = None,
    force_reindex: bool = False,
    file_name: str | None = None,
    precomputed_pages: list[tuple[int, str]] | None = None,
    precomputed_page_count: int | None = None,
    precomputed_chunks: list[dict[str, Any]] | None = None,
    skip_gatekeeper: bool = False,
) -> None:
    normalized_role = "syllabus" if str(role or "").strip().lower() == "syllabus" else "lecture"
    cache_document_bytes(doc_id, file_bytes)
    set_ingestion_progress(doc_id, stage="queued", processed_chunks=0, total_chunks=0)
    with _INGESTION_LOCK:
        set_ingestion_progress(doc_id, stage="extracting", processed_chunks=0, total_chunks=0)
        did_call_ollama = False
        try:
            if precomputed_pages is not None:
                pages = precomputed_pages
                page_count = (
                    int(precomputed_page_count)
                    if precomputed_page_count is not None
                    else len(pages)
                )
            else:
                pages, page_count = extract_pdf_pages(file_bytes)
            full_text = "\n".join(f"(Page {p}) {txt}" for p, txt in pages)
            chunks = (
                precomputed_chunks
                if precomputed_chunks is not None
                else chunk_pages(pages, file_hash=file_hash)
            )

            if not skip_gatekeeper:
                gate_result = validate_academic_document(
                    filename=file_name or doc_id,
                    text=full_text,
                    chunks=chunks,
                )
                if not gate_result.is_valid:
                    clear_cached_document_bytes(doc_id)
                    set_ingestion_progress(
                        doc_id,
                        stage="error",
                        processed_chunks=0,
                        total_chunks=0,
                        error_message=gate_result.reason_vi,
                    )
                    try:
                        DatabaseService.delete_chunks_by_file_hash(file_hash)
                    except Exception:
                        logger.warning("Failed to clear chunks during gatekeeper rollback hash=%s", file_hash)
                    try:
                        if group_id:
                            DatabaseService.delete_document_in_group(doc_id, group_id)
                        else:
                            DatabaseService.update_document(doc_id, {"status": "error"})
                    except Exception:
                        logger.warning("Failed to rollback document record doc_id=%s", doc_id)
                    raise HTTPException(status_code=422, detail=gate_result.reason_vi)

            if full_text:
                cache_document_text(file_hash, full_text)

            if force_reindex:
                try:
                    DatabaseService.delete_chunks_by_file_hash(file_hash)
                except Exception:
                    logger.warning("Failed to clear partial chunks for hash=%s", file_hash)
            else:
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
                    clear_cached_document_bytes(doc_id)
                    set_ingestion_progress(
                        doc_id,
                        stage="done",
                        processed_chunks=cached_count,
                        total_chunks=cached_count,
                    )
                    logger.info(
                        "[Ingestion] file=%s role=%s cached_chunks=%d",
                        file_name or doc_id,
                        normalized_role,
                        cached_count,
                    )
                    if group_id and normalized_role == "lecture":
                        from services.rag.roadmap_pipeline import refresh_ungrounded_nodes_for_group

                        refresh_ungrounded_nodes_for_group(group_id)
                    return

            total_chunks = len(chunks)
            for chunk in chunks:
                if not chunk.get("content_hash"):
                    chunk["content_hash"] = compute_content_hash(chunk["content"])

            unique_hashes = list(
                dict.fromkeys(c["content_hash"] for c in chunks if c.get("content_hash"))
            )
            cached_vectors = DatabaseService.get_embeddings_by_content_hashes(unique_hashes)

            resolved_vectors: dict[int, list[float]] = {}
            miss_indices: list[int] = []
            expected_dim: int | None = None

            for idx, chunk in enumerate(chunks):
                existing_vec = cached_vectors.get(chunk["content_hash"])
                if existing_vec is not None:
                    validated = validate_embedding_vector(existing_vec, expected_dim=expected_dim)
                    expected_dim = len(validated)
                    resolved_vectors[idx] = validated
                else:
                    miss_indices.append(idx)

            reused_count = len(resolved_vectors)
            embedded_count = 0
            set_ingestion_progress(
                doc_id,
                stage="embedding",
                processed_chunks=reused_count,
                total_chunks=total_chunks,
            )

            embed_cfg = _get_embedding_runtime()
            batch_size = min(
                max(1, int(embed_cfg["batch_size"])),
                _MAX_REMOTE_EMBED_BATCH_SIZE if not embed_cfg["is_local"] else int(embed_cfg["batch_size"]),
            )
            for start in range(0, len(miss_indices), batch_size):
                raw_batch_indices = miss_indices[start : start + batch_size]
                valid_pairs = [
                    (idx, cleaned)
                    for idx in raw_batch_indices
                    if (cleaned := _sanitize_embed_text(chunks[idx].get("content")))
                ]
                if not valid_pairs:
                    continue
                batch_indices = [idx for idx, _ in valid_pairs]
                batch_texts = [text for _, text in valid_pairs]
                did_call_ollama = embed_cfg["is_local"]
                vectors = embed_batch(batch_texts)
                for idx, vector in zip(batch_indices, vectors):
                    if vector is None:
                        continue
                    validated = validate_embedding_vector(vector, expected_dim=expected_dim)
                    expected_dim = len(validated)
                    resolved_vectors[idx] = validated
                    embedded_count += 1
                set_ingestion_progress(
                    doc_id,
                    stage="embedding",
                    processed_chunks=reused_count + embedded_count,
                    total_chunks=total_chunks,
                )

            embedded_rows = [
                {**chunk, "embedding": resolved_vectors[idx]}
                for idx, chunk in enumerate(chunks)
                if idx in resolved_vectors
            ]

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
            clear_cached_document_bytes(doc_id)
            logger.info(
                "[Ingestion] file=%s role=%s total=%d reused=%d embedded=%d",
                file_name or doc_id,
                normalized_role,
                total_chunks,
                reused_count,
                embedded_count,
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
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception(
                "PDF background ingestion failed for doc_id=%s role=%s",
                doc_id,
                normalized_role,
            )
            error_detail = sanitize_postgres_text(str(exc)).strip()[:800] or "Embedding failed"
            set_ingestion_progress(
                doc_id,
                stage="error",
                processed_chunks=0,
                total_chunks=0,
                error_message=error_detail,
            )
            try:
                DatabaseService.update_document(doc_id, {"status": "error"})
            except Exception:
                logger.exception("Failed to mark doc_id=%s as error", doc_id)
        finally:
            if did_call_ollama:
                unload_embedding_model()
