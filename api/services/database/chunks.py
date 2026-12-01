"""Query operations for ``public.document_chunks`` (RAG text chunks)."""

from __future__ import annotations

import uuid
from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod


class DocumentChunks(_BaseDatabase):
    """CRUD operations for extracted PDF text chunks.

    The table is an optional schema extension: when it is not present in the
    deployed database the ingestion pipeline falls back to a local JSON index.
    """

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
        """Insert or upsert chunks, assigning ids when missing."""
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
