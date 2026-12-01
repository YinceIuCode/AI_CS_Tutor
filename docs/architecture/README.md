# Architecture Documentation

Status: **implemented** unless a section is explicitly marked *partial* or
*planned*. This directory describes the backend as it exists in `api/`, based on
the source files, routers, services and tests. It is not a target-state design.

The backend is a FastAPI service that fronts Supabase, a locally sandboxed code
judge, a PDF/OCR pipeline and an optional Gemini-backed Socratic tutor. The
Next.js client in `web/` consumes the HTTP API documented in
[`../api/`](../api/README.md).

## Documents

| File | Scope |
| --- | --- |
| [`overview.md`](overview.md) | System context, package layout, component responsibilities, request lifecycle and data flow |
| [`authentication.md`](authentication.md) | Login/registration internals, JWT issuing and validation, authorization dependencies |
| [`database.md`](database.md) | `DatabaseService` facade, mixins, error translation, persistence workflows, optional schema |
| [`evaluation.md`](evaluation.md) | Code judge lifecycle, compilation, sandbox boundary, resource limits and verdicts |
| [`document-processing.md`](document-processing.md) | PDF upload, native extraction, selective OCR, chunking, deduplication and persistence |
| [`ai-tutor.md`](ai-tutor.md) | Gemini integration, prompt policy, deterministic fallback and failure behavior |
| [`configuration.md`](configuration.md) | `Settings`, environment variables, defaults and runtime directories |
| [`operations.md`](operations.md) | Observability, testing, Docker deployment, implementation status and limitations |

The database schema itself is documented separately in
[`../database/`](../database/README.md). Historical design documents are kept in
[`../archive/`](../archive/README.md) and are not current.

## Implementation status at a glance

| Capability | Status |
| --- | --- |
| FastAPI application, routers, CORS, request IDs, error envelope | Implemented |
| JWT authentication, bcrypt passwords, roles, ownership checks | Implemented |
| Supabase data access through `DatabaseService` | Implemented |
| Atomic user + progress creation | Implemented |
| Code judge with compile-once/test-many lifecycle | Implemented |
| Bubblewrap sandbox inside the backend container | Implemented; deployment-dependent |
| Unsandboxed `process` backend | Implemented for development/tests only |
| PDF native extraction, selective OCR, chunking | Implemented |
| Document deduplication and local JSON index | Implemented |
| Gemini tutor with zero-spoiler fallback | Implemented; optional provider |
| Per-user roadmap completion aggregation | Partial; stored data only |
| Roadmap/task generation from a PDF outline | Planned |
| Embeddings / vector retrieval | Planned |
| Background job queue or worker process | Not implemented |
