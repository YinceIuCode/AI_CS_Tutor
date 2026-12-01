# API Documentation

Status: **implemented**. This directory describes the HTTP contract exposed by
`api/modules/api/__main__.py` and the routers under `api/modules/`. Every route
was verified against the running FastAPI application and the API test suite.

The authoritative machine-readable contract is the OpenAPI schema served at
`/openapi.json` (Swagger UI at `/docs`). This directory explains that contract,
its conventions and the client changes required by the route refactor.

## Documents

| File | Purpose |
| --- | --- |
| [`conventions.md`](conventions.md) | Envelope, HTTP methods, status codes, validation and naming rules |
| [`authentication.md`](authentication.md) | Sessions, registration, refresh, logout, guest accounts and authorization |
| [`lecture.md`](lecture.md) | Documents, roadmaps, tasks, quiz attempts, progress and tutor guidance |
| [`exercise.md`](exercise.md) | Code runs and graded submissions |
| [`client-migration.md`](client-migration.md) | Old-to-new route mapping required in `web/` |

## Resource model

Routes are grouped by the backend module that owns them. The prefixes are not
generic: they are the existing package names `authenticate`, `lecture` and
`exercise`.

```text
/authenticate
├── /sessions                    POST    create a session (login)
├── /sessions/current            PATCH   refresh the current access token
│                                DELETE  clear the current session cookies
├── /users                       POST    register a user
├── /users/me                    GET     read the authenticated profile
└── /guests                      POST    create a temporary guest account

/lecture
├── /documents                   POST    ingest a PDF syllabus
├── /roadmaps                    GET     read the skill tree
├── /tasks/{task_id}             GET     read a sanitized task
├── /tasks/{task_id}/quiz-attempts POST  grade one quiz answer
├── /tasks/{task_id}/guidance    POST    request Socratic tutor guidance
└── /users/{user_id}/progress    GET     read learning progress
                                 PATCH   update learning progress

/exercise
├── /runs                        POST    execute public test cases
└── /submissions                 POST    execute all cases and persist the result
```

`GET /` and `GET /health` are service-level routes registered directly on the
application, not under a module prefix.

## Endpoint index

| Method | Path | Authentication | Authorization |
| --- | --- | --- | --- |
| `GET` | `/` | None | Public |
| `GET` | `/health` | None | Public |
| `POST` | `/authenticate/sessions` | None | Public |
| `POST` | `/authenticate/users` | None | Public |
| `POST` | `/authenticate/guests` | None | Public |
| `PATCH` | `/authenticate/sessions/current` | Refresh token | Token owner |
| `DELETE` | `/authenticate/sessions/current` | None | Public |
| `GET` | `/authenticate/users/me` | Access token | Authenticated user |
| `GET` | `/lecture/roadmaps` | None | Public |
| `GET` | `/lecture/tasks/{task_id}` | None | Public |
| `POST` | `/lecture/tasks/{task_id}/quiz-attempts` | None | Public |
| `POST` | `/lecture/tasks/{task_id}/guidance` | None | Public |
| `GET` | `/lecture/users/{user_id}/progress` | Access token | Self or `admin` |
| `PATCH` | `/lecture/users/{user_id}/progress` | Access token | Self or `admin` |
| `POST` | `/lecture/documents` | Access token | `admin` or `tutor` |
| `POST` | `/exercise/runs` | None | Public |
| `POST` | `/exercise/submissions` | Access token | Authenticated user |

## Explicitly not implemented

The backend does **not** expose endpoints for:

- generating `roadmap_nodes` or `tasks` from an uploaded PDF;
- vector or embedding search over `document_chunks`;
- per-user roadmap completion aggregation;
- background job status, queues or cancellation;
- draft-only progress submission as a separate resource.

Those capabilities are either absent or only partially represented in stored
data. See [`../architecture/operations.md`](../architecture/operations.md) for
the implementation status.

## Base URL

Development: `http://localhost:8000`. The Next.js client reads the backend URL
from `NEXT_PUBLIC_API_URL`; no API prefix such as `/api` is added globally.
