# Lecture API

The `/lecture` prefix is implemented by three routers in
`modules/lecture/`:

| File | Routes |
| --- | --- |
| `roadmap.py` | `/roadmaps`, `/tasks/{task_id}`, `/tasks/{task_id}/quiz-attempts`, `/users/{user_id}/progress` |
| `ocr.py` | `/documents` |
| `tutor.py` | `/tasks/{task_id}/guidance` |

Tutor guidance has its own deep-dive in [`../architecture/ai-tutor.md`](../architecture/ai-tutor.md);
this page documents its HTTP contract.

## `GET /lecture/roadmaps`

Query parameter: `document_id` (optional, snake_case).

Returns the sanitized roadmap for a document. If `document_id` is absent or
unknown, the handler falls back to the first document returned by
`DatabaseService.get_documents()` and finally to a fixed default UUID.

Success `200` (mapping payload merged at the top level):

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
  "documentMeta": {
    "id": "uuid",
    "name": "CS101_DSA_Syllabus_HCMUS.pdf",
    "size": "2.4 MB",
    "chunks": 48,
    "status": "indexed",
    "indexedAt": "2026-10-30T10:30:00Z"
  },
  "knowledgeBase": {
    "documents": ["...same shape as documentMeta..."],
    "totalDocuments": 1,
    "ragStatus": "RAG Citations Active"
  },
  "nodes": [
    {
      "id": "dsa-foundations",
      "shortCode": "01",
      "label": "DSA Foundations",
      "description": "Core foundations",
      "complexity": "O(1) / O(N)",
      "prerequisites": [],
      "sequenceOrder": 1,
      "documentId": "uuid",
      "document_id": "uuid",
      "socraticProfile": { "primarySlideReference": "Slide 1" },
      "status": "current",
      "totalTasks": 2,
      "completedTasks": 0,
      "progress": 0,
      "tasks": [
        {
          "id": "task-uuid",
          "title": "Read the theory",
          "description": "Read the theory",
          "type": "theory",
          "status": "current",
          "sequenceOrder": 1
        }
      ]
    }
  ]
}
```

Implementation details:

- Node `status` is `current` when the node has no prerequisites and `locked`
  otherwise.
- The first task of each node is `current`; the remaining tasks are `locked`.
- `completionPercent`, `completedTasks` and `progress` are always `0`. Per-user
  roadmap aggregation is **not implemented**; raw progress is available from
  the progress route below.
- `courseTitle` is derived from the document filename. Filenames containing
  `oop` or `cs102` map to the CS102 title; `dsa` or `cs101` map to the CS101
  title; other names are humanized.
- Any `DatabaseError` returns `503`.

## `GET /lecture/tasks/{task_id}`

Returns the task `content` object merged with task metadata. `type` is one of
`theory`, `quiz` or `coding`.

Sanitization is performed before returning:

- **Quiz:** removes `explanation`, `correctAnswer`, `correctOption`, `answer`
  and every `isCorrect`/`is_correct` flag from flat `options` and nested
  `questions[].options`.
- **Coding:** keeps only test cases where `isPublic`/`is_public` is true. Hidden
  cases never reach the client. `initialCode`, `visualization` and all other
  content fields are preserved so the client visualization integration keeps
  working.
- **Theory:** returned as stored.

Success `200` carries the standard envelope and the task fields at the top
level. Errors: `404` unknown task; `503` database unavailable.

## `POST /lecture/tasks/{task_id}/quiz-attempts`

Grades one answer without revealing the key.

Request:

```json
{ "selectedOption": "A" }
```

The `task_id` is in the path; there is no `taskId` body field.

Success `200`:

```json
{
  "success": true,
  "message": "Quiz evaluated.",
  "isCorrect": true,
  "selectedOption": "A",
  "correctOption": "A",
  "explanation": "A is correct because...",
  "socraticHint": "Remember the invariant..."
}
```

The handler supports both a flat `options` list and nested
`questions[].options`. It reads `isCorrect` (or `is_correct`) from the stored
content and picks the explanation from the question, the content, or the
`hints.correct` / `hints.incorrect` fallback.

Errors:

- `404` unknown task;
- `400` task is not a quiz;
- `422` `selectedOption` fails validation or the answer key is missing;
- `503` database unavailable.

## `GET /lecture/users/{user_id}/progress`

Requires an access token. A caller may read their own progress; an `admin` may
read any user. Any other caller receives `403`.

Success `200`:

```json
{
  "success": true,
  "message": "Progress retrieved.",
  "userId": "uuid",
  "completedTasks": { "task-1": true },
  "quizAnswers": { "quiz-1": { "selectedOption": "A" } },
  "codeDrafts": { "task-2": { "code": "int main(){}" } },
  "hintsRemaining": { "default": 3 },
  "roadmapFlowState": "ready",
  "accountType": "registered",
  "updatedAt": "2026-10-30T10:30:00Z"
}
```

Missing database columns are replaced by empty objects and
`roadmapFlowState` defaults to `ready`. Errors: `401` missing/invalid token;
`403` ownership failure; `503` database unavailable.

## `PATCH /lecture/users/{user_id}/progress`

Requires an access token and the same self-or-admin rule.

Request (any subset):

```json
{
  "completedTasks": { "task-1": true },
  "quizAnswers": { "quiz-1": { "selectedOption": "A" } },
  "codeDrafts": { "task-2": { "code": "int main(){}" } },
  "hintsRemaining": { "default": 2 },
  "roadmapFlowState": "populated"
}
```

Validation:

- `hintsRemaining` values must be non-negative integers;
- `roadmapFlowState` must be `empty`, `loading`, `ready` or `populated`;
- unknown fields are ignored.

`fileName`, `fileSize` and `accountType` exist on the request model for client
compatibility but are **not persisted** by this handler. The handler maps the
remaining camelCase fields to the database columns `completed_tasks`,
`quiz_answers`, `code_drafts`, `hints_remaining` and `roadmap_flow_state`, then
calls `DatabaseService.upsert_user_progress`.

Success `200`:

```json
{
  "success": true,
  "message": "Progress synced.",
  "status": "synced",
  "userId": "uuid"
}
```

Errors: `400` invalid validator values become `422` through the shared
validation handler; `401`/`403` as above; `500` when the upsert returns false;
`503` database unavailable.

## `POST /lecture/documents`

Requires `admin` or `tutor`. `multipart/form-data` field `file` must be a PDF.
The default limit is `API_OCR_MAX_FILE_MB=25`.

Processing:

1. Sanitize the filename and require a `.pdf` extension.
2. Read at most `limit + 1` bytes; larger files return `413`.
3. Run `services.document.pdf.extract_pdf` in a threadpool.
4. Verify `%PDF-`, page count (`API_OCR_MAX_PAGES`, default 500) and extract
   native text with `pypdf`.
5. OCR only pages whose native text is shorter than
   `API_OCR_MIN_TEXT_CHARS` (default 40), rendering with `pypdfium2` and running
   Tesseract.
6. Normalize text, detect topic headings, chunk by page and compute SHA-256.
7. Deduplicate through the local JSON index and the optional
   `content_hash` column.
8. Persist metadata and chunks when the database is configured; always write
   the local JSON index under `API_OCR_STORAGE_DIR`.

Success `200`:

```json
{
  "success": true,
  "message": "Syllabus extracted and indexed.",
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
  "topics": ["Chapter 1 ..."],
  "warnings": []
}
```

A previously ingested content hash returns the stored metadata with
`duplicate: true` and message `Syllabus already ingested.`.

Errors: `400` non-PDF/invalid PDF; `401` missing token; `403` role failure;
`413` too large; `422` OCR required but unavailable; `500` unexpected failure.

The endpoint does **not** generate `roadmap_nodes` or `tasks`. That remains
planned. See [`../architecture/document-processing.md`](../architecture/document-processing.md).

## `POST /lecture/tasks/{task_id}/guidance`

Returns Socratic guidance for a task. The task id is in the path.

Request (all fields except `studentMessage` are optional):

```json
{
  "nodeId": "linked-list",
  "studentCode": "int main(){}",
  "studentMessage": "Why does my traversal loop forever?",
  "errorLog": "optional compiler/runtime output"
}
```

Success `200`:

```json
{
  "success": true,
  "message": "Tutor response generated.",
  "reply": "What happens to your pointer when ...?",
  "source": "gemini"
}
```

`source` is `gemini` when `GEMINI_KEY` is configured and the provider call
succeeds, otherwise `socratic_engine` for the deterministic fallback. Errors:
`404` unknown task; `503` database unavailable.
