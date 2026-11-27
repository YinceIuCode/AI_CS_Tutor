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
from services.database.documents import Documents
from services.database.progress import Progress
from services.database.roadmap import Roadmap
from services.database.submissions import Submissions
from services.database.users import Users

logger = logging.getLogger(__name__)


def _create_supabase_client() -> Any | None:
    """Lazily initialize and return a Supabase client from configuration."""
    if not SUPABASE_URL or not SUPABASE_KEY:
        logger.warning("Supabase credentials are not configured; database client is unavailable.")
        return None

    try:
        from supabase import create_client

        return create_client(SUPABASE_URL, SUPABASE_KEY)
    except Exception:
        logger.exception("Failed to initialize Supabase client")
        return None


class DatabaseService(
    Users,
    Documents,
    Roadmap,
    Progress,
    Submissions,
):
    """
    Data Access Layer (DAL) Facade kết nối tới Cơ sở dữ liệu Supabase.
    Hỗ trợ Dependency Injection qua `DatabaseService(client=...)` để dễ kiểm thử,
    đồng thời giữ tương thích gọi trực tiếp qua class `DatabaseService.<method>(...)`
    thông qua một instance mặc định được khởi tạo lười (lazy-init).

    Tổ chức theo mô hình  + Facade trên 6 bảng dữ liệu cốt lõi:
    1. public.users (Users)
    2. public.knowledge_documents (Documents)
    3. public.roadmap_nodes & 4. public.tasks (Roadmap)
    5. public.user_progress (Progress)
    6. public.code_submissions (Submissions)
    """

    _default_instance: Optional["DatabaseService"] = None
    _default_lock = threading.Lock()

    def __init__(self, client: Any = _UNSET) -> None:
        if client is _UNSET:
            self._client = _create_supabase_client()
        else:
            self._client = client

    @classmethod
    def _get_default_instance(cls) -> "DatabaseService":
        """Return the lazily-initialized default DatabaseService instance."""
        if cls._default_instance is None:
            with cls._default_lock:
                if cls._default_instance is None:
                    cls._default_instance = cls()
        return cls._default_instance

    @classmethod
    def reset_default_instance(cls) -> None:
        """Reset the cached default instance (primarily for testing)."""
        with cls._default_lock:
            cls._default_instance = None


__all__ = [
    "DatabaseError",
    "DatabaseQueryError",
    "DatabaseService",
    "DatabaseUnavailableError",
    "DuplicateRecordError",
]
