# AI_CS_Tutor (OffByOne) — Agent Guidelines

## 1. Project Structure & Environments
- `web/`: Next.js (App Router, TypeScript, Tailwind CSS) — Dark Mode UI for OffByOne.
- `api/`: FastAPI (Python 3.12). Always run Python/pip via `api/.venv`.
- Reference `docs/database-schema.md` and `docs/api-contract.md` before modifying schemas or endpoints.
- Place manual test/benchmark scripts in `api/tests/manual/` (outputs in `api/tests/manual/.outputs/`, gitignored). Do NOT clutter `api/scripts/` (reserved for system/ops scripts).

## 2. Core Domain & RAG Architecture
- **Multi-Group Model:** 1 Group = 1 Course = 1 independent Roadmap (max 5 Groups per user). RAG retrieval MUST be strictly isolated by `group_id`.
- **Document Roles:** Each PDF in a group has a role (`syllabus` or `lecture`) and optional `pinned_node_id`.
  - `syllabus` drives Tier 1 (Skeleton generation).
  - `lecture` drives Tier 2 (RAG chunk embedding & grounded content).
- **Multi-Tier Lazy Generation:** Never generate an entire roadmap + all tasks in a single LLM call. Always follow: `Skeleton` → `01 Theory` → `02 Quiz` → `03 Coding`.
- **Strict Grounding:** If retrieved chunks fall below similarity threshold, mark the node `UNGROUNDED` instead of hallucinating content.

## 3. Local AI Constraints (Ollama — 6 GB VRAM)
- LLM: `qwen2.5-coder:7b` on GPU. **Run strictly sequentially** (never fire concurrent LLM requests via `asyncio.gather` / `Promise.all` to avoid VRAM thrashing).
- Embeddings: `bge-m3` forced on CPU (`options: {"num_gpu": 0}`) so indexing runs in background without evicting the LLM from VRAM.
- PDF ingestion: extract native text via `PyMuPDF` first; only invoke `ocr.py` on image/scanned pages.

## 4. Code & Content Quality Rules
- Write clean, idiomatic code **without redundant comments**.
- Generated C++17 `starterCode` MUST include all required headers, forbid VLAs (`int arr[n]`; use `std::vector`), use `std::getline` when inputs contain spaces, and contain `// TODO` (never pre-solve the problem).
- Generated quizzes MUST be self-contained, avoid Yes/No filler questions, avoid synonymous distractors (e.g., LIFO vs FILO), and shuffle answer options in Python.
- Keep `web/services/` strictly for real API calls and domain orchestration; all mock data, demo seeds, and offline fallbacks MUST live in `web/mocks/`.

## 5. Safety Guardrails
- **NEVER** overwrite or delete existing keys in `.env` / `.env.local` (only append missing keys when requested).
- **NEVER** modify Supabase schemas, run migrations, or mutate remote database state unless explicitly authorized in the prompt.