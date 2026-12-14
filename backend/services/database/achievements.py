from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from services.database.base import _BaseDatabase, _ClassOrInstanceMethod


class Achievements(_BaseDatabase):
    """Query operations for `public.user_achievements`."""

    @_ClassOrInstanceMethod
    def get_user_achievements(self, user_id: str) -> list[dict[str, Any]]:
        if not user_id:
            return []
        return self._get_many(
            "get_user_achievements",
            lambda client: (
                client.table("user_achievements")
                .select("*")
                .eq("user_id", user_id)
                .order("unlocked_at")
            ),
        )

    @_ClassOrInstanceMethod
    def unlock_user_achievements(
        self,
        user_id: str,
        achievement_ids: list[str],
    ) -> list[dict[str, Any]]:
        if not user_id or not achievement_ids:
            return []
        now_iso = datetime.now(timezone.utc).isoformat()
        payloads = [
            {
                "user_id": str(user_id),
                "achievement_id": str(aid),
                "unlocked_at": now_iso,
            }
            for aid in dict.fromkeys(achievement_ids)
            if aid
        ]
        if not payloads:
            return []
        return self._upsert_many(
            "unlock_user_achievements",
            "user_achievements",
            payloads,
            on_conflict="user_id,achievement_id",
        )
