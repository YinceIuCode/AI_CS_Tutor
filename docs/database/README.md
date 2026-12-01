# Database Documentation

This directory documents the database objects and operational procedures used by
the backend.

The authoritative DDL for the complete current database is:

```text
api/services/database/schema.sql
```

It is a **consolidated** schema: it contains the six original core tables plus
the additive `course_groups`, `document_chunks`, optional document metadata and
roadmap grounding fields introduced by the later migration. The historical SQL
scripts are preserved under `api/services/database/archive/` and are documented
below.

## Documents

| File | Purpose |
| --- | --- |
| [`schema.md`](schema.md) | Tables, columns, keys, constraints, indexes and relationships |
| [`migrations.md`](migrations.md) | Fresh initialization and existing-deployment migration procedure |
| [`findings.md`](findings.md) | Audit findings and data-model gaps |

## Fresh database initialization

Use the consolidated schema only against an empty PostgreSQL/Supabase database:

```bash
psql "$DATABASE_URL" -f api/services/database/schema.sql
```

It creates tables in foreign-key dependency order, then indexes, the
`set_updated_at()` function and the `updated_at` triggers. Do not run this file
against an existing populated database without reviewing the migration procedure
in [`migrations.md`](migrations.md).

## Existing deployment

An existing deployment that still has only the original six tables should apply
the archived additive migration, not the full consolidated schema:

```bash
psql "$DATABASE_URL" -f \
  api/services/database/archive/0002_course_groups_document_chunks.sql
```

The migration is idempotent and adds only the newer objects. Back up the database
and check compatibility first; see [`migrations.md`](migrations.md) for the full
procedure.

The backend tolerates the migration not being applied: content-hash
deduplication and database-backed chunk storage degrade gracefully, and
ingestion keeps a local JSON index under `api/runtime/ocr/`.

## Historical scripts

| Script | Historical purpose | Status |
| --- | --- | --- |
| `archive/original_schema.sql` | Original full schema with the six core tables only | Archived; superseded by the consolidated schema for fresh installs |
| `archive/0002_course_groups_document_chunks.sql` | Additive migration for deployments that already had the original six tables | Archived; still the correct upgrade path for an existing six-table deployment |

The archived files retain their original contents. They are historical artifacts,
not alternate current schemas. The consolidated `schema.sql` is the only file
that represents the complete current structure.

## Tables and relationships

Core tables:

1. `users` — registered and guest accounts.
2. `knowledge_documents` — uploaded PDF metadata and indexing status.
3. `roadmap_nodes` — roadmap nodes, including Socratic profile and grounding
   metadata.
4. `tasks` — theory, quiz and coding tasks attached to roadmap nodes.
5. `user_progress` — per-user completion, quiz answers, drafts and hints.
6. `code_submissions` — persisted code runs/submissions and verdict data.

Extension tables:

7. `course_groups` — reusable course/syllabus containers.
8. `document_chunks` — page-preserving text chunks for future retrieval.

Relationships:

```text
users 1──1 user_progress
users 1──* code_submissions
users 1──* course_groups
course_groups 1──* knowledge_documents
course_groups 1──* roadmap_nodes
knowledge_documents 1──* roadmap_nodes
knowledge_documents 1──* document_chunks
roadmap_nodes 1──* tasks
tasks 1──* code_submissions
```

## Status summary

| Area | Status |
| --- | --- |
| Consolidated schema for fresh installs | Implemented |
| Core CRUD (users, documents, roadmap, tasks, progress, submissions) | Implemented |
| Atomic signup (user + progress with compensation) | Implemented |
| Content-hash deduplication | Implemented |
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
