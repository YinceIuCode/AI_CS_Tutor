# API Conventions

These rules are implemented by `modules/common/response.py`,
`modules/common/observability.py`, `modules/common/request.py` and the routers.

## Transport

- HTTP/HTTPS with JSON request and response bodies.
- The only non-JSON request body is `POST /lecture/documents`, which uses
  `multipart/form-data` with a `file` field.
- There is no global API prefix. Resource paths start with the owning module
  name (`/authenticate`, `/lecture`, `/exercise`).

## Resource naming

- Paths use plural nouns for collections (`/sessions`, `/users`, `/documents`,
  `/roadmaps`, `/tasks`, `/quiz-attempts`, `/runs`, `/submissions`).
- A single resource is addressed by an identifier in the path
  (`/lecture/tasks/{task_id}`).
- Nested resources are used only where ownership is real: a quiz attempt and
  tutor guidance belong to a task, and progress belongs to a user.
- HTTP methods follow their normal meaning:
  - `GET` reads;
  - `POST` creates a resource or starts resource-oriented processing;
  - `PATCH` partially updates an existing resource;
  - `DELETE` removes the current session.
- Long-running work is still represented as a resource operation rather than an
  action verb: code evaluation is a `run` or `submission`, and quiz grading is a
  `quiz-attempt`.

## Response envelope

Every JSON response is produced by `success_response(...)` or
`error_response(...)`.

Success:

```json
{
  "success": true,
  "message": "Human-readable message",
  "...": "payload fields"
}
```

The implementation merges dictionary payloads into the top level for backward
compatibility with the existing Next.js client. Non-dictionary payloads are
placed under `data`. There is no `data` wrapper around mapping payloads.

Error:

```json
{
  "success": false,
  "message": "Human-readable message",
  "details": { "...": "optional" }
}
```

`details` is present for validation errors, login lockouts and the unhandled
error handler. The unhandled handler includes `details.requestId`.

## HTTP status codes

| Code | Use in this backend |
| --- | --- |
| `200` | Successful read, login, refresh, logout, guest creation, upload, run or submission |
| `201` | Successful user registration (`POST /authenticate/users`) |
| `400` | Invalid input, duplicate account, non-quiz task or non-coding task |
| `401` | Missing/invalid access or refresh token |
| `403` | Authenticated but not allowed (role or ownership) |
| `404` | Unknown route, task or user |
| `413` | Uploaded PDF exceeds the configured size limit |
| `422` | Pydantic validation failure, empty source, missing test cases, missing quiz key or OCR unavailable |
| `429` | Login rate limit / lockout |
| `500` | Unexpected server error or failed persistence |
| `503` | Database unavailable, judge unavailable, no secure sandbox or all judge workers busy |

## Authentication transport

Protected endpoints accept either:

- `Authorization: Bearer <accessToken>`, or
- the `accessToken` HttpOnly cookie (`access_token` is also accepted as a
  fallback name).

The refresh operation accepts the `refreshToken` cookie (`refresh_token` is also
accepted) or a JSON body `{ "refreshToken": "…" }`.

Access tokens default to 15 minutes and refresh tokens to 7 days. See
[`authentication.md`](authentication.md).

## Request IDs

`RequestContextMiddleware` reads `X-Request-Id` or generates a UUID hex value,
stores it on `request.state.request_id`, logs it with method/path/status and
returns it as the `X-Request-Id` response header. Request and response bodies
are not logged.

## Validation

Routers use Pydantic models from `modules/common/request.py`. Unknown fields are
ignored (`extra="ignore"`) so older clients do not fail when sending removed
fields. Validation failures are handled by
`observability.register_exception_handlers` and return `422` with the Pydantic
error list in `details`.

## CORS

`CORSMiddleware` allows the comma-separated origins in `ALLOWED_ORIGINS`
(default `http://localhost:3000,http://127.0.0.1:3000`) with credentials. It
allows `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` and the headers
`Authorization`, `Content-Type`, `X-Request-Id`; the response exposes
`X-Request-Id`.
