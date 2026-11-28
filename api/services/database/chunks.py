from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod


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
    def upsert_document_chunks(
        self,
        chunks: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        if not chunks:
            return []
        payloads = [dict(chunk) for chunk in chunks]
        return self._upsert_many(
            "upsert_document_chunks",
            "document_chunks",
            payloads,
            on_conflict="file_hash,chunk_index",
        )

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
