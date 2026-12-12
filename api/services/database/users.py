import logging
import os
import threading
from typing import Any

from services.database.base import (
    DatabaseQueryError,
    _BaseDatabase,
    _ClassOrInstanceMethod,
)

logger = logging.getLogger(__name__)

_HINT_TOKENS_KEY = "__hint_tokens__"
_TOKENS_INIT_KEY = "__tokens_initialized__"
_STARTER_CLAIMED_KEY = "__starter_tokens_claimed__"
_EMAIL_UNVERIFIED_KEY = "__email_unverified__"
_TASK_USED_PREFIX = "__used__:"
STARTER_HINT_TOKENS = 5
_HINT_TOKENS_COL_LOCK = threading.Lock()
_HINT_TOKENS_COL_AVAILABLE: bool | None = None
_IS_VERIFIED_COL_LOCK = threading.Lock()
_IS_VERIFIED_COL_AVAILABLE: bool | None = None
_ONBOARDING_COLS_LOCK = threading.Lock()
_ONBOARDING_COLS_AVAILABLE: bool | None = None


def _run_direct_postgres_migration() -> bool:
    db_url = (os.getenv("DATABASE_URL") or os.getenv("SUPABASE_DB_URL") or "").strip()
    if not db_url:
        return False
    sql = "ALTER TABLE public.users ADD COLUMN IF NOT EXISTS hint_tokens INTEGER NOT NULL DEFAULT 0;"
    for mod_name in ("psycopg", "psycopg2"):
        try:
            mod = __import__(mod_name)
            with mod.connect(db_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(sql)
                conn.commit()
            logger.info("Auto-migrated public.users.hint_tokens via %s", mod_name)
            return True
        except ImportError:
            continue
        except Exception as exc:
            logger.warning("Direct Postgres auto-migration via %s skipped: %s", mod_name, exc)
            return False
    return False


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
    def get_first_admin_user(self) -> dict[str, Any] | None:
        return self._get_one(
            "get_first_admin_user",
            lambda client: (
                client.table("users")
                .select("*")
                .eq("role", "admin")
                .order("created_at", desc=False)
                .limit(1)
            ),
        )

    @_ClassOrInstanceMethod
    def update_user_admin_credentials(
        self,
        user_id: str,
        *,
        email: str,
        password_hash: str,
    ) -> bool:
        payload: dict[str, Any] = {
            "email": email.strip().lower(),
            "password_hash": password_hash,
            "role": "admin",
            "account_type": "registered",
        }
        if self._has_is_verified_column():
            payload["is_verified"] = True
        return self._update_one(
            "update_user_admin_credentials",
            lambda client: client.table("users").update(payload).eq("id", user_id),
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
    def update_user_full_name(self, user_id: str, full_name: str) -> bool:
        return self._update_one(
            "update_user_full_name",
            lambda client: (
                client.table("users")
                .update({"full_name": full_name.strip()})
                .eq("id", user_id)
            ),
        )

    def _has_onboarding_columns(self) -> bool:
        global _ONBOARDING_COLS_AVAILABLE
        if _ONBOARDING_COLS_AVAILABLE is not None:
            return _ONBOARDING_COLS_AVAILABLE
        with _ONBOARDING_COLS_LOCK:
            if _ONBOARDING_COLS_AVAILABLE is not None:
                return _ONBOARDING_COLS_AVAILABLE
            try:
                client = self._require_client()
                client.table("users").select(
                    "id, roadmap_onboarding_completed, workspace_onboarding_completed"
                ).limit(1).execute()
                _ONBOARDING_COLS_AVAILABLE = True
            except Exception:
                _ONBOARDING_COLS_AVAILABLE = False
            return _ONBOARDING_COLS_AVAILABLE

    @_ClassOrInstanceMethod
    def get_user_onboarding_flags(self, user_or_id: dict[str, Any] | str) -> tuple[bool, bool]:
        if isinstance(user_or_id, dict):
            return (
                bool(user_or_id.get("roadmap_onboarding_completed") or False),
                bool(user_or_id.get("workspace_onboarding_completed") or False),
            )
        user_id = str(user_or_id or "").strip()
        if not user_id or not self._has_onboarding_columns():
            return False, False
        try:
            row = self.get_user_by_id(user_id) or {}
            return (
                bool(row.get("roadmap_onboarding_completed") or False),
                bool(row.get("workspace_onboarding_completed") or False),
            )
        except Exception:
            return False, False

    @_ClassOrInstanceMethod
    def update_user_onboarding(
        self,
        user_id: str,
        *,
        roadmap_completed: bool | None = None,
        workspace_completed: bool | None = None,
    ) -> dict[str, bool]:
        safe_uid = str(user_id or "").strip()
        if not safe_uid:
            return {"roadmap": False, "workspace": False}

        patch: dict[str, bool] = {}
        if roadmap_completed is not None:
            patch["roadmap_onboarding_completed"] = bool(roadmap_completed)
        if workspace_completed is not None:
            patch["workspace_onboarding_completed"] = bool(workspace_completed)

        if patch and self._has_onboarding_columns():
            try:
                self._update_one(
                    "update_user_onboarding",
                    lambda client: (
                        client.table("users")
                        .update(patch)
                        .eq("id", safe_uid)
                    ),
                )
            except Exception as exc:
                logger.warning("Failed to update onboarding flags for user=%s: %s", safe_uid, exc)

        cur_roadmap, cur_workspace = self.get_user_onboarding_flags(safe_uid)
        return {
            "roadmap": patch.get("roadmap_onboarding_completed", cur_roadmap),
            "workspace": patch.get("workspace_onboarding_completed", cur_workspace),
        }

    def _has_is_verified_column(self) -> bool:
        global _IS_VERIFIED_COL_AVAILABLE
        if _IS_VERIFIED_COL_AVAILABLE is not None:
            return _IS_VERIFIED_COL_AVAILABLE
        with _IS_VERIFIED_COL_LOCK:
            if _IS_VERIFIED_COL_AVAILABLE is not None:
                return _IS_VERIFIED_COL_AVAILABLE
            try:
                client = self._require_client()
                client.table("users").select("id, is_verified").limit(1).execute()
                _IS_VERIFIED_COL_AVAILABLE = True
            except Exception:
                _IS_VERIFIED_COL_AVAILABLE = False
            return _IS_VERIFIED_COL_AVAILABLE

    @_ClassOrInstanceMethod
    def is_user_verified(self, user_or_id: dict[str, Any] | str) -> bool:
        if isinstance(user_or_id, dict):
            if user_or_id.get("is_verified") is False:
                return False
            user_id = str(user_or_id.get("id") or "")
        else:
            user_id = str(user_or_id or "")
        if not user_id:
            return True
        try:
            _, hints_map = self._read_hints_remaining_map(user_id)
            if hints_map.get(_EMAIL_UNVERIFIED_KEY, 0) == 1:
                return False
        except Exception:
            return True
        return True

    @_ClassOrInstanceMethod
    def mark_user_verified(self, user_id: str) -> bool:
        if not user_id:
            return False
        if self._has_is_verified_column():
            try:
                self._update_one(
                    "mark_user_verified",
                    lambda client: (
                        client.table("users")
                        .update({"is_verified": True})
                        .eq("id", user_id)
                    ),
                )
            except Exception as exc:
                logger.warning("Failed updating users.is_verified for %s: %s", user_id, exc)
        try:
            progress, hints_map = self._read_hints_remaining_map(user_id)
            if _EMAIL_UNVERIFIED_KEY in hints_map:
                hints_map.pop(_EMAIL_UNVERIFIED_KEY, None)
                self._persist_hints_remaining_map(user_id, progress, hints_map)
        except Exception as exc:
            logger.warning("Failed clearing unverified flag for %s: %s", user_id, exc)
            return False
        return True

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
        *,
        unverified: bool = False,
    ) -> dict[str, Any] | None:
        """
        Tạo bản ghi `users` và `user_progress` kèm cơ chế bù trừ (compensating delete).
        Nếu bước tạo `user_progress` thất bại, tự động xóa `users` vừa tạo để tránh user mồ côi.
        """
        is_guest = str(user_data.get("account_type") or "").strip().lower() == "guest"
        starter_tokens = 0 if is_guest else STARTER_HINT_TOKENS
        insert_user_data = dict(user_data)
        if self._has_hint_tokens_column() and "hint_tokens" not in insert_user_data:
            insert_user_data["hint_tokens"] = starter_tokens
        if self._has_is_verified_column() and "is_verified" not in insert_user_data:
            insert_user_data["is_verified"] = not unverified

        created_user = self.create_user(insert_user_data)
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
            "hints_remaining": {
                "default": 3,
                _HINT_TOKENS_KEY: starter_tokens,
                _TOKENS_INIT_KEY: 1,
                **({_STARTER_CLAIMED_KEY: 1} if not is_guest else {}),
                **({_EMAIL_UNVERIFIED_KEY: 1} if (unverified and not is_guest) else {}),
            },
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

    @_ClassOrInstanceMethod
    def ensure_hint_tokens_schema(self) -> bool:
        global _HINT_TOKENS_COL_AVAILABLE
        _run_direct_postgres_migration()
        with _HINT_TOKENS_COL_LOCK:
            try:
                client = self._require_client()
                client.table("users").select("id, hint_tokens").limit(1).execute()
                _HINT_TOKENS_COL_AVAILABLE = True
                logger.info("Verified public.users.hint_tokens column is available.")
                return True
            except Exception as exc:
                _HINT_TOKENS_COL_AVAILABLE = False
                logger.warning(
                    "public.users.hint_tokens column not detected (%s); using user_progress fallback until SQL migration 003 is applied.",
                    exc,
                )
                return False

    def _has_hint_tokens_column(self) -> bool:
        global _HINT_TOKENS_COL_AVAILABLE
        if _HINT_TOKENS_COL_AVAILABLE is not None:
            return _HINT_TOKENS_COL_AVAILABLE
        return self.ensure_hint_tokens_schema()

    def _read_hints_remaining_map(self, user_id: str) -> tuple[dict[str, Any] | None, dict[str, int]]:
        progress = self.get_user_progress(user_id)  # type: ignore[attr-defined]
        raw = (progress or {}).get("hints_remaining")
        result: dict[str, int] = {"default": 3}
        if isinstance(raw, dict):
            for k, v in raw.items():
                if isinstance(v, int) and not isinstance(v, bool):
                    result[str(k)] = max(0, v)
        return progress, result

    def _persist_hints_remaining_map(
        self,
        user_id: str,
        progress: dict[str, Any] | None,
        hints_map: dict[str, int],
    ) -> None:
        if progress is None:
            self.upsert_user_progress(  # type: ignore[attr-defined]
                {
                    "user_id": user_id,
                    "completed_tasks": {},
                    "quiz_answers": {},
                    "code_drafts": {},
                    "hints_remaining": hints_map,
                    "roadmap_flow_state": "ready",
                }
            )
        else:
            self._update_one(
                "persist_hints_remaining_map",
                lambda client: (
                    client.table("user_progress")
                    .update({"hints_remaining": hints_map})
                    .eq("user_id", user_id)
                ),
            )

    @_ClassOrInstanceMethod
    def set_user_hint_tokens(self, user_id: str, balance: int) -> int:
        safe_balance = max(0, int(balance))
        if self._has_hint_tokens_column():
            try:
                self._update_one(
                    "set_user_hint_tokens",
                    lambda client: (
                        client.table("users")
                        .update({"hint_tokens": safe_balance})
                        .eq("id", user_id)
                    ),
                )
            except Exception as exc:
                logger.warning("Failed updating users.hint_tokens for %s: %s", user_id, exc)
        try:
            progress, hints_map = self._read_hints_remaining_map(user_id)
            hints_map[_HINT_TOKENS_KEY] = safe_balance
            hints_map[_TOKENS_INIT_KEY] = 1
            self._persist_hints_remaining_map(user_id, progress, hints_map)
        except Exception as exc:
            logger.warning("Failed persisting hint_tokens mirror for %s: %s", user_id, exc)
        return safe_balance

    @_ClassOrInstanceMethod
    def get_user_hint_tokens(self, user_id: str, current_level: int = 1) -> int:
        if not user_id:
            return 0
        progress, hints_map = self._read_hints_remaining_map(user_id)
        initialized = bool(hints_map.get(_TOKENS_INIT_KEY, 0))
        balance: int | None = None

        if self._has_hint_tokens_column():
            try:
                user_row = self.get_user_by_id(user_id)
                if isinstance(user_row, dict) and isinstance(user_row.get("hint_tokens"), int):
                    balance = max(0, int(user_row["hint_tokens"]))
            except Exception:
                balance = None

        if balance is None:
            balance = max(0, int(hints_map.get(_HINT_TOKENS_KEY, 0)))

        if not initialized and balance == 0 and current_level > 1:
            backfill = max(0, (int(current_level) - 1) * 3)
            return self.set_user_hint_tokens(user_id, backfill)

        if not initialized:
            hints_map[_HINT_TOKENS_KEY] = balance
            hints_map[_TOKENS_INIT_KEY] = 1
            try:
                self._persist_hints_remaining_map(user_id, progress, hints_map)
            except Exception:
                pass

        return balance

    @_ClassOrInstanceMethod
    def add_user_hint_tokens(
        self,
        user_id: str,
        delta: int,
        current_level: int = 1,
    ) -> int:
        current = self.get_user_hint_tokens(user_id, current_level=current_level)
        if delta <= 0:
            return current
        return self.set_user_hint_tokens(user_id, current + int(delta))

    @_ClassOrInstanceMethod
    def spend_user_hint_token(
        self,
        user_id: str,
        current_level: int = 1,
    ) -> tuple[bool, int]:
        current = self.get_user_hint_tokens(user_id, current_level=current_level)
        if current <= 0:
            return False, 0
        new_balance = self.set_user_hint_tokens(user_id, current - 1)
        return True, new_balance

    @_ClassOrInstanceMethod
    def grant_guest_upgrade_starter_tokens(self, user_id: str) -> int:
        if not user_id:
            return 0
        progress, hints_map = self._read_hints_remaining_map(user_id)
        if hints_map.get(_STARTER_CLAIMED_KEY, 0):
            return self.get_user_hint_tokens(user_id)
        current = self.get_user_hint_tokens(user_id)
        next_balance = self.set_user_hint_tokens(user_id, current + STARTER_HINT_TOKENS)
        progress, hints_map = self._read_hints_remaining_map(user_id)
        hints_map[_STARTER_CLAIMED_KEY] = 1
        self._persist_hints_remaining_map(user_id, progress, hints_map)
        return next_balance

    @_ClassOrInstanceMethod
    def get_task_hints_used(self, user_id: str, node_id: str, task_type: str) -> int:
        if not user_id or task_type not in ("quiz", "coding"):
            return 0
        _, hints_map = self._read_hints_remaining_map(user_id)
        return max(0, int(hints_map.get(f"{_TASK_USED_PREFIX}{node_id}:{task_type}", 0)))

    @_ClassOrInstanceMethod
    def increment_task_hints_used(self, user_id: str, node_id: str, task_type: str) -> int:
        if not user_id or task_type not in ("quiz", "coding"):
            return 0
        progress, hints_map = self._read_hints_remaining_map(user_id)
        key = f"{_TASK_USED_PREFIX}{node_id}:{task_type}"
        next_used = max(0, int(hints_map.get(key, 0))) + 1
        hints_map[key] = next_used
        self._persist_hints_remaining_map(user_id, progress, hints_map)
        return next_used
