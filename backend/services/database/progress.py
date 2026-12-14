import copy
from datetime import datetime, timezone
from typing import Any

from services.database.base import (
    DatabaseQueryError,
    _BaseDatabase,
    _ClassOrInstanceMethod,
)

_DEFAULT_HINT_QUOTA = 3
MAX_TUTOR_MESSAGES_PER_KEY = 24


def _normalize_hints_map(raw_hints: Any) -> dict[str, int]:
    """Normalize `hints_remaining` from legacy int or dict into a `{key: int}` mapping."""
    if isinstance(raw_hints, int) and not isinstance(raw_hints, bool):
        return {"default": max(0, raw_hints)}
    if isinstance(raw_hints, dict):
        normalized: dict[str, int] = {}
        for key, value in raw_hints.items():
            if isinstance(value, int) and not isinstance(value, bool):
                normalized[str(key)] = max(0, value)
        if "default" not in normalized:
            normalized["default"] = _DEFAULT_HINT_QUOTA
        return normalized
    return {"default": _DEFAULT_HINT_QUOTA}


def _default_progress_payload(user_id: str) -> dict[str, Any]:
    return {
        "user_id": user_id,
        "completed_tasks": {},
        "quiz_answers": {},
        "code_drafts": {},
        "hints_remaining": {"default": _DEFAULT_HINT_QUOTA},
        "roadmap_flow_state": {},
    }


class Progress(_BaseDatabase):
    """Query operations for `public.user_progress` (drafts, completions, hints)."""

    @_ClassOrInstanceMethod
    def get_user_progress(self, user_id: str) -> dict[str, Any] | None:
        """Lấy tiến độ học tập hiện tại của sinh viên theo `user_id`."""
        return self._get_one(
            "get_user_progress",
            lambda client: (
                client.table("user_progress")
                .select("*")
                .eq("user_id", user_id)
                .limit(1)
            ),
        )

    @_ClassOrInstanceMethod
    def upsert_user_progress(self, progress_data: dict[str, Any]) -> bool:
        payload = dict(progress_data)
        hints = payload.get("hints_remaining")
        if isinstance(hints, int) and not isinstance(hints, bool):
            payload["hints_remaining"] = {"default": hints}

        for col in (
            "roadmap_flow_state",
            "completed_tasks",
            "quiz_answers",
            "code_drafts",
            "hints_remaining",
        ):
            if payload.get(col) is None:
                payload[col] = {}

        if isinstance(payload.get("hints_remaining"), dict) and payload.get("user_id"):
            try:
                existing = self.get_user_progress(str(payload["user_id"]))
                existing_hints = (existing or {}).get("hints_remaining")
                if isinstance(existing_hints, dict):
                    merged_hints = dict(payload["hints_remaining"])
                    for k, v in existing_hints.items():
                        if str(k).startswith("__") and k not in merged_hints:
                            merged_hints[k] = v
                    payload["hints_remaining"] = merged_hints
            except Exception:
                pass

        return self._upsert_one(
            "upsert_user_progress",
            "user_progress",
            payload,
            on_conflict="user_id",
        )

    def _update_progress_map_field(
        self,
        operation_name: str,
        user_id: str,
        column: str,
        key: str,
        value: Any,
    ) -> bool:
        """Update a single key inside a JSONB map column without touching sibling columns."""
        progress = self.get_user_progress(user_id)
        updated_map = dict((progress or {}).get(column) or {})
        updated_map[key] = copy.deepcopy(value)

        if progress is None:
            payload = _default_progress_payload(user_id)
            payload[column] = updated_map
            return self.upsert_user_progress(payload)

        return self._update_one(
            operation_name,
            lambda client: (
                client.table("user_progress")
                .update({column: updated_map})
                .eq("user_id", user_id)
            ),
        )

    @_ClassOrInstanceMethod
    def update_code_draft(
        self,
        user_id: str,
        task_id: str,
        draft_data: dict[str, Any],
    ) -> bool:
        """
        Cập nhật riêng mục `code_drafts[task_id]` mà không ghi đè `completed_tasks`
        hay `quiz_answers`. Tự tạo bản ghi `user_progress` mặc định nếu user chưa có.
        """
        return self._update_progress_map_field(
            "update_code_draft",
            user_id,
            "code_drafts",
            task_id,
            draft_data,
        )

    @_ClassOrInstanceMethod
    def reset_tasks_progress(
        self,
        user_id: str,
        task_ids: list[str],
    ) -> bool:
        if not user_id or not task_ids:
            return False
        progress = self.get_user_progress(user_id)
        if not progress:
            return False

        target_ids = {str(tid) for tid in task_ids if tid}
        if not target_ids:
            return False

        completed = dict(progress.get("completed_tasks") or {})
        quiz_answers = dict(progress.get("quiz_answers") or {})
        code_drafts = dict(progress.get("code_drafts") or {})

        changed = False
        for tid in target_ids:
            if tid in completed:
                completed.pop(tid, None)
                changed = True
            if tid in quiz_answers:
                quiz_answers.pop(tid, None)
                changed = True
            if tid in code_drafts:
                code_drafts.pop(tid, None)
                changed = True

        if not changed:
            return False

        return self._update_one(
            "reset_tasks_progress",
            lambda client: (
                client.table("user_progress")
                .update(
                    {
                        "completed_tasks": completed,
                        "quiz_answers": quiz_answers,
                        "code_drafts": code_drafts,
                    }
                )
                .eq("user_id", user_id)
            ),
        )

    @_ClassOrInstanceMethod
    def mark_task_completed(
        self,
        user_id: str,
        task_id: str,
        completed: bool = True,
    ) -> bool:
        """
        Đánh dấu hoàn thành (hoặc bỏ đánh dấu) 1 task trong `completed_tasks`
        mà không ảnh hưởng `code_drafts` hay `quiz_answers`.
        """
        return self._update_progress_map_field(
            "mark_task_completed",
            user_id,
            "completed_tasks",
            task_id,
            bool(completed),
        )

    @_ClassOrInstanceMethod
    def delete_user_progress_by_user_id(self, user_id: str) -> bool:
        return self._delete_one(
            "delete_user_progress_by_user_id",
            lambda client: client.table("user_progress").delete().eq("user_id", user_id),
        )

    @_ClassOrInstanceMethod
    def clear_user_progress_for_group(self, user_id: str, group_id: str) -> bool:
        if not user_id or not group_id:
            return False
        prefix = f"{str(group_id)[:8]}_"
        progress = self.get_user_progress(user_id)
        if not progress:
            return True

        def _strip_prefix(raw_map: Any) -> dict[str, Any]:
            if not isinstance(raw_map, dict):
                return {}
            return {k: v for k, v in raw_map.items() if not str(k).startswith(prefix)}

        updated_fields = {
            "completed_tasks": _strip_prefix(progress.get("completed_tasks")),
            "quiz_answers": _strip_prefix(progress.get("quiz_answers")),
            "code_drafts": _strip_prefix(progress.get("code_drafts")),
            "hints_remaining": _strip_prefix(progress.get("hints_remaining")),
        }
        return self._update_one(
            "clear_user_progress_for_group",
            lambda client: client.table("user_progress")
            .update(updated_fields)
            .eq("user_id", user_id),
        )

    @_ClassOrInstanceMethod
    def decrement_hint(self, user_id: str, node_id: str) -> dict[str, Any]:
        """
        Giảm số lượt gợi ý còn lại của `node_id` trong `hints_remaining` một cách an toàn
        (không giảm xuống dưới 0). Trả về trạng thái chi tiết để caller biết có được phép
        cấp gợi ý hay đã hết lượt.
        """
        if not node_id or not node_id.strip():
            raise ValueError("node_id must not be empty")

        progress = self.get_user_progress(user_id)
        raw_hints = (progress or {}).get("hints_remaining")
        hints_map = _normalize_hints_map(raw_hints)

        default_quota = hints_map.get("default", _DEFAULT_HINT_QUOTA)
        current = hints_map.get(node_id, default_quota)

        if current <= 0:
            hints_map[node_id] = 0
            return {
                "node_id": node_id,
                "previous": 0,
                "remaining": 0,
                "decremented": False,
                "hints_remaining": hints_map,
            }

        new_remaining = current - 1
        hints_map[node_id] = new_remaining

        if progress is None:
            payload = _default_progress_payload(user_id)
            payload["hints_remaining"] = hints_map
            persisted = self.upsert_user_progress(payload)
        else:
            persisted = self._update_one(
                "decrement_hint",
                lambda client: (
                    client.table("user_progress")
                    .update({"hints_remaining": hints_map})
                    .eq("user_id", user_id)
                ),
            )

        if not persisted:
            raise DatabaseQueryError(
                f"Failed to persist decremented hint count for user {user_id}, node {node_id}"
            )

        return {
            "node_id": node_id,
            "previous": current,
            "remaining": new_remaining,
            "decremented": True,
            "hints_remaining": hints_map,
        }

    @_ClassOrInstanceMethod
    def get_tutor_history(
        self,
        user_id: str,
        node_id: str,
        task_type: str,
    ) -> dict[str, Any]:
        progress = self.get_user_progress(user_id)
        raw_state = (progress or {}).get("tutor_state")
        if not isinstance(raw_state, dict):
            return {"unlocked_tier": 0, "messages": []}

        key = f"{node_id}:{task_type}"
        entry = raw_state.get(key)
        if not isinstance(entry, dict):
            return {"unlocked_tier": 0, "messages": []}

        unlocked_tier = entry.get("unlocked_tier", 0)
        if not isinstance(unlocked_tier, int) or isinstance(unlocked_tier, bool):
            unlocked_tier = 0
        messages = entry.get("messages")
        return {
            "unlocked_tier": max(0, min(3, unlocked_tier)),
            "messages": list(messages) if isinstance(messages, list) else [],
        }

    @_ClassOrInstanceMethod
    def append_tutor_history(
        self,
        user_id: str,
        node_id: str,
        task_type: str,
        new_messages: list[dict[str, Any]],
        unlocked_tier: int | None = None,
    ) -> dict[str, Any]:
        progress = self.get_user_progress(user_id)
        tutor_state = (
            copy.deepcopy(progress.get("tutor_state"))
            if isinstance((progress or {}).get("tutor_state"), dict)
            else {}
        )

        key = f"{node_id}:{task_type}"
        existing = tutor_state.get(key) if isinstance(tutor_state.get(key), dict) else {}
        existing_tier = existing.get("unlocked_tier", 0)
        if not isinstance(existing_tier, int) or isinstance(existing_tier, bool):
            existing_tier = 0
        existing_messages = (
            list(existing.get("messages"))
            if isinstance(existing.get("messages"), list)
            else []
        )

        next_tier = max(existing_tier, int(unlocked_tier or 0))
        next_tier = max(0, min(3, next_tier))
        merged_messages = (existing_messages + list(new_messages))[-MAX_TUTOR_MESSAGES_PER_KEY:]

        next_entry = {
            "unlocked_tier": next_tier,
            "messages": merged_messages,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        tutor_state[key] = next_entry

        if progress is None:
            payload = _default_progress_payload(user_id)
            payload["tutor_state"] = tutor_state
            self.upsert_user_progress(payload)
        else:
            self._update_one(
                "append_tutor_history",
                lambda client: client.table("user_progress")
                .update({"tutor_state": tutor_state})
                .eq("user_id", user_id),
            )

        return next_entry

    @_ClassOrInstanceMethod
    def clear_tutor_history(
        self,
        user_id: str,
        node_id: str,
        task_type: str,
    ) -> bool:
        progress = self.get_user_progress(user_id)
        if not progress:
            return True

        raw_state = progress.get("tutor_state")
        if not isinstance(raw_state, dict):
            return True

        key = f"{node_id}:{task_type}"
        if key not in raw_state:
            return True

        tutor_state = copy.deepcopy(raw_state)
        tutor_state.pop(key, None)

        return self._update_one(
            "clear_tutor_history",
            lambda client: client.table("user_progress")
            .update({"tutor_state": tutor_state})
            .eq("user_id", user_id),
        )
