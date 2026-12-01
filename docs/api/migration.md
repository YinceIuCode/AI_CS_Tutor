# Client Migration: Route Refactor

Status: **required for the existing `web/` client**. The backend routes were
refactored to module-scoped REST resources. The frontend was not modified by
this work, so it must be updated to the contracts below.

No compatibility aliases remain. Requests to the old paths return `404` (or
`405` where the path exists with a different method).

## Authentication

| Old | New |
| --- | --- |
| `POST /api/auth/login` | `POST /authenticate/sessions` |
| `POST /api/auth/register` | `POST /authenticate/users` |
| `POST /api/auth/signup` | `POST /authenticate/users` |
| `POST /api/auth/refresh` | `PATCH /authenticate/sessions/current` |
| `POST /api/auth/logout` | `DELETE /authenticate/sessions/current` |
| `GET /api/auth/me` | `GET /authenticate/users/me` |
| `POST /api/auth/guest` | `POST /authenticate/guests` |

Request and response bodies are unchanged. The only method changes are refresh
(`POST` → `PATCH`) and logout (`POST` → `DELETE`). The `/register` alias is
gone; use `/authenticate/users`.

## Lecture

| Old | New |
| --- | --- |
| `GET /api/roadmap` | `GET /lecture/roadmaps` |
| `GET /api/tasks/{task_id}` | `GET /lecture/tasks/{task_id}` |
| `POST /api/quiz/evaluate` | `POST /lecture/tasks/{task_id}/quiz-attempts` |
| `GET /api/progress/{user_id}` | `GET /lecture/users/{user_id}/progress` |
| `PUT /api/progress/{user_id}` | `PATCH /lecture/users/{user_id}/progress` |
| `POST /api/documents/upload` | `POST /lecture/documents` |
| `POST /api/tutor/chat` | `POST /lecture/tasks/{task_id}/guidance` |

### Quiz attempt body

The task id moved into the path:

```diff
- POST /api/quiz/evaluate
- { "taskId": "quiz-1", "selectedOption": "A" }
+ POST /lecture/tasks/quiz-1/quiz-attempts
+ { "selectedOption": "A" }
```

### Tutor guidance body

The task id moved into the path; the request body keeps the remaining fields:

```diff
- POST /api/tutor/chat
- { "taskId": "task-1", "studentMessage": "Why?" }
+ POST /lecture/tasks/task-1/guidance
+ { "studentMessage": "Why?" }
```

`taskId` is ignored by the new request model if an old client still sends it,
but the path must contain the task id.

### Progress

Use the authenticated user's id in the path. The update method is now `PATCH`.
The request body is unchanged (any subset of `completedTasks`, `quizAnswers`,
`codeDrafts`, `hintsRemaining`, `roadmapFlowState`). `fileName`, `fileSize` and
`accountType` are accepted but ignored.

## Exercise

| Old | New |
| --- | --- |
| `POST /api/code/run` | `POST /exercise/runs` |
| `POST /api/code/submit` | `POST /exercise/submissions` |

Bodies and response payloads are unchanged apart from the `action` value already
returned by the backend (`run` / `submit`).

## Credentials and cookies

Protected calls must send either:

- `Authorization: Bearer <accessToken>`, or
- cookies with `credentials: "include"` (fetch) / `withCredentials: true`
  (axios).

The progress service in particular previously called an unauthenticated route.
It must now target `/lecture/users/{userId}/progress` with credentials, where
`userId` is the authenticated user's id.

## Response envelope

The envelope is unchanged: mapping payloads are merged at the top level and
non-mapping payloads are nested under `data`. Error responses continue to use
`{ "success": false, "message": "...", "details": ... }`.

## CORS

If the client origin is not already in `ALLOWED_ORIGINS`, add it. The default
development origins are `http://localhost:3000` and
`http://127.0.0.1:3000`.
