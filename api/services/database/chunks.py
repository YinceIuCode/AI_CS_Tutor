from __future__ import annotations

import json
import math
import re
import time
import uuid
from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod

_INVALID_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
UPSERT_BATCH_SIZE = 30
UPSERT_MAX_RETRIES = 2
CONTENT_HASH_QUERY_BATCH_SIZE = 100


def sanitize_postgres_text(text: str) -> str:
    if not text:
        return ""
    cleaned = text.replace("\x00", "")
    cleaned = _INVALID_CTRL_RE.sub("", cleaned)
    return cleaned.encode("utf-8", errors="ignore").decode("utf-8", errors="ignore")


def sanitize_postgres_value(value: Any) -> Any:
    if isinstance(value, str):
        return sanitize_postgres_text(value)
    if isinstance(value, list):
        return [sanitize_postgres_value(item) for item in value]
    if isinstance(value, dict):
        return {
            sanitize_postgres_text(str(k)): sanitize_postgres_value(v)
            for k, v in value.items()
        }
    return value


def validate_embedding_vector(
    vector: Any,
    expected_dim: int | None = None,
) -> list[float]:
    if isinstance(vector, str):
        raw = vector.strip()
        if raw.startswith("[") and raw.endswith("]"):
            vector = json.loads(raw)
    if not isinstance(vector, list) or not vector:
        raise ValueError("Embedding vector must be a non-empty list.")
    validated: list[float] = []
    for item in vector:
        val = float(item)
        if not math.isfinite(val):
            raise ValueError("Embedding vector contains NaN or Inf values.")
        validated.append(val)
    if expected_dim is not None and len(validated) != expected_dim:
        raise ValueError(
            f"Embedding vector dimension mismatch: expected {expected_dim}, got {len(validated)}."
        )
    return validated


class ChunksMixin(_BaseDatabase):
    @_ClassOrInstanceMethod
    def has_chunks_for_hash(self, file_hash: str) -> int:
        if not file_hash:
            return 0
        rows = self._get_many(
            "has_chunks_for_hash",
            lambda client: client.table("document_chunks")
            .select("id")
            .eq("file_hash", file_hash),
        )
        return len(rows)

    @_ClassOrInstanceMethod
    def delete_chunks_by_file_hash(self, file_hash: str) -> bool:
        if not file_hash:
            return False
        return self._delete_one(
            "delete_chunks_by_file_hash",
            lambda client: client.table("document_chunks")
            .delete()
            .eq("file_hash", file_hash),
        )

    @_ClassOrInstanceMethod
    def get_embeddings_by_content_hashes(
        self,
        hashes: list[str],
    ) -> dict[str, list[float]]:
        unique_hashes = list(dict.fromkeys(h for h in hashes if h))
        if not unique_hashes:
            return {}

        result: dict[str, list[float]] = {}
        for start in range(0, len(unique_hashes), CONTENT_HASH_QUERY_BATCH_SIZE):
            batch = unique_hashes[start : start + CONTENT_HASH_QUERY_BATCH_SIZE]
            rows = self._get_many(
                "get_embeddings_by_content_hashes",
                lambda client, b=batch: client.table("document_chunks")
                .select("content_hash,embedding")
                .in_("content_hash", b)
                .not_.is_("embedding", "null"),
            )
            for row in rows:
                chash = row.get("content_hash")
                emb = row.get("embedding")
                if not chash or chash in result or emb is None:
                    continue
                try:
                    result[str(chash)] = validate_embedding_vector(emb)
                except ValueError:
                    continue
        return result

    @_ClassOrInstanceMethod
    def upsert_document_chunks(
        self,
        chunks: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        if not chunks:
            return []

        deduped: dict[tuple[str, int], dict[str, Any]] = {}
        expected_dim: int | None = None

        for raw_chunk in chunks:
            chunk = dict(raw_chunk)
            if "content" in chunk and isinstance(chunk["content"], str):
                cleaned_content = sanitize_postgres_text(chunk["content"]).strip()
                if not cleaned_content:
                    continue
                chunk["content"] = cleaned_content
                if "content_length" in chunk:
                    chunk["content_length"] = len(cleaned_content)
            if "content_hash" in chunk and isinstance(chunk["content_hash"], str):
                chunk["content_hash"] = sanitize_postgres_text(chunk["content_hash"]).strip()
            if "title" in chunk and isinstance(chunk["title"], str):
                chunk["title"] = sanitize_postgres_text(chunk["title"])
            if "metadata" in chunk and chunk["metadata"] is not None:
                chunk["metadata"] = sanitize_postgres_value(chunk["metadata"])
            if "embedding" in chunk and chunk["embedding"] is not None:
                validated = validate_embedding_vector(
                    chunk["embedding"],
                    expected_dim=expected_dim,
                )
                expected_dim = len(validated)
                chunk["embedding"] = validated

            key_scope = str(chunk.get("file_hash") or chunk.get("document_id") or "")
            chunk_idx = int(chunk.get("chunk_index", 0))
            deduped[(key_scope, chunk_idx)] = chunk

        payloads = list(deduped.values())
        if not payloads:
            return []

        saved_rows: list[dict[str, Any]] = []
        for start in range(0, len(payloads), UPSERT_BATCH_SIZE):
            batch = payloads[start : start + UPSERT_BATCH_SIZE]
            last_exc: Exception | None = None
            for attempt in range(UPSERT_MAX_RETRIES + 1):
                try:
                    rows = self._upsert_many(
                        "upsert_document_chunks",
                        "document_chunks",
                        batch,
                        on_conflict="file_hash,chunk_index",
                    )
                    saved_rows.extend(rows)
                    last_exc = None
                    break
                except Exception as exc:
                    last_exc = exc
                    if attempt < UPSERT_MAX_RETRIES:
                        time.sleep(0.3 * (attempt + 1))
            if last_exc is not None:
                raise last_exc

        return saved_rows

    @_ClassOrInstanceMethod
    def get_chunks_by_file_hashes(
        self,
        file_hashes: list[str],
        limit: int = 30,
    ) -> list[dict[str, Any]]:
        unique_hashes = list(dict.fromkeys(h for h in file_hashes if h))
        if not unique_hashes:
            return []
        return self._get_many(
            "get_chunks_by_file_hashes",
            lambda client: client.table("document_chunks")
            .select("file_hash,page_number,chunk_index,content")
            .in_("file_hash", unique_hashes)
            .order("chunk_index")
            .limit(max(1, int(limit))),
        )

    @_ClassOrInstanceMethod
    def match_group_chunks(
        self,
        group_id: str,
        query_embedding: list[float],
        threshold: float = 0.35,
        match_count: int = 20,
        node_id: str | None = None,
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {
            "p_group_id": group_id,
            "p_query_embedding": query_embedding,
            "p_match_threshold": threshold,
            "p_match_count": match_count,
            "p_node_id": node_id,
        }
        return self._rpc("match_group_chunks", "match_group_chunks", params)


class DocumentChunks(_BaseDatabase):
    @_ClassOrInstanceMethod
    def get_chunks_by_document(self, document_id: str) -> list[dict[str, Any]]:
        return self._get_many(
            "get_chunks_by_document",
            lambda client: (
                client.table("document_chunks")
                .select("*")
                .eq("document_id", document_id)
                .order("chunk_index")
            ),
        )

    @_ClassOrInstanceMethod
    def create_chunks(self, chunks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not chunks:
            return []

        payloads: list[dict[str, Any]] = []
        for chunk in chunks:
            payload = dict(chunk)
            payload.setdefault("id", str(uuid.uuid4()))
            payloads.append(payload)

        return self._upsert_many(
            "create_chunks",
            "document_chunks",
            payloads,
            on_conflict="id",
        )

    @_ClassOrInstanceMethod
    def delete_chunks_by_document(self, document_id: str) -> bool:
        return self._delete_one(
            "delete_chunks_by_document",
            lambda client: (
                client.table("document_chunks").delete().eq("document_id", document_id)
            ),
        )
