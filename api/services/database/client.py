"""Data access layer facade.

The service is composed of small domain mixins.  It can be used either as a
class-level facade (``DatabaseService.get_user_by_id(...)``) which lazily creates
a default instance, or as an injected instance (``DatabaseService(client=...)``)
inside tests and services.
"""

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
from services.database.course_groups import CourseGroups
from services.database.document_chunks import DocumentChunks
from services.database.documents import Documents
from services.database.progress import Progress
from services.database.roadmap import Roadmap
from services.database.submissions import Submissions
from services.database.users import Users

logger = logging.getLogger(__name__)


def _create_supabase_client() -> Any | None:
    """Lazily create a Supabase client from validated settings."""
    if not settings.is_database_configured:
        logger.warning(
            "Supabase credentials are not configured; database client is unavailable."
        )
        return None

    try:
        from supabase import create_client

        return create_client(settings.supabase_url, settings.supabase_key)
    except Exception:
        logger.exception("Failed to initialize the Supabase client")
        return None


class DatabaseService(
    Users,
    Documents,
    Roadmap,
    Progress,
    Submissions,
    CourseGroups,
    DocumentChunks,
):
    """Facade over the Supabase tables used by the backend."""

    _default_instance: DatabaseService | None = None
    _default_lock = threading.Lock()

    def __init__(self, client: Any = _UNSET) -> None:
        self._client = _create_supabase_client() if client is _UNSET else client

    @classmethod
    def _get_default_instance(cls) -> DatabaseService:
        """Return the lazily-initialized default instance."""
        if cls._default_instance is None:
            with cls._default_lock:
                if cls._default_instance is None:
                    cls._default_instance = cls()
        return cls._default_instance

    @classmethod
    def reset_default_instance(cls) -> None:
        """Reset the cached default instance (primarily for tests)."""
        with cls._default_lock:
            cls._default_instance = None


__all__ = [
    "DatabaseError",
    "DatabaseQueryError",
    "DatabaseService",
    "DatabaseUnavailableError",
    "DuplicateRecordError",
]
