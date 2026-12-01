# Archived Design Documents

These documents are kept for project history. They describe earlier design
proposals and audits that no longer match the implemented backend.

Current documentation:

- [`../architecture/README.md`](../architecture/README.md) — implemented architecture.
- [`../api/README.md`](../api/README.md) — implemented HTTP API.
- [`../database/`](../database/README.md) — consolidated schema, migration
  procedure, optional extensions and audit findings.

Archived material:

| Path | Original purpose | Why it is archived |
| --- | --- | --- |
| [`data-model/`](data-model/01_CONCEPTUAL_DATA_MODEL.md) | Pre-implementation conceptual/logical data model and ERD | Proposes a larger multi-course schema than the original six-table schema |
| [`database-audit/`](database-audit/DATABASE_SCHEMA_AUDIT.md) | Early database audit | Written before the current DAL and schema existed |
| [`database.md`](database.md) | Vietnamese database reference | Superseded by `docs/database/` |

Do not use these files as the source of truth for the current backend.
