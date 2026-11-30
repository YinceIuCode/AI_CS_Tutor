"""Query operations for ``public.knowledge_documents`` (syllabus / PDF OCR & RAG)."""

from __future__ import annotations

from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod


class Documents(_BaseDatabase):
    """CRUD operations for uploaded knowledge documents."""

    @_ClassOrInstanceMethod
    def get_documents(self) -> list[dict[str, Any]]:
        """Return every document ordered by creation time."""
        return self._get_many(
            "get_documents",
            lambda client: (
                client.table("knowledge_documents").select("*").order("created_at")
            ),
        )

    @_ClassOrInstanceMethod
    def get_document_by_id(self, document_id: str) -> dict[str, Any] | None:
        return self._get_one(
            "get_document_by_id",
            lambda client: (
                client.table("knowledge_documents")
                .select("*")
                .eq("id", document_id)
                .limit(1)
            ),
        )

    @_ClassOrInstanceMethod
    def get_document_by_content_hash(self, content_hash: str) -> dict[str, Any] | None:
        """Find a previously ingested document by its SHA-256 digest.

        ``content_hash`` is an optional schema column.  Callers must tolerate a
        :class:`DatabaseQueryError` when the deployed database has not been
        migrated yet.
        """
        return self._get_one(
            "get_document_by_content_hash",
            lambda client: (
                client.table("knowledge_documents")
                .select("*")
                .eq("content_hash", content_hash)
                .limit(1)
            ),
        )

    @_ClassOrInstanceMethod
    def create_document(self, doc_data: dict[str, Any]) -> dict[str, Any] | None:
        return self._insert_one(
            "create_document", "knowledge_documents", dict(doc_data)
        )

    @_ClassOrInstanceMethod
    def update_document(
        self,
        document_id: str,
        update_data: dict[str, Any],
    ) -> dict[str, Any] | None:
        payload = {key: value for key, value in update_data.items() if key != "id"}
        if not payload:
            return self.get_document_by_id(document_id)

        return self._update_and_return_one(
            "update_document",
            lambda client: (
                client.table("knowledge_documents")
                .update(payload)
                .eq("id", document_id)
            ),
        )

    @_ClassOrInstanceMethod
    def delete_document(self, document_id: str) -> bool:
        return self._delete_one(
            "delete_document",
            lambda client: (
                client.table("knowledge_documents").delete().eq("id", document_id)
            ),
        )
