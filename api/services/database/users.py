import logging
from typing import Any

from services.database.base import (
    DatabaseQueryError,
    _BaseDatabase,
    _ClassOrInstanceMethod,
)

logger = logging.getLogger(__name__)


class Users(_BaseDatabase):
    """Query operations for `public.users` and atomic user+progress provisioning."""

    @_ClassOrInstanceMethod
    def get_user_by_email(self, email: str) -> dict[str, Any] | None:
        """
        Tìm kiếm và lấy thông tin tài khoản người dùng theo email (không phân biệt hoa/thường).
        Trả về Dict thông tin user hoặc None nếu không tìm thấy.
        """
        norm_email = email.strip().lower()
        return self._get_one(
            "get_user_by_email",
            lambda client: (
                client.table("users").select("*").eq("email", norm_email).limit(1)
            ),
        )

    @_ClassOrInstanceMethod
    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        """
        Lấy thông tin người dùng dựa vào User UUID khóa chính.
        Trả về Dict user hoặc None nếu không tồn tại.
        """
        return self._get_one(
            "get_user_by_id",
            lambda client: client.table("users").select("*").eq("id", user_id).limit(1),
        )

    @_ClassOrInstanceMethod
    def create_user(self, user_data: dict[str, Any]) -> dict[str, Any] | None:
        """
        Chèn bản ghi tài khoản mới vào bảng users khi đăng ký hoặc tạo Guest.
        Chuẩn hóa email về lowercase nếu có, không làm thay đổi dict đầu vào.
        """
        payload = dict(user_data)
        if isinstance(payload.get("email"), str):
            payload["email"] = payload["email"].strip().lower()

        return self._insert_one("create_user", "users", payload)

    @_ClassOrInstanceMethod
    def update_user_password(self, user_id: str, new_password_hash: str) -> bool:
        """
        Cập nhật hash mật khẩu mới cho người dùng (hỗ trợ nâng cấp tự động lên Bcrypt).
        Trả về True nếu cập nhật thành công, False nếu không tìm thấy user.
        """
        return self._update_one(
            "update_user_password",
            lambda client: (
                client.table("users")
                .update({"password_hash": new_password_hash})
                .eq("id", user_id)
            ),
        )

    @_ClassOrInstanceMethod
    def delete_user(self, user_id: str) -> bool:
        """Xóa user theo id (phục vụ dọn dẹp hoặc compensating rollback)."""
        return self._delete_one(
            "delete_user",
            lambda client: client.table("users").delete().eq("id", user_id),
        )

    @_ClassOrInstanceMethod
    def create_user_with_progress(
        self,
        user_data: dict[str, Any],
        initial_progress: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        """
        Tạo bản ghi `users` và `user_progress` kèm cơ chế bù trừ (compensating delete).
        Nếu bước tạo `user_progress` thất bại, tự động xóa `users` vừa tạo để tránh user mồ côi.
        """
        created_user = self.create_user(user_data)
        if not created_user:
            return None

        user_id = created_user.get("id") or user_data.get("id")
        if not user_id:
            raise DatabaseQueryError(
                "create_user_with_progress did not receive a user id."
            )

        progress_payload: dict[str, Any] = {
            "completed_tasks": {},
            "quiz_answers": {},
            "code_drafts": {},
            "hints_remaining": {"default": 3},
        }
        if initial_progress:
            progress_payload.update(initial_progress)
        progress_payload["user_id"] = user_id

        try:
            persisted = self.upsert_user_progress(progress_payload)  # type: ignore[attr-defined]
        except Exception:
            self._compensate_delete_user(str(user_id))
            raise

        if not persisted:
            self._compensate_delete_user(str(user_id))
            raise DatabaseQueryError(
                f"Failed to initialize user_progress for user {user_id}; user creation rolled back."
            )

        return created_user

    def _compensate_delete_user(self, user_id: str) -> None:
        """Best-effort rollback deleting a newly created user when progress setup fails."""
        try:
            self._delete_one(
                "create_user_with_progress.compensate_delete_user",
                lambda client: client.table("users").delete().eq("id", user_id),
            )
        except Exception:
            logger.exception(
                "Compensating rollback failed while deleting orphan user %s", user_id
            )
