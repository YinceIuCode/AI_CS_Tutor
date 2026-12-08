from __future__ import annotations

import logging
import threading
from typing import Any

from modules.common.config import settings
from services.database.base import (
    _UNSET,
    DatabaseError,
    DatabaseQueryError,
    DatabaseUnavailableError,
    DuplicateRecordError,
)
from services.database.achievements import Achievements
from services.database.chunks import ChunksMixin, DocumentChunks
from services.database.courses import CourseGroups
from services.database.documents import Documents
from services.database.groups import GroupsMixin
from services.database.progress import Progress
from services.database.roadmap import Roadmap
from services.database.submissions import Submissions
from services.database.users import Users

logger = logging.getLogger(__name__)


def _create_supabase_client() -> Any | None:
    supabase_key = settings.supabase_service_role_key or settings.supabase_key
    if not settings.supabase_url or not supabase_key:
        logger.warning(
            "Supabase credentials are not configured; database client is unavailable."
        )
        return None

    try:
        import httpx
        from supabase import ClientOptions, create_client

        options = ClientOptions(
            httpx_client=httpx.Client(http2=False, timeout=30.0),
        )
        return create_client(settings.supabase_url, supabase_key, options=options)
    except Exception:
        logger.exception("Failed to initialize the Supabase client")
        return None


class DatabaseService(
    Users,
    GroupsMixin,
    Documents,
    ChunksMixin,
    DocumentChunks,
    Roadmap,
    Progress,
    Submissions,
    CourseGroups,
    Achievements,
):
    _default_instance: DatabaseService | None = None
    _default_lock = threading.Lock()

    def __init__(self, client: Any = _UNSET) -> None:
        self._client = _create_supabase_client() if client is _UNSET else client

    @classmethod
    def _get_default_instance(cls) -> DatabaseService:
        if cls._default_instance is None:
            with cls._default_lock:
                if cls._default_instance is None:
                    cls._default_instance = cls()
        return cls._default_instance

    @classmethod
    def reset_default_instance(cls) -> None:
        with cls._default_lock:
            cls._default_instance = None


__all__ = [
    "DatabaseError",
    "DatabaseQueryError",
    "DatabaseService",
    "DatabaseUnavailableError",
    "DuplicateRecordError",
]
