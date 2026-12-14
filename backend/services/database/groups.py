import re
from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod

_GROUP_PREFIX_RE = re.compile(r"^[0-9a-f]{8}_", re.IGNORECASE)


def _strip_group_prefix(identifier: str) -> str:
    return _GROUP_PREFIX_RE.sub("", str(identifier).strip())


def build_group_scoped_id(group_id: str, raw_id: str) -> str:
    prefix = re.sub(r"[^a-zA-Z0-9]", "", str(group_id))[:8].lower() or "grp"
    clean = _strip_group_prefix(raw_id)
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", clean).strip("-").lower() or "item"
    return f"{prefix}_{slug}"


class GroupsMixin(_BaseDatabase):
    @_ClassOrInstanceMethod
    def list_groups_by_user(self, user_id: str) -> list[dict[str, Any]]:
        groups = self._get_many(
            "list_groups_by_user",
            lambda client: client.table("course_groups")
            .select("*")
            .eq("user_id", user_id)
            .order("created_at"),
        )
        if not groups:
            return []

        group_ids = [g["id"] for g in groups if g.get("id")]
        docs: list[dict[str, Any]] = []
        if group_ids:
            docs = self._get_many(
                "list_groups_by_user.documents",
                lambda client: client.table("knowledge_documents")
                .select("*")
                .in_("group_id", group_ids)
                .order("created_at"),
            )

        docs_by_group: dict[str, list[dict[str, Any]]] = {}
        for doc in docs:
            gid = doc.get("group_id")
            if gid:
                docs_by_group.setdefault(str(gid), []).append(doc)

        return [
            {**group, "documents": docs_by_group.get(str(group.get("id")), [])}
            for group in groups
        ]

    @_ClassOrInstanceMethod
    def get_group_by_id(self, group_id: str) -> dict[str, Any] | None:
        return self._get_one(
            "get_group_by_id",
            lambda client: client.table("course_groups")
            .select("*")
            .eq("id", group_id)
            .limit(1),
        )

    @_ClassOrInstanceMethod
    def count_groups_by_user(self, user_id: str) -> int:
        rows = self._get_many(
            "count_groups_by_user",
            lambda client: client.table("course_groups")
            .select("id")
            .eq("user_id", user_id),
        )
        return len(rows)

    @_ClassOrInstanceMethod
    def create_group(self, user_id: str, name: str) -> dict[str, Any] | None:
        return self._insert_one(
            "create_group",
            "course_groups",
            {"user_id": user_id, "name": name.strip()},
        )

    @_ClassOrInstanceMethod
    def delete_group(self, group_id: str, user_id: str) -> bool:
        return self._delete_one(
            "delete_group",
            lambda client: client.table("course_groups")
            .delete()
            .eq("id", group_id)
            .eq("user_id", user_id),
        )

    @_ClassOrInstanceMethod
    def update_document_pins(
        self,
        doc_id: str,
        group_id: str,
        pinned_node_ids: list[str],
    ) -> dict[str, Any] | None:
        clean_pins = list(dict.fromkeys(str(nid) for nid in pinned_node_ids if nid))
        return self._update_and_return_one(
            "update_document_pins",
            lambda client: client.table("knowledge_documents")
            .update({"pinned_node_ids": clean_pins})
            .eq("id", doc_id)
            .eq("group_id", group_id),
        )

    @_ClassOrInstanceMethod
    def match_reusable_syllabus_group(
        self,
        outline_embedding: list[float],
        threshold: float = 0.94,
        match_count: int = 3,
    ) -> list[dict[str, Any]]:
        return self._rpc(
            "match_reusable_syllabus_group",
            "match_reusable_syllabus_group",
            {
                "p_outline_embedding": outline_embedding,
                "p_match_threshold": threshold,
                "p_match_count": match_count,
            },
        )

    @_ClassOrInstanceMethod
    def find_reusable_group_by_hash(
        self,
        file_hash: str,
        exclude_group_id: str | None = None,
    ) -> dict[str, Any] | None:
        if not file_hash:
            return None
        candidates = self._get_many(
            "find_reusable_group_by_hash",
            lambda client: client.table("course_groups")
            .select("*")
            .eq("source_syllabus_hash", file_hash)
            .order("created_at"),
        )
        for group in candidates:
            gid = str(group.get("id") or "")
            if not gid or (exclude_group_id and gid == str(exclude_group_id)):
                continue
            nodes = self.get_roadmap_nodes_by_group(gid)  # type: ignore[attr-defined]
            if nodes:
                return group
        return None

    @_ClassOrInstanceMethod
    def update_group_syllabus_metadata(
        self,
        group_id: str,
        source_syllabus_hash: str | None = None,
        outline_embedding: list[float] | None = None,
    ) -> dict[str, Any] | None:
        payload: dict[str, Any] = {}
        if source_syllabus_hash is not None:
            payload["source_syllabus_hash"] = source_syllabus_hash
        if outline_embedding is not None:
            payload["outline_embedding"] = outline_embedding
        if not payload:
            return self.get_group_by_id(group_id)
        return self._update_and_return_one(
            "update_group_syllabus_metadata",
            lambda client: client.table("course_groups")
            .update(payload)
            .eq("id", group_id),
        )

    @_ClassOrInstanceMethod
    def clone_roadmap_to_group(
        self,
        source_group_id: str,
        target_group_id: str,
    ) -> list[dict[str, Any]]:
        source_nodes = self.get_roadmap_nodes_by_group(source_group_id)  # type: ignore[attr-defined]
        if not source_nodes:
            return []

        source_node_ids = [str(n["id"]) for n in source_nodes if n.get("id")]
        source_tasks = self.get_tasks_by_node_ids(source_node_ids, include_content=True)  # type: ignore[attr-defined]

        self.delete_roadmap_nodes_by_group(target_group_id)  # type: ignore[attr-defined]

        node_id_map: dict[str, str] = {}
        used_node_ids: set[str] = set()
        for idx, node in enumerate(source_nodes):
            old_id = str(node["id"])
            candidate = build_group_scoped_id(target_group_id, old_id)
            if candidate in used_node_ids:
                candidate = f"{candidate}-{idx + 1}"
            used_node_ids.add(candidate)
            node_id_map[old_id] = candidate

        cloned_nodes: list[dict[str, Any]] = []
        for idx, node in enumerate(source_nodes):
            old_id = str(node["id"])
            old_prereqs = node.get("prerequisites") if isinstance(node.get("prerequisites"), list) else []
            remapped_prereqs = [
                node_id_map[str(pid)] for pid in old_prereqs if str(pid) in node_id_map
            ]
            cloned_nodes.append(
                {
                    "id": node_id_map[old_id],
                    "group_id": target_group_id,
                    "short_code": node.get("short_code") or f"{idx + 1:02d}",
                    "label": node.get("label") or f"Module {idx + 1}",
                    "description": node.get("description") or "",
                    "target_complexity": node.get("target_complexity") or "O(N)",
                    "sequence_order": node.get("sequence_order", idx + 1),
                    "prerequisites": remapped_prereqs,
                    "socratic_profile": node.get("socratic_profile") or {},
                    "grounding_status": "ungrounded",
                }
            )

        self.create_roadmap_nodes(cloned_nodes)  # type: ignore[attr-defined]

        if source_tasks:
            cloned_tasks: list[dict[str, Any]] = []
            used_task_ids: set[str] = set()
            for idx, task in enumerate(source_tasks):
                old_node_id = str(task.get("node_id") or "")
                new_node_id = node_id_map.get(old_node_id)
                if not new_node_id:
                    continue
                old_task_id = str(task.get("id") or f"{old_node_id}-task-{idx + 1}")
                new_task_id = build_group_scoped_id(target_group_id, old_task_id)
                if new_task_id in used_task_ids:
                    new_task_id = f"{new_task_id}-{idx + 1}"
                used_task_ids.add(new_task_id)
                cloned_tasks.append(
                    {
                        "id": new_task_id,
                        "node_id": new_node_id,
                        "task_type": task.get("task_type") or "theory",
                        "title": task.get("title") or "Task",
                        "description": task.get("description") or "",
                        "sequence_order": task.get("sequence_order", 1),
                        "content": task.get("content") or {},
                    }
                )
            if cloned_tasks:
                self.create_tasks(cloned_tasks)  # type: ignore[attr-defined]

        return self.get_roadmap_nodes_by_group(target_group_id)  # type: ignore[attr-defined]
