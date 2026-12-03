import os
from pathlib import Path
from urllib.parse import urlparse
from pydantic import BaseModel

API_DIR = Path(__file__).resolve().parent.parent.parent
ENV_PATH = API_DIR / ".env"

if ENV_PATH.exists():
    with open(ENV_PATH, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            os.environ.setdefault(key.strip(), val.strip().strip("'\""))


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


class Settings(BaseModel):
    supabase_url: str = os.getenv("SUPABASE_URL", "").strip()
    supabase_key: str = os.getenv("SUPABASE_KEY", "").strip()
    supabase_service_role_key: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    api_jwt_key: str = os.getenv("API_JWT_KEY", "").strip()
    jwt_secret_key: str = os.getenv("JWT_SECRET_KEY", "").strip()
    api_jwt_algorithm: str = os.getenv("API_JWT_ALGORITHM", "HS256").strip()
    jwt_algorithm: str = os.getenv("JWT_ALGORITHM", "").strip()
    api_jwt_key_lifetime: str = os.getenv("API_JWT_KEY_LIFETIME", "900").strip()
    access_token_expire_minutes: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080"))
    gemini_key: str = os.getenv("GEMINI_KEY", "").strip()
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()

    llm_base_url: str = os.getenv("LLM_BASE_URL", "http://localhost:11434/v1").strip()
    llm_api_key: str = os.getenv("LLM_API_KEY", "ollama").strip()
    llm_model: str = os.getenv("LLM_MODEL", "qwen2.5-coder:7b").strip()
    fast_llm_model: str = os.getenv("FAST_LLM_MODEL", "").strip()
    strong_llm_model: str = os.getenv("STRONG_LLM_MODEL", "").strip()
    tutor_llm_target: str = (os.getenv("TUTOR_LLM_TARGET", "strong").strip().lower() or "strong")
    use_external_llm: bool = _parse_bool(os.getenv("USE_EXTERNAL_LLM"), False)
    external_llm_base_url: str = os.getenv("EXTERNAL_LLM_BASE_URL", "").strip()
    external_llm_api_key: str = os.getenv("EXTERNAL_LLM_API_KEY", "").strip()
    external_llm_model: str = os.getenv("EXTERNAL_LLM_MODEL", "").strip()
    external_llm_fallback_to_ollama: bool = _parse_bool(
        os.getenv("EXTERNAL_LLM_FALLBACK_TO_OLLAMA"), True
    )
    external_llm_timeout: float = float(os.getenv("EXTERNAL_LLM_TIMEOUT", "180").strip() or "180")
    embedding_base_url: str = (
        os.getenv("EMBEDDING_BASE_URL", "").strip()
        or os.getenv("OLLAMA_BASE_URL", "").strip()
        or os.getenv("LLM_BASE_URL", "http://localhost:11434/v1").strip()
    )
    embedding_api_key: str = os.getenv("EMBEDDING_API_KEY", "").strip() or "ollama"
    embedding_model: str = os.getenv("EMBEDDING_MODEL", "bge-m3").strip()
    embedding_dimensions: int = max(
        1, int(os.getenv("EMBEDDING_DIMENSIONS", "1024").strip() or "1024")
    )
    embedding_batch_size: int = max(
        1,
        int(
            (os.getenv("EMBEDDING_BATCH_SIZE") or os.getenv("EMBED_BATCH_SIZE") or "32").strip()
            or "32"
        ),
    )
    embedding_num_gpu: int | None = (
        int(os.getenv("EMBEDDING_NUM_GPU", "").strip())
        if os.getenv("EMBEDDING_NUM_GPU", "").strip().lstrip("-").isdigit()
        else None
    )
    allowed_origins: str = os.getenv(
        "ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    )

    api_judge_image: str = os.getenv("API_JUDGE_IMAGE", "judge")
    api_judge_time_limit: float = float(os.getenv("API_JUDGE_TIME_LIMIT", "2.0"))
    api_judge_compile_time_limit: float = float(os.getenv("API_JUDGE_COMPILE_TIME_LIMIT", "10.0"))
    api_judge_memory: int = int(os.getenv("API_JUDGE_MEMORY", "256"))
    api_judge_cpus: float = float(os.getenv("API_JUDGE_CPUS", "1.0"))
    api_judge_pids: int = int(os.getenv("API_JUDGE_PIDS", "64"))
    api_judge_max_output: int = int(os.getenv("API_JUDGE_MAX_OUTPUT", "1024"))
    api_judge_workers: int = int(os.getenv("API_JUDGE_WORKERS", "4"))


settings: Settings = Settings()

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

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in settings.allowed_origins.split(",")
    if origin.strip()
] or ["http://localhost:3000", "http://127.0.0.1:3000"]
