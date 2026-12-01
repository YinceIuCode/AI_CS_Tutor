# Operations, Testing and Limitations

## Application startup

The ASGI application is built in `modules/api/__main__.py`. Supported commands:

```bash
cd api
python -m modules.api
# or
uvicorn modules.api.__main__:app --host 0.0.0.0 --port 8000
```

`python -m modules.api` runs uvicorn on `0.0.0.0:8000`. The Docker `CMD` uses
the uvicorn form. On import, the module calls `configure_logging()` and registers
middleware, exception handlers and routers.

## Observability

| Mechanism | Implementation |
| --- | --- |
| Logging | `configure_logging()` sets the root level from `API_LOG_LEVEL`, format `time level logger message`; `httpx`/`httpcore` forced to `WARNING` |
| Request correlation | `RequestContextMiddleware` echoes or generates `X-Request-Id`, stores it on `request.state.request_id`, logs method/path/status |
| Error envelope | `register_exception_handlers` converts `AppException`, `HTTPException`, `RequestValidationError` and unhandled exceptions |
| Health | `GET /health` returns status plus database/judge configuration flags |
| Service metadata | `GET /` returns service name, version and docs URL |
| Request bodies | Not logged |

`/health` response:

```json
{
  "status": "healthy",
  "databaseConfigured": true,
  "judgeConfigured": "bubblewrap"
}
```

It does not contact the database or run the judge; it reports configured state.

## Docker deployment

`api/Dockerfile` builds a Python 3.12 slim image that installs:

- `bubblewrap`, `util-linux` (`taskset`);
- `gcc`, `g++`, `libc6-dev`;
- `tesseract-ocr`, `tesseract-ocr-eng`.

It copies `modules/`, `services/` and `pyproject.toml`, installs the package,
creates unprivileged user `app` (UID 10001), creates `/app/runtime/judge` and
`/app/runtime/ocr`, and runs as `app`. The image sets
`API_JUDGE_BACKEND=bubblewrap` and the runtime paths under `/app/runtime`.

Build and run:

```bash
cd api
docker build -t offbyone-api .
docker run --rm -p 8000:8000 --env-file .env \
  --security-opt seccomp=unconfined \
  offbyone-api
```

`--security-opt seccomp=unconfined` is required when the host's Docker seccomp
profile blocks `clone` with `CLONE_NEWUSER`, which bubblewrap needs. A narrower
custom profile is preferable in production. The container must not run
`--privileged`.

The Docker `HEALTHCHECK` calls `http://127.0.0.1:8000/health` every 30 seconds.

## Process and concurrency model

- One FastAPI/uvicorn process by default.
- Judge concurrency is limited by the in-process
  `threading.BoundedSemaphore(API_JUDGE_WORKERS)`.
- Login rate limits are in-process and per `ip:email`.
- Each evaluation creates its own work directory and I/O directory under
  `API_JUDGE_TEMP_DIR`; both are removed in `finally` blocks.
- PDF extraction runs in Starlette's threadpool but the request waits for it.

Running multiple uvicorn workers or replicas multiplies the effective judge
slots and login limits because no shared store is used.

## Testing

Tests live under `api/tests/` and are split by boundary:

- `tests/module/` calls services/domain code directly;
- `tests/api/` exercises the real FastAPI app with `TestClient`;
- `tests/conftest.py` provides the shared `client` fixture.

Commands (from `api/`, with the virtual environment active):

```bash
pytest                     # complete suite
pytest tests/module        # service/domain tests
pytest tests/api           # HTTP tests
ruff check .               # lint
ruff format --check .      # formatting
```

Tests do not contact Supabase, Gemini, a real judge container or the network.
Database tests inject fake clients or monkeypatch `DatabaseService` methods.
Judge tests force `API_JUDGE_BACKEND=process` so they do not depend on host
user-namespace support. OCR tests mock extraction or the OCR engine where
Tesseract data is unavailable.

## Implementation status

| Area | Status | Notes |
| --- | --- | --- |
| API routing and REST resource naming | Implemented | Module-scoped `/authenticate`, `/lecture`, `/exercise` |
| Authentication and JWT | Implemented | bcrypt, access/refresh tokens, cookies |
| Authorization | Implemented | Roles for uploads, self-or-admin for progress |
| Database facade and core tables | Implemented | See [`../database/`](../database/README.md) |
| Atomic user + progress creation | Implemented | Compensating delete |
| Code judge | Implemented | Compile once, run each case, aggregate verdict |
| Bubblewrap isolation | Implemented | Requires host namespace support and Docker seccomp setting |
| `process` judge backend | Implemented | Development/tests only, no isolation |
| PDF native extraction and selective OCR | Implemented | `pypdf`, `pypdfium2`, Tesseract |
| Document deduplication | Implemented | SHA-256 + local index + optional DB column |
| Local JSON index | Implemented | Always written |
| Gemini tutor | Implemented | Optional provider, deterministic fallback |
| Per-user roadmap completion aggregation | Partial | Progress stored, roadmap values remain `0` |
| Roadmap/task generation from PDFs | Planned | Upload stores content/topics only |
| Embeddings / vector retrieval | Planned | Optional JSONB placeholder only |
| Background ingestion/evaluation queue | Not implemented | Requests are synchronous |
| Refresh-token rotation/revocation | Not implemented | Stateless JWTs, no denylist |
| Distributed rate limiting | Not implemented | Process-local limiter |
| Frontend route migration | Required | See [`../api/client-migration.md`](../api/client-migration.md) |

## Known limitations

1. **Database-dependent routes need Supabase.** Without credentials, roadmap,
   task, progress, quiz, judge task lookup and document persistence paths either
   return `503` or skip persistence. There is no local database fallback.
2. **Roadmap progress is not aggregated.** `completionPercent`, `completedTasks`
   and node `progress` are hard-coded to `0`; the client can read raw progress
   from `/lecture/users/{user_id}/progress`.
3. **Document ingestion does not generate curriculum.** It stores metadata,
   chunks and topics but does not create `roadmap_nodes` or `tasks`.
4. **No vector retrieval.** `document_chunks.embeddings` and
   `roadmap_nodes.outline_embedding` are placeholder columns; nothing computes
   or searches embeddings.
5. **Judge portability depends on the host.** Bubblewrap requires user
   namespaces and the documented Docker seccomp setting. The `process` backend
   is not a production sandbox.
6. **Metrics are coarse.** Max RSS comes from `RUSAGE_CHILDREN` and is
   process-wide; timing includes sandbox startup overhead.
7. **Auth has no revocation.** Logout clears cookies, but copied access/refresh
   tokens remain valid until expiry.
8. **Rate limiting is local.** Multiple workers/replicas do not share counters.
9. **Frontend paths are outdated.** `web/` still calls the old `/api/*` routes
   until the migration document is applied.
10. **No background processing.** Large PDFs and heavy submissions occupy the
    request until complete (bounded by size limits and worker slots).
