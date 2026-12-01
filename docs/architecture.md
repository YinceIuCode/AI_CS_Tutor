# Backend Architecture

Status: **implemented** unless a section is explicitly marked *partial* or
*planned*. The backend lives in `api/` and is a FastAPI service that fronts
Supabase, a sandboxed code judge, a PDF/OCR ingestion pipeline and a Socratic
tutor. The Next.js app in `web/` is unchanged by this work.

## 1. System context

```text
┌────────────────────┐      HTTPS / JSON       ┌──────────────────────────────┐
│ Next.js client     │ ──────────────────────▶ │ FastAPI backend (api/)       │
│ (web/, unchanged)  │ ◀────────────────────── │ uvicorn + routers            │
└────────────────────┘   cookies / bearer      └───────────┬──────────────────┘
                                                           │
                       ┌───────────────────────────────────┼──────────────────────┐
                       ▼                                   ▼                      ▼
              ┌─────────────────┐                 ┌─────────────────┐    ┌─────────────────┐
              │ Supabase        │                 │ Judge sandbox    │    │ Gemini API      │
              │ PostgreSQL      │                 │ bubblewrap       │    │ (optional)      │
              │ (6 core tables) │                 │ gcc/g++/python   │    │                 │
              └─────────────────┘                 └─────────────────┘    └─────────────────┘
```

All runtime configuration flows through `modules/common/config.py:Settings`.
Modules never read `os.environ` directly.

## 2. Package layout

```text
api/
├── modules/
│   ├── api/__main__.py          # app factory wiring, CORS, routers, health
│   ├── authenticate/            # login/signup/refresh/guest/logout, JWT, deps
│   ├── common/                  # config, errors, responses, requests, observability
│   ├── exercise/                # judge engine, sandbox, HTTP endpoints
│   └── lecture/                 # roadmap/tasks/quiz/progress, OCR, tutor
├── services/
│   ├── ai/client.py             # Gemini client + deterministic fallback
│   ├── database/                # Facade + domain mixins, schema.sql, migrations
│   └── document/pdf.py          # pypdf extraction, selective OCR, chunking
├── runtime/                     # generated judge temp dirs and OCR indexes
├── tests/
│   ├── module/                  # direct service/domain tests
│   └── api/                     # HTTP tests against the FastAPI app
├── Dockerfile                   # backend + bubblewrap + gcc/g++ + tesseract
└── pyproject.toml
```

### Test layout

Tests follow the module/API boundary and use the same basename as the unit under
test:

```text
tests/
├── conftest.py                  # shared FastAPI TestClient fixture
├── module/
│   ├── ai_test.py               # services/ai/client.py
│   ├── database_test.py         # services/database/*
│   ├── document_test.py         # services/document/pdf.py
│   └── evaluate_test.py         # modules/exercise/{evaluate,sandbox}.py
└── api/
    ├── app_api_test.py          # health, CORS, envelopes, request ids
    ├── auth_api_test.py         # /api/auth/*
    ├── document_api_test.py     # /api/documents/*
    ├── evaluate_api_test.py     # /api/code/*
    ├── roadmap_api_test.py      # /api/roadmap, /api/tasks, /api/quiz, /api/progress
    └── tutor_api_test.py        # /api/tutor/*
```

Module tests must not depend on the HTTP layer; API tests exercise the real
FastAPI app with dependency-injected fakes for the database and providers.

### Request lifecycle
1. `RequestContextMiddleware` assigns/propagates `X-Request-Id` and logs method,
   path and status without logging bodies.
2. CORS runs with an explicit origin allow-list and credentials enabled.
3. Routers validate payloads with Pydantic models from `common/request.py`.
4. Expected failures use `common/error.py` exceptions or explicit
   `error_response(...)`; all errors share one JSON envelope.
5. Unhandled exceptions are logged with the request id and returned as `500`
   without leaking internals.

## 3. Configuration

`Settings` (pydantic-settings, `.env` + environment) validates:

- **Auth:** `API_JWT_KEY` (≥ 32 chars recommended), algorithm (`HS256/384/512`),
  access/refresh TTLs, cookie flags, login rate-limit thresholds.
- **CORS:** `ALLOWED_ORIGINS` comma-separated.
- **Judge:** backend (`auto|bubblewrap|process`), time/memory/CPU/PID/output
  limits, worker slots, temp dir, output comparison mode.
- **OCR:** file/page limits, minimum native text before OCR, language, render
  scale, chunk size/overlap, storage directory.
- **AI:** `GEMINI_KEY`, model, timeout.
- **Logging:** `API_LOG_LEVEL`.

Invalid enum values fail fast at startup. `.env.example` documents every key.

## 4. Authentication and authorization

- Passwords: bcrypt cost 12, 8–72 byte input. Legacy seeded
  `offbyone_demo_hash::…` values are accepted once and upgraded to bcrypt on
  successful login; plaintext storage is never supported.
- Tokens: HS256 JWTs with `sub`, `email`, `role`, `accountType`, `type`
  (`access`/`refresh`), `iat`, `exp`, and a unique `jti`.
- Transport: `Authorization: Bearer …` **or** HttpOnly `accessToken` cookie.
  Refresh tokens are accepted from the `refreshToken` cookie or request body.
- Timing mitigation: unknown users are checked against a fixed dummy bcrypt hash
  so response time does not reveal account existence.
- Rate limiting: in-process per-(IP,email) failure counter; 5 failures lock for
  300 seconds by default and return `429` with `retryAfter`.
- Authorization dependencies: `get_current_user`, `require_role(...)` (used for
  admin/tutor PDF uploads), and `require_self_or_admin(...)` (progress).
- Login/signup/guest set cookies; logout clears them. Cookie `Secure`,
  `SameSite` and `Domain` are configurable.

## 5. Database layer

`DatabaseService` is a **Facade over domain mixins**:

| Mixin | Tables | Highlights |
| --- | --- | --- |
| `Users` | `users`, `user_progress` | `create_user_with_progress` (compensating delete), email normalization |
| `Documents` | `knowledge_documents` | content-hash lookup, CRUD |
| `Roadmap` | `roadmap_nodes`, `tasks` | document filtering, bulk upsert, task lookup |
| `Progress` | `user_progress` | partial updates, mark complete, hint decrement |
| `Submissions` | `code_submissions` | run/submit history |
| `CourseGroups` | `course_groups` (optional) | reusable syllabus containers |
| `DocumentChunks` | `document_chunks` (optional) | RAG chunks |

- Callable as class methods (thread-safe lazy singleton) or injected instances
  (`DatabaseService(client=fake)`) for tests.
- Errors are translated: `DatabaseUnavailableError`, `DatabaseQueryError`,
  `DuplicateRecordError` (PostgreSQL `23505`).
- Inputs are copied before mutation (no caller-side side effects).

See `docs/database/` for schema, migrations and deployment reality.

## 6. Code judge

### Execution path
1. Router validates `taskId`, `code`, `language`; task must be `coding`.
2. `extract_test_cases` reads `content.testCases` (or `content.problem.examples`),
   marking hidden cases.
3. `Judge.evaluate` validates source, compiles **once**, then runs each test case
   in the sandbox and aggregates the worst verdict.
4. `/api/code/run` uses public cases only and requires no auth. `/api/code/submit`
   uses all cases, requires auth, persists a `code_submissions` row and marks the
   task complete on `AC`.

### Sandbox boundary — implemented
`modules/exercise/sandbox.py` runs commands inside **bubblewrap**, inside the
backend container (no per-evaluation Docker container):

- `--unshare-all --unshare-user --disable-userns` → fresh user, PID, network,
  IPC, UTS, cgroup and mount namespaces.
- `--die-with-parent --new-session --clearenv --hostname judge --cap-drop ALL`.
- Read-only binds of `/usr`, `/usr/local`, `/lib`, `/lib64`, `/bin`, `/sbin` and
  selected `/etc` files; `/proc`, `/dev`, private `/tmp`; submission workdir at
  `/w`; output binary directory at `/b`; I/O files under `/io`.
- Shell wrapper sets `ulimit -t` (CPU seconds), `-v` (virtual memory), `-f` (file
  size), `-u` (processes), `-n` (open files), `-c 0` (no core dumps).
- CPU affinity pins each child to `API_JUDGE_CPUS` (default 1) logical CPU.
- Memory defaults: 256 MB per run, 512 MB for compilation.
- Stdout/stderr are size-bounded; output overflow yields a bounded failure.
- Timeouts kill the whole process group.

The `process` backend applies the same rlimits and affinity but **no** namespace
or filesystem isolation. It exists only for local development and tests and is
never auto-selected.

### Verdicts
`AC` (accepted), `WA` (wrong answer), `TLE` (time), `MLE` (memory), `CE`
(compilation), `RE` (runtime). Classification handles signal exits, allocator
messages, output limits and timeout races.

### Deployment requirements
Build `api/Dockerfile`. The container includes `bubblewrap`, `gcc`, `g++` and
Tesseract. Docker's default seccomp profile blocks unprivileged user namespaces
on many hosts, so run with `--security-opt seccomp=unconfined` (or a narrower
custom profile that allows `clone` with `CLONE_NEWUSER`). Do **not** use
`--privileged`.

## 7. PDF ingestion and selective OCR

`services/document/pdf.py` + `modules/lecture/ocr.py`:

1. Require an `admin`/`tutor` session and a `.pdf` upload ≤ 25 MB.
2. Verify `%PDF-` magic and page count (≤ 500).
3. Extract native text per page with `pypdf`.
4. OCR only pages below `API_OCR_MIN_TEXT_CHARS` using `pypdfium2` rendering and
   Tesseract; OCR failures are isolated per page.
5. Normalize text, detect topic headings, and chunk (~1000 chars / 100 overlap)
   while preserving page numbers.
6. Compute SHA-256 for deduplication.
7. Persist metadata/chunks to Supabase when configured and the optional tables
   exist; always write a local JSON index under `API_OCR_STORAGE_DIR` as the
   fallback. Missing extension columns trigger a retry with the core schema.

*Planned:* automatically generating `roadmap_nodes` and `tasks` from the
extracted outline, plus embedding generation for retrieval. The current endpoint
stores content and topics only.

## 8. Socratic tutor

`services/ai/client.py` calls Gemini's `generateContent` REST API with a strict
system prompt: no complete solutions, at most two questions, ≤ 180 words. If
`GEMINI_KEY` is absent or the provider errors/times out, it returns a
deterministic fallback built from the node's `socratic_profile`
(`progressiveHints`, then `keyInvariants`). The response always reports its
`source`.

## 9. Observability and operations

- Structured-ish logs with request id, method, path and status.
- `GET /health` exposes database configuration and judge backend without secrets.
- Docker `HEALTHCHECK` hits `/health`.
- Tests avoid network/database access via dependency injection and mocks.

## 10. Known limitations

- Roadmap `completionPercent`/node progress are not aggregated per user yet
  (partial).
- The judge relies on seeded `testCases` having real stdin/stdout fixtures;
  descriptive placeholders correctly produce `WA`.
- Rate limiting is per-process memory; use a shared store for multi-replica
  deployments (planned).
- Embeddings/vector search are not implemented; chunks store optional JSONB
  embeddings for a later pgvector migration (planned).
- The frontend must be updated for authenticated progress sync and server-side
  quiz grading (see `docs/api.md`).
