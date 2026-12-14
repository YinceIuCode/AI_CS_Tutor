import uuid
from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod

_MAX_SUBMISSIONS_LIMIT = 100


class Submissions(_BaseDatabase):
    """Query operations for `public.code_submissions` (Judge & submission history)."""

    @_ClassOrInstanceMethod
    def record_submission(
        self, submission_data: dict[str, Any]
    ) -> dict[str, Any] | None:
        """
        Lưu lịch sử nộp bài và kết quả chấm điểm của sinh viên vào database.
        Tự động tạo UUID cho submission nếu chưa có mà không làm thay đổi dict đầu vào.
        """
        payload = dict(submission_data)
        if not payload.get("id"):
            payload["id"] = str(uuid.uuid4())

        return self._insert_one("record_submission", "code_submissions", payload)

    @_ClassOrInstanceMethod
    def get_submissions_by_user(
        self,
        user_id: str,
        task_id: str | None = None,
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        """
        Lấy lịch sử các lần nộp bài gần nhất của học viên (sắp xếp mới nhất trước).
        Có thể lọc theo `task_id` và giới hạn số bản ghi qua `limit` (1..100).
        """
        safe_limit = max(1, min(int(limit), _MAX_SUBMISSIONS_LIMIT))

        def _build_query(client: Any) -> Any:
            query = client.table("code_submissions").select("*").eq("user_id", user_id)
            if task_id:
                query = query.eq("task_id", task_id)
            return query.order("submitted_at", desc=True).limit(safe_limit)

        return self._get_many("get_submissions_by_user", _build_query)

    @_ClassOrInstanceMethod
    def get_submissions_by_user_and_tasks(
        self,
        user_id: str,
        task_ids: list[str],
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        """Lấy lịch sử nộp bài của user theo danh sách `task_ids` (mới nhất trước)."""
        unique_task_ids = list(dict.fromkeys(str(tid) for tid in task_ids if tid))
        if not unique_task_ids:
            return []
        safe_limit = max(1, min(int(limit), _MAX_SUBMISSIONS_LIMIT))

        def _build_query(client: Any) -> Any:
            return (
                client.table("code_submissions")
                .select("*")
                .eq("user_id", user_id)
                .in_("task_id", unique_task_ids)
                .order("submitted_at", desc=True)
                .limit(safe_limit)
            )

        return self._get_many("get_submissions_by_user_and_tasks", _build_query)

    @_ClassOrInstanceMethod
    def get_submission_by_id(self, submission_id: str) -> dict[str, Any] | None:
        """Lấy chi tiết một lần nộp bài theo `submission_id`."""
        return self._get_one(
            "get_submission_by_id",
            lambda client: (
                client.table("code_submissions")
                .select("*")
                .eq("id", submission_id)
                .limit(1)
            ),
        )
