"""Query operations for ``public.course_groups``."""

from __future__ import annotations

from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod


class CourseGroups(_BaseDatabase):
    """CRUD operations for reusable course groups."""

    @_ClassOrInstanceMethod
    def get_course_groups(
        self,
        user_id: str | None = None,
        reusable_only: bool = False,
    ) -> list[dict[str, Any]]:
        """Return course groups ordered by creation time."""

        def _build_query(client: Any) -> Any:
            query = client.table("course_groups").select("*").order("created_at")
            if user_id:
                query = query.eq("user_id", user_id)
            if reusable_only:
                query = query.eq("is_reusable", True)
            return query

        return self._get_many("get_course_groups", _build_query)

    @_ClassOrInstanceMethod
    def get_course_group_by_id(self, group_id: str) -> dict[str, Any] | None:
        return self._get_one(
            "get_course_group_by_id",
            lambda client: (
                client.table("course_groups").select("*").eq("id", group_id).limit(1)
            ),
        )

    @_ClassOrInstanceMethod
    def get_course_group_by_syllabus_hash(
        self, syllabus_hash: str
    ) -> dict[str, Any] | None:
        return self._get_one(
            "get_course_group_by_syllabus_hash",
            lambda client: (
                client.table("course_groups")
                .select("*")
                .eq("source_syllabus_hash", syllabus_hash)
                .limit(1)
            ),
        )

    @_ClassOrInstanceMethod
    def create_course_group(self, group_data: dict[str, Any]) -> dict[str, Any] | None:
        return self._insert_one(
            "create_course_group", "course_groups", dict(group_data)
        )

    @_ClassOrInstanceMethod
    def update_course_group(
        self,
        group_id: str,
        update_data: dict[str, Any],
    ) -> dict[str, Any] | None:
        payload = {key: value for key, value in update_data.items() if key != "id"}
        if not payload:
            return self.get_course_group_by_id(group_id)
        return self._update_and_return_one(
            "update_course_group",
            lambda client: (
                client.table("course_groups").update(payload).eq("id", group_id)
            ),
        )

    @_ClassOrInstanceMethod
    def delete_course_group(self, group_id: str) -> bool:
        return self._delete_one(
            "delete_course_group",
            lambda client: client.table("course_groups").delete().eq("id", group_id),
        )


__all__ = ["CourseGroups"]
