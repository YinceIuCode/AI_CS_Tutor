# Database Initialization and Migration

There are two distinct procedures:

1. **Fresh database** — create the complete current structure from the
   consolidated schema.
2. **Existing deployment** — upgrade the original six-table database with the
   archived additive migration.

Do not use the fresh-install procedure against an already-populated database
without reviewing compatibility. The consolidated schema uses plain
`CREATE TABLE` statements and is intended for empty databases.

## Fresh install

Use the consolidated schema against an empty PostgreSQL/Supabase database:

```bash
psql "$DATABASE_URL" -f api/services/database/schema.sql
```

The file creates the eight tables in foreign-key dependency order, then the
indexes, the `set_updated_at()` trigger function and the `updated_at` triggers.
It contains both the original six core tables and the extension objects from the
additive migration, so no second script is required for a fresh database.

## Existing six-table deployment

An existing deployment that still has only the original six tables should apply
the archived additive migration, not the consolidated schema:

```bash
psql "$DATABASE_URL" -f \
  api/services/database/archive/0002_course_groups_document_chunks.sql
```

Before running it:

1. Back up the database (schema and data).
2. Confirm the deployment still has the original six tables.
3. Review the migration statements against the current schema.
4. Apply it during a maintenance window if concurrent writes matter.

The migration is idempotent: it uses `CREATE TABLE IF NOT EXISTS`,
`ADD COLUMN IF NOT EXISTS` and guarded constraint checks, so it is safe to
re-run.

The migration:

1. Creates `course_groups`.
2. Adds `content_hash`, `page_count`, `ocr_used` and `course_group_id` to
   `knowledge_documents`.
3. Adds the partial unique index on `content_hash`.
4. Creates `document_chunks` with its foreign key, unique constraint and index.
5. Adds roadmap grounding columns and guarded foreign-key/check constraints.
6. Creates the `course_groups` `updated_at` trigger.

After applying it, verify the new tables, columns, indexes and constraints using
the queries in [`schema.md`](schema.md). The consolidated `schema.sql` is not a
migration and should not be used to “refresh” an existing database.

## Historical scripts

Both archived scripts retain their original contents:

| Script | Purpose |
| --- | --- |
| `api/services/database/archive/original_schema.sql` | Original full schema for the six core tables |
| `api/services/database/archive/0002_course_groups_document_chunks.sql` | Additive upgrade for an existing six-table deployment |

The archive exists for history and for the existing-deployment upgrade path. The
current complete structure is defined only by
`api/services/database/schema.sql`.

## Rollback notes

There is no down migration. To revert the additive changes, drop the additive
objects only after confirming no data must be kept:

```sql
DROP TABLE IF EXISTS public.document_chunks;
ALTER TABLE public.knowledge_documents
  DROP COLUMN IF EXISTS content_hash,
  DROP COLUMN IF EXISTS page_count,
  DROP COLUMN IF EXISTS ocr_used,
  DROP COLUMN IF EXISTS course_group_id;
ALTER TABLE public.roadmap_nodes
  DROP COLUMN IF EXISTS course_group_id,
  DROP COLUMN IF EXISTS grounding_status,
  DROP COLUMN IF EXISTS retrieval_query,
  DROP COLUMN IF EXISTS outline_embedding;
DROP TABLE IF EXISTS public.course_groups;
```

## Backend behavior without the migration

The application is designed to keep working on the original six tables:

- `get_document_by_content_hash` raises `DatabaseQueryError`; ingestion catches
  it and continues without database deduplication.
- `create_document` first tries the extended payload and retries with core
  columns if the extended insert fails.
- `create_chunks` failures are logged; chunks remain in the local JSON index at
  `API_OCR_STORAGE_DIR/<sha256>.json`.

Apply the migration to enable database-backed dedupe and RAG chunks.
