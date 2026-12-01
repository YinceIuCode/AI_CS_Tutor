# Database & Auth Audit Findings

This file records the concrete findings from the backend audit and what was
changed. Status markers: **Fixed**, **Partial**, **Planned**, **Accepted**.

## Authentication

| Finding | Status | Resolution |
| --- | --- | --- |
| Password hashing/verification duplicated in routes | Fixed | Centralized bcrypt helpers in `modules/authenticate/security.py` |
| Plaintext/demo hash comparison | Fixed | Legacy `offbyone_demo_hash::` accepted once, then upgraded to bcrypt; plaintext rejected |
| No timing mitigation for unknown users | Fixed | Fixed dummy bcrypt hash comparison |
| No brute-force protection | Fixed | In-process per-(IP,email) limiter, `429` + `retryAfter` |
| Token claims lacked type/role/account type | Fixed | Access/refresh tokens carry `type`, `role`, `accountType`, `jti` |
| Cookie-only auth limited API clients | Fixed | Bearer header supported alongside cookies |
| No role checks on privileged endpoints | Fixed | `require_role("admin","tutor")` on PDF upload |
| Progress readable/writable by any authenticated user | Fixed | `require_self_or_admin` on GET/PUT progress |
| Config read directly from environment in auth modules | Fixed | All config via `Settings` |
| Rate limiter shared across replicas | Planned | Use Redis/shared store for horizontal scaling |

## Database access layer

| Finding | Status | Resolution |
| --- | --- | --- |
| Errors swallowed as `None` | Fixed | Typed `DatabaseError` hierarchy |
| Duplicate email surfaced as generic 500 | Fixed | `DuplicateRecordError` mapped to `400` |
| Signup could leave a user without progress | Fixed | `create_user_with_progress` with compensating delete |
| Email casing inconsistent | Fixed | Lowercased on create/lookup without mutating caller input |
| No document deduplication | Fixed | `get_document_by_content_hash` + SHA-256 |
| No RAG chunk storage | Fixed | `document_chunks` mixin + migration; local JSON fallback |
| Course containers absent | Fixed | `course_groups` mixin + migration |
| Embeddings/vector search | Planned | `embedding jsonb` placeholder; migrate to pgvector later |
| Per-user roadmap completion aggregation | Partial | Raw progress stored; roadmap endpoint returns static zeros |

## Data-model gaps

| Gap | Status | Notes |
| --- | --- | --- |
| Seeded coding `testCases` are descriptive, not stdin/stdout | Accepted | Judge correctly returns `WA`; seed data must supply real fixtures |
| `roadmap_flow_state` seed value `populated` | Fixed | Request validator accepts/normalizes `populated` |
| No migration history table | Accepted | Schema changes are SQL files applied manually; historical scripts are archived |
| `knowledge_documents.file_url` points to local JSON | Partial | Object storage upload is planned |

## Security posture

- No credentials or real database connections are used by tests.
- Judge isolation is namespace-based (bubblewrap) with CPU/memory/PID/output
  limits; the `process` fallback is dev/test only.
- Hidden test inputs/outputs are never returned to clients.
- Quiz answer keys are stripped from task responses and graded server-side.
- CORS uses an explicit origin allow-list with credentials.
- Unexpected errors return a generic message plus request id, not stack traces.
