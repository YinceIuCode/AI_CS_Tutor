from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod

_TASK_ROADMAP_COLUMNS = "id,node_id,task_type,title,description,sequence_order"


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
