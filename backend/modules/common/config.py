from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from pydantic import BaseModel, field_validator

try:
    from pydantic_settings import BaseSettings as _BaseSettings, SettingsConfigDict

    _HAS_PYDANTIC_SETTINGS = True
except ImportError:
    _BaseSettings = BaseModel
    SettingsConfigDict = None
    _HAS_PYDANTIC_SETTINGS = False

API_DIR = Path(__file__).resolve().parent.parent.parent
ENV_PATH = API_DIR / ".env"
DEFAULT_OCR_STORAGE_DIR = API_DIR / "runtime" / "ocr"
DEFAULT_JUDGE_TEMP_DIR = API_DIR / "runtime" / "judge"

if ENV_PATH.exists():
    with open(ENV_PATH, "r", encoding="utf-8") as _env_file:
        for _line in _env_file:
            _line = _line.strip()
            if not _line or _line.startswith("#") or "=" not in _line:
                continue
            _key, _val = _line.split("=", 1)
            os.environ.setdefault(_key.strip(), _val.strip().strip("'\""))


def is_local_ollama(base_url: str | None) -> bool:
    raw = (base_url or "").strip()
    if not raw:
        return True
    parsed = urlparse(raw if "://" in raw else f"http://{raw}")
    host = (parsed.hostname or "").lower()
    return host in ("localhost", "127.0.0.1", "::1", "0.0.0.0", "host.docker.internal")


def detect_provider_label(base_url: str | None, *, is_strong: bool = False) -> str:
    if is_local_ollama(base_url):
        return "Ollama Local"
    lower = (base_url or "").lower()
    if "nvidia.com" in lower:
        return "NVIDIA NIM"
    if is_strong:
        return "University 27B API"
    return "External OpenAI API"


def _parse_bool(raw: str | None, default: bool = False) -> bool:
    if raw is None:
        return default
    val = raw.strip().lower()
    if val in ("1", "true", "yes", "on"):
        return True
    if val in ("0", "false", "no", "off"):
        return False
    return default


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    return int(raw) if raw else default


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name, "").strip()
    return float(raw) if raw else default


def _env_optional_int(name: str) -> int | None:
    raw = os.getenv(name, "").strip()
    return int(raw) if raw and raw.lstrip("-").isdigit() else None


class Settings(_BaseSettings):
    supabase_url: str = _env("SUPABASE_URL")
    supabase_key: str = _env("SUPABASE_KEY")
    supabase_service_role_key: str = _env("SUPABASE_SERVICE_ROLE_KEY")

    api_jwt_key: str = _env("API_JWT_KEY")
    jwt_secret_key: str = _env("JWT_SECRET_KEY")
    api_jwt_algorithm: str = _env("API_JWT_ALGORITHM", "HS256")
    jwt_algorithm: str = _env("JWT_ALGORITHM")
    api_jwt_key_lifetime: str = _env("API_JWT_KEY_LIFETIME", "900")
    api_access_token_ttl_seconds: int = _env_int("API_ACCESS_TOKEN_TTL_SECONDS", 15 * 60)
    api_refresh_token_ttl_seconds: int = _env_int("API_REFRESH_TOKEN_TTL_SECONDS", 7 * 24 * 60 * 60)
    access_token_expire_minutes: int = _env_int("ACCESS_TOKEN_EXPIRE_MINUTES", 10080)
    api_cookie_secure: bool = _parse_bool(os.getenv("API_COOKIE_SECURE"), False)
    api_cookie_samesite: str = _env("API_COOKIE_SAMESITE", "lax")
    api_cookie_domain: str | None = _env("API_COOKIE_DOMAIN") or None
    api_trust_proxy_headers: bool = _parse_bool(os.getenv("API_TRUST_PROXY_HEADERS"), False)
    api_login_max_failures: int = _env_int("API_LOGIN_MAX_FAILURES", 5)
    api_login_lock_seconds: int = _env_int("API_LOGIN_LOCK_SECONDS", 300)

    allowed_origins: str = _env(
        "ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    )

    api_judge_backend: str = _env("API_JUDGE_BACKEND", "auto")
    api_judge_image: str = _env("API_JUDGE_IMAGE", "judge")
    api_judge_time_limit: float = _env_float("API_JUDGE_TIME_LIMIT", 2.0)
    api_judge_compile_time_limit: float = _env_float("API_JUDGE_COMPILE_TIME_LIMIT", 10.0)
    api_judge_memory: int = _env_int("API_JUDGE_MEMORY", 256)
    api_judge_compile_memory: int = _env_int("API_JUDGE_COMPILE_MEMORY", 512)
    api_judge_cpus: float = _env_float("API_JUDGE_CPUS", 1.0)
    api_judge_pids: int = _env_int("API_JUDGE_PIDS", 64)
    api_judge_max_output: int = _env_int("API_JUDGE_MAX_OUTPUT", 1024)
    api_judge_max_source_bytes: int = _env_int("API_JUDGE_MAX_SOURCE_BYTES", 64 * 1024)
    api_judge_max_test_cases: int = _env_int("API_JUDGE_MAX_TEST_CASES", 100)
    api_judge_max_input_bytes: int = _env_int("API_JUDGE_MAX_INPUT_BYTES", 1024 * 1024)
    api_judge_output_comparison: str = _env("API_JUDGE_OUTPUT_COMPARISON", "tokens")
    api_judge_workers: int = _env_int("API_JUDGE_WORKERS", 4)
    api_judge_temp_dir: Path = Path(_env("API_JUDGE_TEMP_DIR") or str(DEFAULT_JUDGE_TEMP_DIR))

    api_ocr_max_file_mb: int = _env_int("API_OCR_MAX_FILE_MB", 25)
    api_ocr_min_text_chars: int = _env_int("API_OCR_MIN_TEXT_CHARS", 40)
    api_ocr_language: str = _env("API_OCR_LANGUAGE", "eng")
    api_ocr_storage_dir: Path = Path(_env("API_OCR_STORAGE_DIR") or str(DEFAULT_OCR_STORAGE_DIR))
    api_ocr_chunk_size: int = _env_int("API_OCR_CHUNK_SIZE", 1000)
    api_ocr_chunk_overlap: int = _env_int("API_OCR_CHUNK_OVERLAP", 100)
    api_ocr_max_pages: int = _env_int("API_OCR_MAX_PAGES", 500)
    api_ocr_render_scale: float = _env_float("API_OCR_RENDER_SCALE", 2.0)

    gemini_key: str = _env("GEMINI_KEY")
    gemini_api_key: str = _env("GEMINI_API_KEY")
    api_ai_model: str = _env("API_AI_MODEL", "gemini-1.5-flash")
    api_ai_timeout_seconds: float = _env_float("API_AI_TIMEOUT_SECONDS", 20.0)

    llm_base_url: str = _env("LLM_BASE_URL", "http://localhost:11434/v1")
    llm_api_key: str = _env("LLM_API_KEY", "ollama")
    llm_model: str = _env("LLM_MODEL", "qwen2.5-coder:7b")
    fast_llm_model: str = _env("FAST_LLM_MODEL")
    strong_llm_model: str = _env("STRONG_LLM_MODEL")
    tutor_llm_target: str = _env("TUTOR_LLM_TARGET", "strong").lower() or "strong"
    use_external_llm: bool = _parse_bool(os.getenv("USE_EXTERNAL_LLM"), False)
    external_llm_base_url: str = _env("EXTERNAL_LLM_BASE_URL")
    external_llm_api_key: str = _env("EXTERNAL_LLM_API_KEY")
    external_llm_model: str = _env("EXTERNAL_LLM_MODEL")
    external_llm_fallback_to_ollama: bool = _parse_bool(
        os.getenv("EXTERNAL_LLM_FALLBACK_TO_OLLAMA"), True
    )
    external_llm_timeout: float = _env_float("EXTERNAL_LLM_TIMEOUT", 180.0)

    embedding_base_url: str = (
        _env("EMBEDDING_BASE_URL")
        or _env("OLLAMA_BASE_URL")
        or _env("LLM_BASE_URL", "http://localhost:11434/v1")
    )
    embedding_api_key: str = _env("EMBEDDING_API_KEY") or "ollama"
    embedding_model: str = _env("EMBEDDING_MODEL", "bge-m3")
    embedding_dimensions: int = max(1, _env_int("EMBEDDING_DIMENSIONS", 1024))
    embedding_batch_size: int = max(
        1,
        int(
            (os.getenv("EMBEDDING_BATCH_SIZE") or os.getenv("EMBED_BATCH_SIZE") or "32").strip()
            or "32"
        ),
    )
    embedding_num_gpu: int | None = _env_optional_int("EMBEDDING_NUM_GPU")

    api_log_level: str = _env("API_LOG_LEVEL", "INFO")

    enable_email_otp: bool = _parse_bool(os.getenv("ENABLE_EMAIL_OTP"), False)
    allow_guest_login: bool = _parse_bool(os.getenv("ALLOW_GUEST_LOGIN"), False)
    gmail_client_id: str = _env("GMAIL_CLIENT_ID")
    gmail_client_secret: str = _env("GMAIL_CLIENT_SECRET")
    gmail_refresh_token: str = _env("GMAIL_REFRESH_TOKEN")
    gmail_sender_email: str = _env("GMAIL_SENDER_EMAIL")
    mail_from_name: str = _env("MAIL_FROM_NAME", "OffByOne AI")
    frontend_url: str = _env("FRONTEND_URL", "https://offbyone-tutor.duckdns.org")
    gmail_timeout_seconds: float = _env_float("GMAIL_TIMEOUT_SECONDS", 15.0)
    otp_ttl_seconds: int = _env_int("OTP_TTL_SECONDS", 600)
    otp_resend_cooldown_seconds: int = _env_int("OTP_RESEND_COOLDOWN_SECONDS", 60)

    admin_email: str = _env("ADMIN_EMAIL")
    admin_password: str = _env("ADMIN_PASSWORD")
    admin_full_name: str = _env("ADMIN_FULL_NAME", "OffByOne Admin")

    if _HAS_PYDANTIC_SETTINGS:
        model_config = SettingsConfigDict(
            env_file=str(ENV_PATH),
            env_file_encoding="utf-8",
            extra="ignore",
            case_sensitive=False,
        )

    def model_post_init(self, __context: Any) -> None:
        if not self.api_jwt_key and self.jwt_secret_key:
            self.api_jwt_key = self.jwt_secret_key
        if not self.gemini_key and self.gemini_api_key:
            self.gemini_key = self.gemini_api_key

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
        return [
            origin.strip()
            for origin in self.allowed_origins.split(",")
            if origin.strip()
        ] or ["http://localhost:3000", "http://127.0.0.1:3000"]

    @property
    def is_database_configured(self) -> bool:
        return bool(self.supabase_url and (self.supabase_service_role_key or self.supabase_key))

    @property
    def is_jwt_configured(self) -> bool:
        return bool(self.api_jwt_key)

    @property
    def is_ai_configured(self) -> bool:
        return bool(self.gemini_key)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


settings: Settings = get_settings()

SUPABASE_URL = settings.supabase_url
SUPABASE_SERVICE_ROLE_KEY = settings.supabase_service_role_key
SUPABASE_BACKEND_KEY = SUPABASE_SERVICE_ROLE_KEY or settings.supabase_key
SUPABASE_KEY = SUPABASE_BACKEND_KEY

JWT_SECRET_KEY = (
    settings.api_jwt_key
    or settings.jwt_secret_key
    or "offbyone_dev_jwt_secret_change_in_production"
)
JWT_ALGORITHM = settings.api_jwt_algorithm or settings.jwt_algorithm or "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = settings.access_token_expire_minutes

GEMINI_API_KEY = settings.gemini_api_key or settings.gemini_key
LLM_BASE_URL = settings.llm_base_url
LLM_API_KEY = settings.llm_api_key
LLM_MODEL = settings.llm_model
FAST_LLM_MODEL = settings.fast_llm_model or settings.llm_model
STRONG_LLM_MODEL = settings.strong_llm_model or settings.external_llm_model or settings.llm_model
TUTOR_LLM_TARGET = settings.tutor_llm_target
USE_EXTERNAL_LLM = settings.use_external_llm
EXTERNAL_LLM_BASE_URL = settings.external_llm_base_url
EXTERNAL_LLM_API_KEY = settings.external_llm_api_key
EXTERNAL_LLM_MODEL = settings.external_llm_model
EXTERNAL_LLM_FALLBACK_TO_OLLAMA = settings.external_llm_fallback_to_ollama
EXTERNAL_LLM_TIMEOUT = settings.external_llm_timeout
EMBEDDING_BASE_URL = settings.embedding_base_url
EMBEDDING_API_KEY = settings.embedding_api_key
EMBEDDING_MODEL = settings.embedding_model
EMBEDDING_DIMENSIONS = settings.embedding_dimensions
EMBEDDING_BATCH_SIZE = settings.embedding_batch_size
EMBEDDING_NUM_GPU = settings.embedding_num_gpu
ALLOWED_ORIGINS = settings.allowed_origins_list

__all__ = [
    "API_DIR",
    "DEFAULT_JUDGE_TEMP_DIR",
    "DEFAULT_OCR_STORAGE_DIR",
    "Settings",
    "detect_provider_label",
    "get_settings",
    "is_local_ollama",
    "settings",
]
