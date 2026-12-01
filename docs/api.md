# OffByOne API Reference

Status: **implemented** (this document supersedes the earlier Vietnamese draft,
which described a forward-looking contract). Every endpoint below was verified
against `api/modules/**` and the backend test suite.

Base URL: `http://localhost:8000` (development) — the OpenAPI schema is served at
`/openapi.json` and Swagger UI at `/docs`.

## Conventions

- **Transport:** REST over HTTP/HTTPS, JSON bodies except PDF upload.
- **Envelope:** every JSON response uses one of these shapes:
  ```json
  { "success": true,  "message": "…", "...": "payload fields are merged at top level" }
  { "success": false, "message": "…", "details": { "...": "optional" } }
  ```
  Mapping payloads are merged into the top level for backward compatibility with
  the Next.js client; non-mapping payloads are nested under `data`.
- **Authentication:** send `Authorization: Bearer <accessToken>` or rely on the
  `accessToken` HttpOnly cookie. Access tokens default to 15 minutes; refresh
  tokens default to 7 days.
- **Request id:** every response carries `X-Request-Id`; clients may supply one.
- **Validation errors:** `422` with `details` from Pydantic.
- **Status codes:** `200` success, `201` registration, `400` bad input or
  duplicate account, `401` unauthenticated, `403` forbidden/ownership failure,
  `404` not found, `413` upload too large, `422` unprocessable content, `429`
  login rate-limited, `500` unexpected error, `503` database/judge unavailable.

## Endpoint status

| Endpoint | Status | Notes |
| --- | --- | --- |
| `GET /` | Implemented | Service metadata |
| `GET /health` | Implemented | Liveness + config flags |
| `POST /api/auth/login` | Implemented | Rate limited, bcrypt, JWT |
| `POST /api/auth/register` (alias `/signup`) | Implemented | Atomic user + progress |
| `POST /api/auth/refresh` | Implemented | Cookie or body refresh token |
| `GET /api/auth/me` | Implemented | Requires auth |
| `POST /api/auth/guest` | Implemented | Temporary guest account |
| `POST /api/auth/logout` | Implemented | Clears cookies |
| `GET /api/roadmap` | Implemented | Sanitized node/task tree |
| `GET /api/tasks/{task_id}` | Implemented | Hides quiz keys + private tests |
| `POST /api/quiz/evaluate` | Implemented | Server-side grading |
| `POST /api/code/run` | Implemented | Public tests only |
| `POST /api/code/submit` | Implemented | All tests, persisted |
| `GET /api/progress/{user_id}` | Implemented | Self or admin |
| `PUT /api/progress/{user_id}` | Implemented | Self or admin |
| `POST /api/documents/upload` | Implemented | Admin/tutor PDF OCR |
| `POST /api/tutor/chat` | Implemented | Gemini + Socratic fallback |
| `POST /api/progress/draft` | Planned | Use `PUT /api/progress/{user_id}` with `codeDrafts` |
| `GET /api/progress` | Planned | User id is required in the path |

---

## Health

### `GET /`
```json
{ "status": "online", "service": "OffByOne AI CS Tutor Backend", "version": "2.0.0", "docs_url": "/docs" }
```

### `GET /health`
```json
{ "status": "healthy", "databaseConfigured": true, "judgeConfigured": "bubblewrap" }
```

---

## Authentication

### `POST /api/auth/login`
Request:
```json
{ "email": "student@offbyone.demo", "password": "Demo1234" }
```
Response `200`:
```json
{
  "success": true,
  "message": "Login successful.",
  "accessToken": "<jwt>",
  "user": {
    "id": "uuid",
    "email": "student@offbyone.demo",
    "fullName": "Demo Student",
    "role": "student",
    "accountType": "registered"
  }
}
```
Sets `accessToken` and `refreshToken` HttpOnly cookies. After 5 failures for the
same IP+email, returns `429` with `details.retryAfter` for 300 seconds (both
configurable). Unknown users still perform a bcrypt comparison to reduce timing
leakage.

### `POST /api/auth/register` (alias `POST /api/auth/signup`)
Request:
```json
{ "fullName": "Nguyen Van B", "email": "b@offbyone.demo", "password": "MyPassword123", "confirmPassword": "MyPassword123" }
```
`confirmPassword` is optional. Password must be 8–72 bytes. Response `201` with
the same `accessToken`/`user` shape as login, and both auth cookies.

### `POST /api/auth/refresh`
Uses the `refreshToken` cookie or `{ "refreshToken": "…" }`. Returns a new
`accessToken` and the current `user`, and refreshes the access cookie.

### `GET /api/auth/me`
Requires authentication. Returns `{ "success": true, "user": { … } }`.

### `POST /api/auth/guest`
Creates a `guest` account with an initialized progress row and returns an access
token. Guest accounts have no password hash.

### `POST /api/auth/logout`
Clears the auth cookies. Safe to call without a session.

---

## Roadmap and tasks

### `GET /api/roadmap?document_id=<uuid>` (optional query)
Returns the roadmap for the selected document (falls back to the first document
or a default id). Response payload (merged at top level):
```json
{
  "success": true,
  "message": "Roadmap retrieved.",
  "courseTitle": "CS101 - Data Structures & Algorithms (HCMUS)",
  "title": "CS101 - Data Structures & Algorithms (HCMUS)",
  "completionPercent": 0,
  "unlockedCount": 1,
  "totalCount": 2,
  "totalTasks": 4,
  "documentMeta": { "id": "…", "name": "…", "size": "2.4 MB", "chunks": 48, "status": "indexed", "indexedAt": "…" },
  "knowledgeBase": { "documents": [ … ], "totalDocuments": 1, "ragStatus": "RAG Citations Active" },
  "nodes": [
    {
      "id": "dsa-foundations",
      "shortCode": "01",
      "label": "DSA Foundations",
      "description": "…",
      "complexity": "O(1) / O(N)",
      "prerequisites": [],
      "sequenceOrder": 1,
      "documentId": "…",
      "document_id": "…",
      "socraticProfile": { "…": "…" },
      "status": "current",
      "totalTasks": 2,
      "completedTasks": 0,
      "progress": 0,
      "tasks": [
        { "id": "…", "title": "…", "description": "…", "type": "theory", "status": "current", "sequenceOrder": 1 }
      ]
    }
  ]
}
```
`completionPercent`, `completedTasks` and `progress` are currently `0` because
per-user roadmap progress is not aggregated server-side (partial: the data is
available through `GET /api/progress/{user_id}`).

### `GET /api/tasks/{task_id}`
Returns task `content` merged with metadata. Task `type` is one of `theory`,
`quiz`, `coding`.

- **Quiz:** `explanation`, `correctAnswer`, `correctOption`, `answer`, and every
  `isCorrect` option flag are removed. Grade through `/api/quiz/evaluate`.
- **Coding:** non-public test cases are removed from `testCases`; hidden tests
  stay server-side. `visualization`, `initialCode` and other fields are preserved
  unchanged so the client visualization integration keeps working.
- **Theory:** returned as stored.

### `POST /api/quiz/evaluate`
Request:
```json
{ "taskId": "quiz-1", "selectedOption": "A" }
```
Response:
```json
{
  "success": true,
  "isCorrect": true,
  "selectedOption": "A",
  "correctOption": "A",
  "explanation": "A is correct because…",
  "socraticHint": "…"
}
```
Supports both flat `options` and nested `questions[].options`. `422` when the
answer key is missing; `400` when the task is not a quiz.

---

## Code judge

Both endpoints accept `{ "taskId", "code", "language" }` where `language` is
`C++`/`cpp`/`c++` or `Python`/`python`/`python3`. Source is capped at 64 KiB.

### `POST /api/code/run`
Runs only public/sample tests for fast feedback. No authentication is required.

### `POST /api/code/submit`
Requires authentication. Runs every test (public + hidden), stores a
`code_submissions` row, and marks the task complete on `AC`.

Shared response payload:
```json
{
  "success": true,
  "action": "submit",
  "verdict": "WA",
  "status": "failed",
  "metrics": { "runtimeMs": 42, "memoryMb": "98.9 MB" },
  "passedCount": 3,
  "totalCount": 5,
  "testCases": [
    { "id": 1, "label": "sample", "passed": true, "input": "…", "expected": "…", "actual": "…" },
    { "id": 4, "label": "hidden-1", "passed": false, "input": "", "expected": "", "actual": "", "hidden": true, "error": "WA" }
  ],
  "stdout": "…",
  "errorType": "Wrong Answer",
  "errorTitle": "Wrong Answer on hidden-1",
  "errorMessage": "WA on hidden-1",
  "complexity": { "timeComplexity": "", "spaceComplexity": "", "optimal": true, "optimalNote": "" },
  "submissionId": "uuid",
  "recorded": true
}
```
Verdicts: `AC`, `WA`, `TLE`, `MLE`, `CE`, `RE`. Hidden cases never leak
input/expected/actual. Output comparison is token-based by default
(`API_JUDGE_OUTPUT_COMPARISON`).

Errors: `400` unsupported language/non-coding task, `404` task not found, `422`
empty source or no test cases, `503` no secure sandbox or all judge workers busy.

---

## Progress

Both endpoints require authentication. A student may only access their own
`user_id`; `admin` may access any user.

### `GET /api/progress/{user_id}`
```json
{
  "success": true,
  "userId": "uuid",
  "completedTasks": { "task-1": true },
  "quizAnswers": { "quiz-1": { "selectedOption": "A" } },
  "codeDrafts": { "task-2": { "code": "…" } },
  "hintsRemaining": { "default": 3 },
  "roadmapFlowState": "ready",
  "accountType": "registered",
  "updatedAt": "…"
}
```

### `PUT /api/progress/{user_id}`
Accepts any subset of `completedTasks`, `quizAnswers`, `codeDrafts`,
`hintsRemaining`, `roadmapFlowState`. `roadmapFlowState` accepts `empty`,
`loading`, `ready`, or `populated`. Unknown fields are ignored. Returns
`{ "status": "synced", "userId": "…" }`.

### Client contract change (required)
`web/services/progressService.js` currently calls the old unauthenticated
progress route without credentials. It must:
1. Send `credentials: "include"` or an `Authorization: Bearer` header.
2. Use `/api/progress/{userId}` with the authenticated user's id.

---

## Document ingestion (PDF + selective OCR)

### `POST /api/documents/upload`
Requires `admin` or `tutor`. `multipart/form-data` field `file` must be a PDF up
to `API_OCR_MAX_FILE_MB` (25 MB default).

Processing:
1. Validate the `%PDF-` magic bytes and page count (≤ 500).
2. Extract native text with `pypdf` for every page.
3. OCR **only** pages whose native text is shorter than
   `API_OCR_MIN_TEXT_CHARS` (40 default), rendering with `pypdfium2` and running
   Tesseract.
4. Chunk text (~1000 chars, 100-char overlap) while preserving page numbers.
5. Deduplicate by SHA-256. Persist metadata/chunks to the database when
   `document_chunks` exists; always write a local JSON index under
   `API_OCR_STORAGE_DIR` as fallback.

Response:
```json
{
  "success": true,
  "fileName": "CS101_DSA.pdf",
  "fileSize": "2.4 MB",
  "status": "ready",
  "extractedTopicsCount": 12,
  "courseTitle": "CS101 - Data Structures & Algorithms (HCMUS)",
  "documentId": "uuid",
  "pageCount": 48,
  "chunkCount": 120,
  "ocrUsed": true,
  "duplicate": false,
  "topics": ["Chapter 1 …"],
  "warnings": [],
  "message": "Syllabus extracted and indexed."
}
```
`duplicate: true` is returned when the same content hash was already ingested.
Errors: `400` invalid/non-PDF, `401`/`403` missing role, `413` too large, `422`
scanned PDF with no OCR engine, `500` unexpected failure.

> Roadmap/task generation from the extracted outline is **planned**. This
> endpoint currently stores the document, chunks and detected topic headings; it
> does not create `roadmap_nodes`/`tasks`.

---

## Socratic tutor

### `POST /api/tutor/chat`
Request:
```json
{
  "taskId": "task-1",
  "nodeId": "linked-list",
  "studentCode": "int main(){}",
  "studentMessage": "Why does my traversal loop forever?",
  "errorLog": "optional compiler/runtime output"
}
```
Response:
```json
{ "success": true, "reply": "What happens to your pointer when …?", "source": "gemini" }
```
`source` is `gemini` when `GEMINI_KEY` is configured and the call succeeds, or
`socratic_engine` for the deterministic zero-spoiler fallback (built from the
node's `socratic_profile` progressive hints / invariants). The tutor never
returns a full solution. `404` unknown task; `503` database unavailable.
