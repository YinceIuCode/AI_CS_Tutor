# Migrations

## Fresh install

Run `api/services/database/schema.sql` against an empty PostgreSQL/Supabase
database. It creates the six core tables, the two optional extension tables,
indexes, constraints and `updated_at` triggers in dependency order.

```bash
psql "$DATABASE_URL" -f api/services/database/schema.sql
```

## Existing six-table deployment

Run the additive migration once. It is idempotent (`IF NOT EXISTS`,
`ADD COLUMN IF NOT EXISTS`, guarded constraints) and safe to re-run.

```bash
psql "$DATABASE_URL" -f \
  api/services/database/migrations/0002_course_groups_document_chunks.sql
```

The migration:

1. Creates `course_groups`.
2. Adds `content_hash`, `page_count`, `ocr_used`, `course_group_id` to
   `knowledge_documents`.
3. Adds the partial unique index on `content_hash`.
4. Creates `document_chunks` with its FK, unique constraint and index.
5. Adds roadmap grounding columns and guarded FKs/check constraints.
6. Creates the `course_groups` `updated_at` trigger.

## Rollback notes

There is no down migration. To revert, drop the additive objects only after
confirming no data must be kept:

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
