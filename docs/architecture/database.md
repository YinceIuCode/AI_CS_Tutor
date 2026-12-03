# Database Layer

All database access goes through `services/database/`. The schema itself is
documented in [`../database/schema.md`](../database/schema.md); this page focuses
on the access layer and how the application uses it.

## Facade and mixins

`DatabaseService` is a facade composed from domain mixins:

| Mixin | File | Tables / concern | Main methods |
| --- | --- | --- | --- |
| `Users` | `users.py` | `users`, `user_progress` | `get_user_by_email`, `get_user_by_id`, `create_user`, `update_user_password`, `delete_user`, `create_user_with_progress` |
| `Documents` | `documents.py` | `knowledge_documents` | `get_documents`, `get_document_by_id`, `get_document_by_content_hash`, `create_document`, `update_document`, `delete_document` |
| `Roadmap` | `roadmap.py` | `roadmap_nodes`, `tasks` | `get_roadmap_nodes`, `get_roadmap_node_by_id`, `get_tasks_for_roadmap`, `get_tasks_by_node_ids`, `get_task_by_id`, create/bulk helpers |
| `Progress` | `progress.py` | `user_progress` | `get_user_progress`, `upsert_user_progress`, `update_code_draft`, `mark_task_completed`, `decrement_hint` |
| `Submissions` | `submissions.py` | `code_submissions` | `record_submission`, `get_submissions_by_user`, `get_submission_by_id` |
| `CourseGroups` | `courses.py` | `course_groups` (extension) | CRUD and syllabus-hash lookup |
| `DocumentChunks` | `chunks.py` | `document_chunks` (extension) | `get_chunks_by_document`, `create_chunks`, `delete_chunks_by_document` |

The facade inherits all mixins:

```python
class DatabaseService(
    Users, Documents, Roadmap, Progress, Submissions, CourseGroups, DocumentChunks
):
    ...
```

## Class-level and injected usage

Two access styles are supported by the `_ClassOrInstanceMethod` descriptor in
`base.py`:

```python
# Class-level facade: lazily creates and caches one default instance.
DatabaseService.get_task_by_id(task_id)

# Injected instance for tests or explicit wiring.
service = DatabaseService(client=fake_supabase_client)
service.get_task_by_id(task_id)
```

`_get_default_instance()` uses a double-checked lock, so the default instance is
thread-safe. `reset_default_instance()` clears the cache; tests call it to
isolate state.

The Supabase client is created lazily by `_create_supabase_client()`:

- returns `None` when `SUPABASE_URL` or `SUPABASE_KEY` is missing;
- imports `supabase.create_client` only when configured;
- logs and returns `None` if client creation fails.

Any operation without a client raises `DatabaseUnavailableError`.

## Error translation

`_BaseDatabase._execute_query` wraps Supabase query execution:

| Situation | Raised error |
| --- | --- |
| No client | `DatabaseUnavailableError` |
| Any client/transport/SQL exception | `DatabaseQueryError` |
| PostgreSQL unique violation (`23505`, `duplicate key`, `unique constraint`) | `DuplicateRecordError` |

Routers translate these into `503` (unavailable) or `500`/`400`
(query/duplicate) responses. Judge persistence and post-AC progress updates are
best-effort: they log failures instead of failing the grading response.

## Query helpers

The base class provides small compositions over the Supabase query builder:

- `_get_one`, `_get_many`;
- `_insert_one`;
- `_update_one`, `_update_and_return_one`;
- `_upsert_one`, `_upsert_many`;
- `_delete_one`.

Inputs are copied before mutation where relevant (`create_user`, `create_document`,
`update_document`), so callers do not observe unexpected side effects.

## Important workflows

### User creation with initial progress

`Users.create_user_with_progress` implements a compensating transaction:

1. Insert the `users` row.
2. Build the initial `user_progress` payload:
   `completed_tasks={}`, `quiz_answers={}`, `code_drafts={}`,
   `hints_remaining={"default": 3}`.
3. Upsert `user_progress` by `user_id`.
4. If the upsert raises or returns false, delete the newly created user and
   re-raise.

This is used by both registration and guest creation. There is no database
transaction; the compensating delete is best-effort and is logged if it fails.

### Progress updates

`PATCH /lecture/users/{user_id}/progress` maps camelCase request fields to
database columns and calls `upsert_user_progress`. The `user_id` is always
included in the payload. `mark_task_completed` and `decrement_hint` provide
targeted updates for the judge and hint flows.

### Submission persistence

`/exercise/submissions` calls `record_submission` with the source, language,
verdict-derived status, counts, runtime/memory strings, stdout, error details
and masked test-case results. A `DatabaseError` is logged and the API returns
`recorded=false` rather than failing the evaluation.

### Document persistence

Document ingestion calls `create_document` and `create_chunks`. The document
payload is tried first with optional columns (`content_hash`, `page_count`,
`ocr_used`) and retried with the six core columns if that fails. Chunk insertion
is best-effort; the local JSON index remains the fallback.

## Optional schema and tolerance

The deployed Supabase snapshot has six core tables:

`users`, `knowledge_documents`, `roadmap_nodes`, `tasks`, `user_progress`,
`code_submissions`.

The consolidated schema in `api/services/database/schema.sql` contains all of
these objects. An older deployment may still have only the six core tables, so
the backend treats the following as optional extensions:

- `course_groups` and `document_chunks` tables;
- `knowledge_documents.content_hash`, `page_count`, `ocr_used`,
  `course_group_id`;
- `roadmap_nodes.course_group_id`, `grounding_status`, `retrieval_query`,
  `outline_embedding`.

Because these are additive, callers must tolerate their absence:

- `get_document_by_content_hash` failures are treated as “not a duplicate” and
  ingestion falls back to the core document payload;
- `create_chunks` failures are logged and chunks stay in the local JSON index;
- roadmap queries simply receive fewer columns and serialize available values.

## Initialization and schema management

There is no migration runner in the application. The schema artifacts live at:

- `api/services/database/schema.sql` — consolidated schema for fresh databases;
- `api/services/database/archive/original_schema.sql` — historical six-table
  schema;
- `api/services/database/archive/0002_course_groups_document_chunks.sql` —
  historical additive migration for existing six-table deployments.

Applying a schema or migration is an operator action described in
[`../database/migrations.md`](../database/migrations.md). The backend never
connects to the database during tests; tests inject fake clients or monkeypatch
the facade methods.

## Limitations

- No ORM, unit-of-work or transaction manager; compensating actions are
  application-level.
- No automatic schema migration on startup.
- No pagination abstraction; list helpers return all matching rows.
- Optional columns/tables are feature-detected by tolerating query errors, not
  by an explicit schema registry.
- Embeddings are storage-only JSONB placeholders; vector search is not
  implemented.
