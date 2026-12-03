# Configuration

All runtime configuration is defined by `Settings` in
`modules/common/config.py`, a `pydantic-settings` `BaseSettings` model. Modules
must not read `os.environ` directly.

- Settings file: `api/.env`
- Environment variables override file values.
- Names are case-insensitive and unknown keys are ignored (`extra="ignore"`).
- Invalid enum values fail at import/startup.
- `api/.env.example` documents the same keys.

## Derived flags and paths

| Property / constant | Meaning |
| --- | --- |
| `is_database_configured` | Both `SUPABASE_URL` and `SUPABASE_KEY` are non-empty |
| `is_jwt_configured` | `API_JWT_KEY` is non-empty |
| `is_ai_configured` | `GEMINI_KEY` is non-empty |
| `allowed_origins_list` | `ALLOWED_ORIGINS` split on commas, trimmed |
| `API_DIR` | Repository `api/` directory |
| `DEFAULT_OCR_STORAGE_DIR` | `api/runtime/ocr` |
| `DEFAULT_JUDGE_TEMP_DIR` | `api/runtime/judge` |

`api/runtime/` is git-ignored. The judge and OCR code create their directories
on demand.

## Supabase

| Variable | Default | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | `""` | Supabase project URL |
| `SUPABASE_KEY` | `""` | Supabase API key |

When either is empty, `DatabaseService` has no client and database-backed
routes return `503`. Public course reads also depend on the database, so they
return `503` without configuration.

## Authentication

| Variable | Default | Validation / effect |
| --- | --- | --- |
| `API_JWT_KEY` | `""` | HMAC signing key; auth is unavailable when empty |
| `API_JWT_ALGORITHM` | `HS256` | `HS256`, `HS384`, `HS512` |
| `API_ACCESS_TOKEN_TTL_SECONDS` | `900` | Access-token lifetime |
| `API_REFRESH_TOKEN_TTL_SECONDS` | `604800` | Refresh-token lifetime |
| `API_COOKIE_SECURE` | `False` | `Secure` cookie flag |
| `API_COOKIE_SAMESITE` | `lax` | `lax`, `strict`, `none` |
| `API_COOKIE_DOMAIN` | unset | Optional cookie domain |
| `API_TRUST_PROXY_HEADERS` | `False` | Trust `X-Forwarded-For` / `X-Real-IP` |
| `API_LOGIN_MAX_FAILURES` | `5` | Full-lockout failure count |
| `API_LOGIN_LOCK_SECONDS` | `300` | Full-lockout duration |

## CORS

| Variable | Default |
| --- | --- |
| `ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` |

Origins are comma-separated. Credentials are enabled, so wildcard origins are
not appropriate for cookie-based auth.

## Code judge and sandbox

| Variable | Default | Purpose |
| --- | --- | --- |
| `API_JUDGE_BACKEND` | `auto` | `auto`, `bubblewrap`, `process` |
| `API_JUDGE_TIME_LIMIT` | `2.0` | Per-case wall/CPU timeout in seconds |
| `API_JUDGE_COMPILE_TIME_LIMIT` | `10.0` | Compilation timeout in seconds |
| `API_JUDGE_MEMORY` | `256` | Per-case virtual memory limit (MB) |
| `API_JUDGE_COMPILE_MEMORY` | `512` | Compilation memory limit (MB) |
| `API_JUDGE_CPUS` | `1.0` | Logical CPUs assigned through `taskset` |
| `API_JUDGE_PIDS` | `64` | Process-count limit in bubblewrap |
| `API_JUDGE_MAX_OUTPUT` | `1024` | Max stdout/stderr KiB per process |
| `API_JUDGE_MAX_SOURCE_BYTES` | `65536` | Maximum source size |
| `API_JUDGE_MAX_TEST_CASES` | `100` | Maximum cases per task |
| `API_JUDGE_MAX_INPUT_BYTES` | `1048576` | Maximum input per case |
| `API_JUDGE_OUTPUT_COMPARISON` | `tokens` | `tokens`, `trimmed_lines`, `exact` |
| `API_JUDGE_WORKERS` | `4` | In-process concurrent evaluation slots |
| `API_JUDGE_TEMP_DIR` | `api/runtime/judge` | Sandbox work directory root |

`auto` never falls back to `process`: it uses bubblewrap when the probe succeeds
and otherwise fails closed. `process` must be set explicitly and is intended for
development and tests.

## Document ingestion / OCR

| Variable | Default | Purpose |
| --- | --- | --- |
| `API_OCR_MAX_FILE_MB` | `25` | Maximum upload size |
| `API_OCR_MIN_TEXT_CHARS` | `40` | Native text below this triggers OCR |
| `API_OCR_LANGUAGE` | `eng` | Tesseract language code |
| `API_OCR_STORAGE_DIR` | `api/runtime/ocr` | Local JSON index directory |
| `API_OCR_CHUNK_SIZE` | `1000` | Characters per chunk (minimum 100) |
| `API_OCR_CHUNK_OVERLAP` | `100` | Overlap (clamped to half the chunk size) |
| `API_OCR_MAX_PAGES` | `500` | Maximum accepted page count |
| `API_OCR_RENDER_SCALE` | `2.0` | `pypdfium2` render scale for OCR |

## AI tutor

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_KEY` | `""` | Gemini API key; empty disables provider calls |
| `API_AI_MODEL` | `gemini-1.5-flash` | Model name in the Gemini REST URL |
| `API_AI_TIMEOUT_SECONDS` | `20.0` | HTTP client timeout |

## Logging

| Variable | Default | Purpose |
| --- | --- | --- |
| `API_LOG_LEVEL` | `INFO` | Python logging level |

`configure_logging()` applies this to the root logger and sets `httpx` and
`httpcore` to `WARNING`.

## Example minimal development configuration

```dotenv
SUPABASE_URL=
SUPABASE_KEY=
API_JWT_KEY=replace-with-a-long-random-development-key
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
API_JUDGE_BACKEND=process
GEMINI_KEY=
```

`process` makes the judge work on hosts without user namespaces. It provides no
filesystem or network isolation, so use `auto`/`bubblewrap` in production.
