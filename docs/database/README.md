# Database Documentation

Status: **implemented** for the six core tables; **partial/optional** for the two
additive tables. This directory documents what the backend actually uses. The
authoritative DDL is `api/services/database/schema.sql`; the additive migration is
`api/services/database/migrations/0002_course_groups_document_chunks.sql`.

## Documents

| File | Purpose |
| --- | --- |
| [`schema.md`](schema.md) | Tables, columns, keys, constraints and indexes |
| [`migrations.md`](migrations.md) | How to apply additive changes safely |
| [`findings.md`](findings.md) | Audit findings and data-model gaps |

## Deployment reality

The deployed Supabase snapshot contains **six core tables**:

1. `users`
2. `knowledge_documents`
3. `roadmap_nodes`
4. `tasks`
5. `user_progress`
6. `code_submissions`

The backend additionally defines two **optional** tables used by newer features:

7. `course_groups` — reusable course/syllabus containers (implemented DAL; not
   required by the current UI).
8. `document_chunks` — page-preserving RAG chunks from PDF ingestion
   (implemented DAL; ingestion falls back to a local JSON index when absent).

It also defines optional columns on existing tables:

- `knowledge_documents`: `content_hash`, `page_count`, `ocr_used`,
  `course_group_id`.
- `roadmap_nodes`: `course_group_id`, `grounding_status`, `retrieval_query`,
  `outline_embedding`.

Because these are additive, the backend must tolerate their absence. Ingestion
retries `create_document` with the core columns and keeps chunks in the local
JSON index if `document_chunks` is missing.

## Status summary

| Area | Status |
| --- | --- |
| Core CRUD (users, documents, roadmap, tasks, progress, submissions) | Implemented |
| Atomic signup (user + progress with compensation) | Implemented |
| Content-hash deduplication | Implemented (requires migration) |
| RAG chunk persistence | Implemented (optional table) |
| Course groups | Implemented DAL, unused by UI |
| Embeddings / vector search | Planned (JSONB placeholder only) |
| Automatic roadmap generation from PDFs | Planned |
| Per-user roadmap completion aggregation | Partial (raw progress stored) |

## Access pattern

All access goes through `DatabaseService` (`api/services/database/client.py`),
which composes domain mixins and supports both class-level lazy initialization
and instance injection for tests. See
[`../architecture/database.md`](../architecture/database.md). The older
Vietnamese reference is archived at `docs/archive/database.md` and is not
maintained.
