from concurrent.futures import ThreadPoolExecutor
from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod

_TASK_ROADMAP_COLUMNS = "id,node_id,task_type,title,description,sequence_order,created_at"


class Roadmap(_BaseDatabase):
    """Query operations for `public.roadmap_nodes` and `public.tasks`."""

    @_ClassOrInstanceMethod
    def get_roadmap_nodes(self, document_id: str | None = None) -> list[dict[str, Any]]:
        """
        Return list of skill nodes in roadmad by `sequence_order`, support filtering by `document_id`
        """

        def _build_query(client: Any) -> Any:
            query = client.table("roadmap_nodes").select("*").order("sequence_order")
            if document_id:
                query = query.eq("document_id", document_id)
            return query

        return self._get_many("get_roadmap_nodes", _build_query)

    @_ClassOrInstanceMethod
    def get_roadmap_nodes_by_group(self, group_id: str) -> list[dict[str, Any]]:
        nodes = self._get_many(
            "get_roadmap_nodes_by_group",
            lambda client: client.table("roadmap_nodes")
            .select("*")
            .eq("group_id", group_id)
            .order("sequence_order"),
        )
        if not nodes:
            return []

        node_ids = [str(n["id"]) for n in nodes if n.get("id")]
        tasks = self.get_tasks_by_node_ids(node_ids, include_content=False)
        tasks_by_node: dict[str, list[dict[str, Any]]] = {}
        for task in tasks:
            nid = str(task.get("node_id") or "")
            if nid:
                tasks_by_node.setdefault(nid, []).append(task)

        return [
            {**node, "tasks": tasks_by_node.get(str(node.get("id")), [])}
            for node in nodes
        ]

    @_ClassOrInstanceMethod
    def delete_roadmap_nodes_by_group(self, group_id: str) -> bool:
        return self._delete_one(
            "delete_roadmap_nodes_by_group",
            lambda client: client.table("roadmap_nodes")
            .delete()
            .eq("group_id", group_id),
        )

    @_ClassOrInstanceMethod
    def bulk_update_nodes_grounding(
        self,
        group_id: str,
        status_by_node_id: dict[str, str],
    ) -> int:
        if not status_by_node_id:
            return 0
        items = list(status_by_node_id.items())

        def _update_single(pair: tuple[str, str]) -> bool:
            nid, st = pair
            return self._update_one(
                "bulk_update_nodes_grounding",
                lambda client, n=nid, s=st: client.table("roadmap_nodes")
                .update({"grounding_status": s})
                .eq("id", n)
                .eq("group_id", group_id),
            )

        if len(items) == 1:
            return 1 if _update_single(items[0]) else 0

        with ThreadPoolExecutor(max_workers=min(5, len(items))) as pool:
            results = list(pool.map(_update_single, items))
        return sum(1 for ok in results if ok)

    @_ClassOrInstanceMethod
    def get_roadmap_node_by_id(self, node_id: str) -> dict[str, Any] | None:
        """
        Lấy thông tin chi tiết 1 node (bao gồm `socratic_profile`, `prerequisites`)
        phục vụ Socratic AI Tutor và giao diện chi tiết node.
        """
        return self._get_one(
            "get_roadmap_node_by_id",
            lambda client: (
                client.table("roadmap_nodes").select("*").eq("id", node_id).limit(1)
            ),
        )

    @_ClassOrInstanceMethod
    def create_roadmap_nodes(
        self, nodes_data: list[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        if not nodes_data:
            return []

        payloads = [dict(node) for node in nodes_data]
        return self._upsert_many(
            "create_roadmap_nodes",
            "roadmap_nodes",
            payloads,
            on_conflict="id",
        )

    @_ClassOrInstanceMethod
    def get_tasks_by_node_ids(
        self,
        node_ids: list[str],
        include_content: bool = False,
    ) -> list[dict[str, Any]]:
        """
        Lấy danh sách tasks thuộc các `node_ids` chỉ định, tránh tải thừa dữ liệu
        của các giáo trình khác. Sắp xếp theo `sequence_order`.
        """
        unique_node_ids = list(
            dict.fromkeys(node_id for node_id in node_ids if node_id)
        )
        if not unique_node_ids:
            return []

        columns = "*" if include_content else _TASK_ROADMAP_COLUMNS
        return self._get_many(
            "get_tasks_by_node_ids",
            lambda client: (
                client.table("tasks")
                .select(columns)
                .in_("node_id", unique_node_ids)
                .order("sequence_order")
            ),
        )

    @_ClassOrInstanceMethod
    def get_tasks_for_roadmap(
        self, document_id: str | None = None
    ) -> list[dict[str, Any]]:
        """
        Lấy danh sách tóm tắt các task để map vào từng Node trên cây Roadmap.
        Nếu truyền `document_id`, chỉ truy vấn các task thuộc giáo trình đó.
        """
        if document_id is not None:
            node_rows = self._get_many(
                "get_tasks_for_roadmap.nodes",
                lambda client: (
                    client.table("roadmap_nodes")
                    .select("id")
                    .eq("document_id", document_id)
                ),
            )
            node_ids = [row["id"] for row in node_rows if row.get("id")]
            return self.get_tasks_by_node_ids(node_ids, include_content=False)

        return self._get_many(
            "get_tasks_for_roadmap",
            lambda client: (
                client.table("tasks")
                .select(_TASK_ROADMAP_COLUMNS)
                .order("sequence_order")
            ),
        )

    @_ClassOrInstanceMethod
    def get_tasks_by_node_id(self, node_id: str) -> list[dict[str, Any]]:
        return self.get_tasks_by_node_ids([node_id], include_content=True)

    @_ClassOrInstanceMethod
    def get_task_by_id(self, task_id: str) -> dict[str, Any] | None:
        """Lấy nội dung chi tiết bài học (`content` JSONB) theo `task_id`."""
        return self._get_one(
            "get_task_by_id",
            lambda client: client.table("tasks").select("*").eq("id", task_id).limit(1),
        )

    @_ClassOrInstanceMethod
    def create_tasks(self, tasks_data: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """
        Bulk insert/upsert danh sách bài học (`theory`, `quiz`, `coding`) cho các node.
        Trả về [] ngay nếu danh sách rỗng.
        """
        if not tasks_data:
            return []

        payloads = [dict(task) for task in tasks_data]
        return self._upsert_many(
            "create_tasks",
            "tasks",
            payloads,
            on_conflict="id",
        )
