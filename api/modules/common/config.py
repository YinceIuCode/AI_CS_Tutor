from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    supabase_url: str = ""
    supabase_key: str = ""

    api_judge_image: str = "judge"
    api_judge_time_limit: float = 2.0
    api_judge_compile_time_limit: float = 10.0
    api_judge_memory: int = 256
    api_judge_cpus: float = 1.0
    api_judge_pids: int = 64
    api_judge_max_output: int = 1024
    api_judge_workers: int = 4

    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )


settings: Settings = Settings()
