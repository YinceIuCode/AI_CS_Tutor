# Schema Reference

Source of truth: `api/services/database/schema.sql` (fresh installs) and
`api/services/database/migrations/0002_course_groups_document_chunks.sql`
(existing deployments).

Legend: **Core** = present in the deployed six-table schema; **Optional** =
additive extension that the backend tolerates missing.

## 1. `public.users` — Core

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | PK, `gen_random_uuid()` |
| `email` | varchar | unique (also unique on `lower(email)`) |
| `full_name` | varchar | required |
| `password_hash` | varchar | nullable for guests; bcrypt or legacy demo hash |
| `role` | varchar | `student` \| `tutor` \| `admin`, default `student` |
| `account_type` | varchar | `registered` \| `guest`, default `registered` |
| `created_at`, `updated_at` | timestamptz | `updated_at` trigger |

Indexes: `users_email_lower_uq` on `lower(email)`.

## 2. `public.knowledge_documents` — Core + optional columns

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | PK |
| `name` | varchar | original/display filename |
| `file_url` | text | local `file://` index path in the current implementation |
| `file_size` | varchar | human-readable size |
| `status` | varchar | `indexed` \| `processing` \| `error` |
| `chunks_count` | integer | default 0 |
| `indexed_at`, `created_at` | timestamptz | |
| `content_hash` | varchar(64) | **optional**, SHA-256 for dedupe |
| `page_count` | integer | **optional**, default 0 |
| `ocr_used` | boolean | **optional**, default false |
| `course_group_id` | uuid | **optional** FK → `course_groups` |

Unique partial index: `knowledge_documents_content_hash_uq` on `content_hash`
where not null.

## 3. `public.document_chunks` — Optional

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | PK |
| `document_id` | uuid | FK → `knowledge_documents` `ON DELETE CASCADE` |
| `chunk_index` | integer | 0-based order |
| `page_number` | integer | 1-based source page |
| `content` | text | chunk text |
| `token_count` | integer | whitespace token estimate |
| `embedding` | jsonb | optional placeholder for future vectors |
| `created_at` | timestamptz | |

Unique: `(document_id, chunk_index)`. Index:
`(document_id, page_number)`.

## 4. `public.course_groups` — Optional

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | PK |
| `name` | varchar | required |
| `description` | text | |
| `source_syllabus_hash` | varchar(64) | links to a syllabus digest |
| `is_reusable` | boolean | default true |
| `user_id` | uuid | FK → `users` `ON DELETE SET NULL` |
| `created_at`, `updated_at` | timestamptz | `updated_at` trigger |

Index: `course_groups_syllabus_hash_idx`.

## 5. `public.roadmap_nodes` — Core + optional columns

| Column | Type | Notes |
| --- | --- | --- |
| `id` | varchar | PK (human-readable slug) |
| `short_code` | varchar | display number, e.g. `01` |
| `label` | varchar | node title |
| `description` | text | |
| `target_complexity` | varchar | e.g. `O(N log N)` |
| `sequence_order` | integer | default 1 |
| `prerequisites` | jsonb | array of node ids |
| `socratic_profile` | jsonb | hints/invariants/misconceptions |
| `document_id` | uuid | FK → `knowledge_documents` `ON DELETE SET NULL` |
| `created_at` | timestamptz | |
| `course_group_id` | uuid | **optional** FK → `course_groups` |
| `grounding_status` | varchar | **optional** `grounded` \| `partial` \| `ungrounded` |
| `retrieval_query` | text | **optional** |
| `outline_embedding` | jsonb | **optional** |

Index: `(document_id, sequence_order)`.

## 6. `public.tasks` — Core

| Column | Type | Notes |
| --- | --- | --- |
| `id` | varchar | PK |
| `node_id` | varchar | FK → `roadmap_nodes` `ON DELETE CASCADE` |
| `task_type` | varchar | `theory` \| `quiz` \| `coding` |
| `title`, `description` | varchar/text | |
| `sequence_order` | integer | default 1 |
| `content` | jsonb | task payload; quiz keys and private tests live here |
| `created_at` | timestamptz | |

Index: `(node_id, sequence_order)`.

## 7. `public.user_progress` — Core

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | PK |
| `user_id` | uuid | unique, FK → `users` `ON DELETE CASCADE` |
| `roadmap_flow_state` | varchar | default `ready`; API accepts `empty/loading/ready/populated` |
| `completed_tasks` | jsonb | `{task_id: bool}` |
| `quiz_answers` | jsonb | `{quiz_id: answer}` |
| `code_drafts` | jsonb | `{task_id: draft}` |
| `hints_remaining` | jsonb | default `{"default": 3}`; legacy ints normalized |
| `updated_at` | timestamptz | trigger |

## 8. `public.code_submissions` — Core

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | PK |
| `user_id` | uuid | FK → `users` `ON DELETE CASCADE` |
| `task_id` | varchar | FK → `tasks` `ON DELETE CASCADE` |
| `action_type` | varchar | `run` \| `submit` |
| `status` | varchar | `success` \| `failed` \| `compilation_error` \| `timeout` |
| `code` | text | |
| `language` | varchar | default `C++` |
| `passed_test_cases`, `total_test_cases` | integer | |
| `runtime_ms` | integer | |
| `memory_mb` | varchar | formatted string |
| `stdout` | text | bounded output |
| `error_details` | jsonb | verdict/message on failure |
| `test_case_results` | jsonb | per-case results with hidden data masked |
| `submitted_at` | timestamptz | |

Index: `(user_id, task_id, submitted_at DESC)`.

## 9. Triggers

`public.set_updated_at()` is reused by `users`, `user_progress` and
`course_groups`.

## Relationships

```text
users 1──1 user_progress
users 1──* code_submissions
users 1──* course_groups (optional)
course_groups 1──* knowledge_documents (optional)
knowledge_documents 1──* roadmap_nodes
knowledge_documents 1──* document_chunks (optional)
roadmap_nodes 1──* tasks
tasks 1──* code_submissions
```
