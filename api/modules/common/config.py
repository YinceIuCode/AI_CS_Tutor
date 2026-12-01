"""Central application configuration.

All runtime configuration is read through :class:`Settings`.  Modules must not
define their own environment variables or import ``os.environ`` directly; this
keeps configuration validation, defaults and documentation in one place.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

API_DIR = Path(__file__).resolve().parent.parent.parent
ENV_PATH = API_DIR / ".env"
DEFAULT_OCR_STORAGE_DIR = API_DIR / "runtime" / "ocr"
DEFAULT_JUDGE_TEMP_DIR = API_DIR / "runtime" / "judge"


class Settings(BaseSettings):
    """Typed application settings loaded from environment variables / ``.env``."""

    # ------------------------------------------------------------------
    # Supabase
    # ------------------------------------------------------------------
    supabase_url: str = ""
    supabase_key: str = ""

    # ------------------------------------------------------------------
    # Authentication
    # ------------------------------------------------------------------
    api_jwt_key: str = ""
    api_jwt_algorithm: str = "HS256"
    api_access_token_ttl_seconds: int = 15 * 60
    api_refresh_token_ttl_seconds: int = 7 * 24 * 60 * 60
    api_cookie_secure: bool = False
    api_cookie_samesite: str = "lax"
    api_cookie_domain: str | None = None
    api_trust_proxy_headers: bool = False
    api_login_max_failures: int = 5
    api_login_lock_seconds: int = 300

    # ------------------------------------------------------------------
    # CORS
    # ------------------------------------------------------------------
    allowed_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # ------------------------------------------------------------------
    # Code judge / sandbox
    # ------------------------------------------------------------------
    api_judge_backend: str = "auto"
    api_judge_time_limit: float = 2.0
    api_judge_compile_time_limit: float = 10.0
    api_judge_memory: int = 256
    api_judge_compile_memory: int = 512
    api_judge_cpus: float = 1.0
    api_judge_pids: int = 64
    api_judge_max_output: int = 1024
    api_judge_max_source_bytes: int = 64 * 1024
    api_judge_max_test_cases: int = 100
    api_judge_max_input_bytes: int = 1024 * 1024
    api_judge_output_comparison: str = "tokens"
    api_judge_workers: int = 4
    api_judge_temp_dir: Path = DEFAULT_JUDGE_TEMP_DIR

    # ------------------------------------------------------------------
    # Document ingestion / OCR
    # ------------------------------------------------------------------
    api_ocr_max_file_mb: int = 25
    api_ocr_min_text_chars: int = 40
    api_ocr_language: str = "eng"
    api_ocr_storage_dir: Path = DEFAULT_OCR_STORAGE_DIR
    api_ocr_chunk_size: int = 1000
    api_ocr_chunk_overlap: int = 100
    api_ocr_max_pages: int = 500
    api_ocr_render_scale: float = 2.0

    # ------------------------------------------------------------------
    # AI tutor
    # ------------------------------------------------------------------
    gemini_key: str = ""
    api_ai_model: str = "gemini-1.5-flash"
    api_ai_timeout_seconds: float = 20.0

    # ------------------------------------------------------------------
    # Logging
    # ------------------------------------------------------------------
    api_log_level: str = "INFO"

    model_config = SettingsConfigDict(
        env_file=str(ENV_PATH),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @field_validator("api_jwt_algorithm")
    @classmethod
    def _validate_algorithm(cls, value: str) -> str:
        allowed = {"HS256", "HS384", "HS512"}
        normalized = value.upper()
        if normalized not in allowed:
            raise ValueError(f"api_jwt_algorithm must be one of {sorted(allowed)}")
        return normalized

    @field_validator("api_cookie_samesite")
    @classmethod
    def _validate_samesite(cls, value: str) -> str:
        allowed = {"lax", "strict", "none"}
        normalized = value.lower()
        if normalized not in allowed:
            raise ValueError(f"api_cookie_samesite must be one of {sorted(allowed)}")
        return normalized

    @field_validator("api_judge_backend")
    @classmethod
    def _validate_judge_backend(cls, value: str) -> str:
        allowed = {"auto", "bubblewrap", "process"}
        normalized = value.lower()
        if normalized not in allowed:
            raise ValueError(f"api_judge_backend must be one of {sorted(allowed)}")
        return normalized

    @field_validator("api_judge_output_comparison")
    @classmethod
    def _validate_output_comparison(cls, value: str) -> str:
        allowed = {"tokens", "trimmed_lines", "exact"}
        normalized = value.lower()
        if normalized not in allowed:
            raise ValueError(
                f"api_judge_output_comparison must be one of {sorted(allowed)}"
            )
        return normalized

    @property
    def allowed_origins_list(self) -> list[str]:
        """Return the configured CORS origins as a clean list."""
        return [
            origin.strip()
            for origin in self.allowed_origins.split(",")
            if origin.strip()
        ]

    @property
    def is_database_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_key)

    @property
    def is_jwt_configured(self) -> bool:
        return bool(self.api_jwt_key)

    @property
    def is_ai_configured(self) -> bool:
        return bool(self.gemini_key)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings singleton."""
    return Settings()


settings: Settings = get_settings()


__all__ = [
    "API_DIR",
    "DEFAULT_JUDGE_TEMP_DIR",
    "DEFAULT_OCR_STORAGE_DIR",
    "Settings",
    "get_settings",
    "settings",
]
