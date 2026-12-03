import logging
import threading
from typing import Any, Optional

from modules.common.config import SUPABASE_KEY, SUPABASE_URL
from services.database.base import (
    _UNSET,
    DatabaseError,
    DatabaseQueryError,
    DatabaseUnavailableError,
    DuplicateRecordError,
)
from services.database.chunks import ChunksMixin
from services.database.documents import Documents
from services.database.groups import GroupsMixin
from services.database.progress import Progress
from services.database.roadmap import Roadmap
from services.database.submissions import Submissions
from services.database.users import Users

logger = logging.getLogger(__name__)


def _create_supabase_client() -> Any | None:
    if not SUPABASE_URL or not SUPABASE_KEY:
        logger.warning("Supabase credentials are not configured; database client is unavailable.")
        return None

    try:
        import httpx
        from supabase import ClientOptions, create_client

        options = ClientOptions(
            httpx_client=httpx.Client(http2=False, timeout=30.0),
        )
        return create_client(SUPABASE_URL, SUPABASE_KEY, options=options)
    except Exception:
        logger.exception("Failed to initialize Supabase client")
        return None


class DatabaseService(
    Users,
    GroupsMixin,
    Documents,
    ChunksMixin,
    Roadmap,
    Progress,
    Submissions,
):
    _default_instance: Optional["DatabaseService"] = None
    _default_lock = threading.Lock()

    def __init__(self, client: Any = _UNSET) -> None:
        if client is _UNSET:
            self._client = _create_supabase_client()
        else:
            self._client = client

    @classmethod
    def _get_default_instance(cls) -> "DatabaseService":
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
