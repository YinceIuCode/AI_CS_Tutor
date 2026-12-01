# System Overview

## Runtime shape

The backend is a single FastAPI process. It does not run a separate worker,
queue, scheduler or per-evaluation container. Requests are handled
synchronously, except that PDF extraction is offloaded to Starlette's threadpool
while the HTTP request waits for the result.

```mermaid
flowchart LR
    Web["Next.js client\n(web/, not modified)"]
    API["FastAPI application\nmodules/api/__main__.py"]
    Auth["modules/authenticate"]
    Lecture["modules/lecture"]
    Exercise["modules/exercise"]
    Common["modules/common"]
    DBS["services/database\nDatabaseService facade"]
    Doc["services/document\nPDF + OCR"]
    AI["services/ai\nGemini + fallback"]
    Supabase[("Supabase\nPostgreSQL")]
    Gemini["Gemini REST API\n(optional)"]
    Judge["bubblewrap / process\nsandbox + gcc/g++/python"]
    Runtime["api/runtime/\njudge temp + OCR index"]

    Web -->|HTTP/JSON + cookies| API
    API --> Auth
    API --> Lecture
    API --> Exercise
    Auth --> Common
    Lecture --> Common
    Exercise --> Common
    Auth --> DBS
    Lecture --> DBS
    Exercise --> DBS
    Lecture --> Doc
    Lecture --> AI
    Doc --> Runtime
    Exercise --> Judge
    DBS -->|supabase-py| Supabase
    AI -->|httpx| Gemini
```

External dependencies are optional in different ways:

- Supabase: when `SUPABASE_URL`/`SUPABASE_KEY` are empty, the database client is
  unavailable and database-backed routes return `503`.
- Gemini: when `GEMINI_KEY` is empty or the call fails, the tutor uses a
  deterministic fallback.
- Bubblewrap: when unavailable and the judge backend is `auto`, evaluation
  returns `503`. The `process` backend is an explicit development/test choice.

## Package layout

```text
api/
├── modules/
│   ├── api/__main__.py          # FastAPI app, CORS, middleware, routers, health
│   ├── authenticate/
│   │   ├── login.py             # /authenticate/sessions, profile, guests
│   │   ├── signup.py            # /authenticate/users
│   │   ├── logout.py            # DELETE /authenticate/sessions/current
│   │   ├── deps.py              # get_current_user, require_role, require_self_or_admin
│   │   ├── security.py          # bcrypt, JWT, rate limiting, client IP
│   │   └── service.py           # cookies and shared auth responses
│   ├── common/
│   │   ├── config.py            # Settings and runtime paths
│   │   ├── error.py             # exception hierarchy
│   │   ├── telemetry.py         # logging, request IDs, exception handlers
│   │   ├── request.py           # Pydantic request models
│   │   └── response.py          # success/error envelope, Verdict
│   ├── exercise/
│   │   ├── evaluate.py          # /exercise/runs and /exercise/submissions
│   │   └── sandbox.py           # bubblewrap/process execution boundary
│   └── lecture/
│       ├── roadmap.py           # roadmaps, tasks, quiz attempts, progress
│       ├── ocr.py               # POST /lecture/documents
│       └── tutor.py             # POST /lecture/tasks/{id}/guidance
├── services/
│   ├── ai/client.py             # AIService and Gemini REST call
│   ├── database/                # facade, mixins, consolidated schema, archive
│   └── document/pdf.py          # extraction, OCR, chunking, topics
├── runtime/                     # generated judge/OCR files (git-ignored)
├── tests/
│   ├── module/                  # service/domain tests
│   └── api/                     # HTTP tests
├── Dockerfile
└── pyproject.toml
```

### Test layout

Tests mirror the module/API boundary:

```text
tests/
├── conftest.py                  # shared FastAPI TestClient fixture
├── module/
│   ├── ai_test.py               # AIService and fallback
│   ├── database_test.py         # DatabaseService facade and mixins
│   ├── document_test.py         # PDF extraction and chunking
│   └── evaluate_test.py         # Judge, sandbox and verdict logic
└── api/
    ├── app_api_test.py          # health, CORS, envelopes, request IDs
    ├── auth_api_test.py         # authentication routes
    ├── document_api_test.py     # PDF upload route
    ├── evaluate_api_test.py     # /exercise routes
    ├── roadmap_api_test.py      # /lecture roadmap/task/quiz/progress routes
    └── tutor_api_test.py        # /lecture task guidance route
```

## Component responsibilities

| Component | Responsibility | Main entry points |
| --- | --- | --- |
| `modules/api` | Compose the application, register middleware/routers, expose health | `app`, `read_root`, `health_check` |
| `modules/authenticate` | Credentials, sessions, JWT, cookies, role and ownership checks | `login`, `signup`, `refresh_token_endpoint`, `logout`, `get_current_user`, `require_role`, `require_self_or_admin` |
| `modules/lecture` | Roadmap/task reads, quiz grading, progress, PDF ingestion, tutor HTTP contract | `get_roadmap`, `get_task_detail`, `create_quiz_attempt`, `get_user_progress`, `update_user_progress`, `upload_syllabus_document`, `create_task_guidance` |
| `modules/exercise` | Validate submissions, extract test cases, compile/run them, aggregate verdicts | `run_code`, `submit_code`, `Judge.evaluate` |
| `services/database` | All Supabase access through one facade and domain mixins | `DatabaseService`, `Users`, `Documents`, `Roadmap`, `Progress`, `Submissions`, `CourseGroups`, `DocumentChunks` |
| `services/document` | PDF validation, native text extraction, selective OCR, topics, chunking | `extract_pdf` |
| `services/ai` | Socratic prompt construction, Gemini call, deterministic fallback | `AIService.generate_socratic_guidance` |
| `modules/common` | Settings, request/response schemas, envelopes, logging and exception mapping | `settings`, `success_response`, `error_response`, `configure_logging` |

Dependencies point from modules to services and from both to
`modules/common`. The database, document and AI services do not import routers,
so there is no router/service import cycle.

## Request lifecycle

1. Uvicorn imports `modules.api.__main__:app`. Module import calls
   `configure_logging()` using `API_LOG_LEVEL`.
2. `RequestContextMiddleware` assigns or echoes `X-Request-Id` and logs the
   method, path and final status.
3. `CORSMiddleware` applies the configured origin allow-list with credentials.
4. FastAPI matches a route and validates the body with a model from
   `modules/common/request.py`. Validation failures are handled by a registered
   exception handler and return `422` in the standard error envelope.
5. Protected routes run an authentication dependency, then optionally a role or
   ownership check.
6. The route calls `DatabaseService`, `services.document`, `services.ai` or the
   judge. Expected domain failures are converted with `error_response(...)` or
   raised as `AppException` subclasses.
7. Successful handlers return `success_response(...)`. Dictionary payloads are
   merged into the top level; other payloads are nested under `data`.
8. Unhandled exceptions are logged with the request id and returned as `500`
   without leaking internals.

```mermaid
sequenceDiagram
    participant C as Client
    participant M as RequestContextMiddleware
    participant F as FastAPI router
    participant D as Auth dependency
    participant S as Service / DatabaseService
    C->>M: HTTP request
    M->>M: assign X-Request-Id
    M->>F: dispatch
    F->>F: Pydantic validation
    opt protected route
        F->>D: resolve token
        D-->>F: user or 401/403
    end
    F->>S: call domain operation
    S-->>F: data or domain error
    F-->>M: success/error envelope
    M-->>C: response + X-Request-Id
```

## Data flow

- **Identity:** client credentials → `modules/authenticate` → `DatabaseService`
  (`users`) → JWT + cookies.
- **Course content:** client → `/lecture/roadmaps` or `/lecture/tasks/{id}` →
  `DatabaseService` (`knowledge_documents`, `roadmap_nodes`, `tasks`) → sanitized
  JSON.
- **Evaluation:** client → `/exercise/*` → `DatabaseService.get_task_by_id` →
  `Judge` → sandbox child process → verdict → optional
  `code_submissions`/`user_progress` writes.
- **Document ingestion:** client upload → `/lecture/documents` →
  `services.document.pdf` → local JSON index → optional
  `knowledge_documents`/`document_chunks` writes.
- **Tutoring:** client → `/lecture/tasks/{id}/guidance` → task/node lookup →
  `AIService` → Gemini or fallback → JSON response. No conversation is stored.

## What is not in the architecture

- No Celery, Redis, message broker or background worker.
- No per-evaluation Docker container or Kubernetes job.
- No ORM; Supabase access is direct table/query composition.
- No vector database or embedding retrieval; the optional `embeddings` JSONB
  column and `document_chunks` table are storage placeholders only.
- No server-side roadmap generation from PDFs.
- No WebSocket or server-sent-event channel.
