from __future__ import annotations

from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod

_DOCUMENT_FIELDS = {
    "id",
    "group_id",
    "user_id",
    "name",
    "role",
    "pinned_node_ids",
    "file_hash",
    "content_hash",
    "page_count",
    "file_url",
    "file_size",
    "status",
    "chunks_count",
    "indexed_at",
}


class Documents(_BaseDatabase):
    @_ClassOrInstanceMethod
    def get_documents(self) -> list[dict[str, Any]]:
        return self._get_many(
            "get_documents",
            lambda client: (
                client.table("knowledge_documents").select("*").order("created_at")
            ),
        )

    @_ClassOrInstanceMethod
    def get_documents_by_group(self, group_id: str) -> list[dict[str, Any]]:
        return self._get_many(
            "get_documents_by_group",
            lambda client: client.table("knowledge_documents")
            .select("*")
            .eq("group_id", group_id)
            .order("created_at"),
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
        payload = {k: v for k, v in doc_data.items() if k in _DOCUMENT_FIELDS}
        return self._insert_one("create_document", "knowledge_documents", payload)

    @_ClassOrInstanceMethod
    def update_document(
        self,
        document_id: str,
        update_data: dict[str, Any],
    ) -> dict[str, Any] | None:
        payload = {
            key: value
            for key, value in update_data.items()
            if key != "id" and key in _DOCUMENT_FIELDS
        }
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

    @_ClassOrInstanceMethod
    def delete_document_in_group(self, document_id: str, group_id: str) -> bool:
        return self._delete_one(
            "delete_document_in_group",
            lambda client: client.table("knowledge_documents")
            .delete()
            .eq("id", document_id)
            .eq("group_id", group_id),
        )
