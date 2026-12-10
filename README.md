# OffByOne (`AI_CS_Tutor`) — Automated CS & DSA Learning Pathway

OffByOne is an educational full-stack platform built for the Computational Thinking course. It turns course syllabi and lecture PDFs into an interactive skill-tree roadmap, generates Theory lessons, Quizzes, and C++17 Coding exercises, grades submissions in a sandboxed judge, visualizes C++ memory, and provides Socratic guidance through **OffByOne AI**.

The backend is a FastAPI service in `api/`. The Next.js client lives in `web/`.


1. [Introduction](#introduction)
2. [Quickstart (Step-by-step)](#quickstart-step-by-step)
3. [Configuration Reference](#configuration-reference)
4. [Execution](#execution)
5. [Testing and Linting](#testing-and-linting)
6. [Docker](#docker)
7. [Project Structure](#project-structure)
8. [Troubleshooting](#troubleshooting)
9. [Contributing](#contributing)
10. [License](#license)

## Introduction

Key capabilities:

- **Course-to-Roadmap:** Organize each course into its own workspace and turn uploaded syllabi and lecture PDFs into an interactive skill-tree roadmap.
- **Theory, Quizzes & Coding:** Generate grounded Theory lessons, Quizzes, and C++17 Coding tasks node-by-node, with Practice Mode for extra challenges.
- **Code Judge & Memory Visualizer:** Run and grade C/C++/Python submissions in a sandbox, and inspect C++ stack/heap execution step-by-step.
- **OffByOne AI:** Provide Socratic hints grounded in your course materials without spoiling quiz answers.

Further documentation: [`docs/setup-local.md`](docs/setup-local.md) (Vietnamese setup guide), [`docs/architecture.md`](docs/architecture.md), [`docs/api-contract.md`](docs/api-contract.md), [`docs/database-schema.md`](docs/database-schema.md), and [`docs/README.md`](docs/README.md).

## Quickstart (Step-by-step)
> **Optional:** You can read the Vietnamese instruction on build this project at [`docs/setup-local.md`](docs/setup-local.md).

### Prerequisites

- **Python 3.12+** (backend uses `api/.venv`).
- **Node.js 20+** and **npm** (frontend).
- **Git**.
- **A free [Supabase](https://supabase.com) account** (PostgreSQL + `pgvector`).
- **An AI provider** (either an [NVIDIA NIM](https://build.nvidia.com/) API key, an OpenAI-compatible endpoint, or local [Ollama](https://ollama.com/) with `qwen2.5-coder:7b` + `bge-m3`).
- **Optional for local Judge / OCR / Visualizer:**
  - `gcc` / `g++` (for C/C++ submissions) and `bubblewrap` + `util-linux` on Linux; on Windows local dev, set `API_JUDGE_BACKEND=process` (or run the backend via Docker).
  - `Docker Desktop` (for the C++ **Visualize** GDB tracer).
  - `tesseract-ocr` (`tesseract-ocr-eng`) for scanned PDFs.

### 1. Clone the repository

```bash
git clone https://github.com/YinceIuCode/ai_cs_tutor.git
cd ai_cs_tutor
```

### 2. Set up the Supabase database (One SQL file)

1. Sign in to [Supabase](https://supabase.com) and create a new project.
2. Open **SQL Editor** in the left sidebar, paste the entire contents of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
   - This single script enables `pgcrypto` and `vector`, creates all 9 tables in dependency order, adds triggers, creates the `match_group_chunks` / `match_reusable_syllabus_group` RPCs, and configures baseline RLS.
3. Open **Project Settings → API** (or **API Keys**) and note down:
   - **Project URL** → used for `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL`
   - **anon / publishable key** → used for `SUPABASE_KEY` and `NEXT_PUBLIC_SUPABASE_KEY`
   - **service_role / secret key** → used for `SUPABASE_SERVICE_ROLE_KEY` (backend only, never put this in `web/`)

### 3. Configure & install the Backend (`api/`)

**Linux / macOS:**

```bash
cd api
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install -e ".[dev]"
cp .env.example .env
```

**Windows PowerShell:**

```powershell
cd api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install -e ".[dev]"
Copy-Item .env.example .env
```

Now open `api/.env` and set at minimum:

1. **Supabase keys** (from Step 2):
   - `SUPABASE_URL`, `SUPABASE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
2. **`API_JWT_KEY` (self-generated secret):**
   - This is **not** obtained from any external website — it is a random secret string (`>= 32` characters) that your backend uses to sign login tokens. Generate one in your terminal and paste it after `API_JWT_KEY=`:
     ```bash
     python -c "import secrets; print(secrets.token_hex(32))"
     ```
3. **AI / Embedding keys:**
   - **Cloud (NVIDIA NIM):** paste your NIM key into `LLM_API_KEY` and `EMBEDDING_API_KEY`.
   - **Local (Ollama):** set `LLM_BASE_URL=http://localhost:11434/v1`, `LLM_API_KEY=ollama`, `LLM_MODEL=qwen2.5-coder:7b`, `EMBEDDING_BASE_URL=http://localhost:11434/v1`, `EMBEDDING_API_KEY=ollama`, `EMBEDDING_MODEL=bge-m3`.
4. **Windows local dev only:** change `API_JUDGE_BACKEND=bubblewrap` to `API_JUDGE_BACKEND=process` (since `bubblewrap` is Linux-only; use `bubblewrap` in Docker/production).

### 4. Configure & install the Frontend (`web/`)

**Linux / macOS:**

```bash
cd web
npm install
cp .env.example .env.local
```

**Windows PowerShell:**

```powershell
cd web
npm install
Copy-Item .env.example .env.local
```

Open `web/.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_KEY` (using your Project URL and anon/publishable key from Step 2; keep `NEXT_PUBLIC_API_URL=http://127.0.0.1:8000` and `NEXT_PUBLIC_USE_MOCK_DATA=false`).

### 5. (Optional) Build the C++ GDB Visualizer image

Required only if you want to use the **Visualize** button inside Coding tasks:

```bash
docker build -t offbyone-cpp-tracer api/sandbox/cpp_tracer
```

## Configuration Reference

All backend settings are typed in [`api/modules/common/config.py`](api/modules/common/config.py) and loaded from `api/.env` or process environment variables. See [`api/.env.example`](api/.env.example) and [`web/.env.example`](web/.env.example) for every key.

| Variable | Required | Purpose |
| --- | --- | --- |
| `SUPABASE_URL`, `SUPABASE_KEY` | For DB features | Supabase Project URL and anon/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Recommended / Prod | Secret key used by FastAPI when RLS is enabled |
| `API_JWT_KEY` | Yes for auth | Self-generated HMAC secret (`>= 32` chars via `secrets.token_hex(32)`) |
| `API_JWT_ALGORITHM` | No | `HS256` (default), `HS384` or `HS512` |
| `ALLOWED_ORIGINS` | No | Comma-separated CORS origins; defaults to `localhost:3000` |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | For AI features | Fast LLM (NVIDIA NIM or local Ollama `qwen2.5-coder:7b`) |
| `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL` | For RAG / PDF | `1024`-dim embeddings (NVIDIA NIM or local Ollama `bge-m3`) |
| `USE_EXTERNAL_LLM`, `EXTERNAL_LLM_*` | No | Optional stronger OpenAI-compatible model for DAG, Coding, and OffByOne AI |
| `GEMINI_KEY` | No | Optional legacy Gemini fallback for `/lecture/tasks/{task_id}/guidance` |
| `API_JUDGE_BACKEND` | No | `auto` (default), `bubblewrap` (Linux/Docker prod), or `process` (Windows/local dev only) |
| `API_JUDGE_TIME_LIMIT`, `API_JUDGE_MEMORY`, `API_JUDGE_CPUS` | No | Per-test time, memory (MB), and CPU quota |
| `API_OCR_*` | No | Upload size (`25` MB), page limit (`500`), OCR char threshold (`40`), language (`eng`) |
| `API_LOG_LEVEL` | No | Python logging level, default `INFO` |

Without Supabase credentials the backend still starts and serves `/` and `/health`, while database-backed routes return `503`.

## Execution

Open **two terminals** at the repository root `AI_CS_Tutor/`:

**Terminal 1 — Backend (port `8000`):**

```bash
npm run api
```

Or run manually from `api/` with `.venv` active:

```bash
cd api
uvicorn modules.api.__main__:app --reload --host 127.0.0.1 --port 8000
```

Verify:
- API root: <http://127.0.0.1:8000/>
- Health check: <http://127.0.0.1:8000/health>
- OpenAPI Swagger UI: <http://127.0.0.1:8000/docs>

**Terminal 2 — Frontend (port `3000`):**

```bash
npm run web
```

Or run manually from `web/`:

```bash
cd web
npm run dev
```

Open <http://localhost:3000> in your browser.

## Testing and Linting

Run backend checks from `api/` with `.venv` active:

```bash
pytest                     # full suite (Linux/Docker with bwrap & g++)
ruff check .               # lint
ruff format --check .      # formatting check
```

On Windows local dev (skipping suites that require Linux `bubblewrap`/`g++` or Docker GDB):

```powershell
cd api
.\.venv\Scripts\python.exe -m pytest -q --ignore=tests/manual --ignore=tests/module/evaluate_test.py --ignore=tests/api/evaluate_api_test.py --ignore=tests/visualizer_test.py
```

Frontend TypeScript check from `web/`:

```bash
cd web
npx tsc --noEmit
```

## Docker

Full stack via Docker Compose (from repository root):

```bash
docker compose --profile sandbox-build build cpp_tracer_image
docker compose up --build
```

Backend container standalone:

```bash
cd api
docker build -t offbyone-api .
docker run --rm -p 8000:8000 --env-file .env \
  --security-opt seccomp=unconfined \
  offbyone-api
```

`--security-opt seccomp=unconfined` is needed on hosts whose default Docker seccomp profile blocks `CLONE_NEWUSER` required by `bubblewrap`. Do **not** run with `--privileged`.

## Project Structure

```text
AI_CS_Tutor/
├── api/                         # FastAPI backend
│   ├── modules/
│   │   ├── api/                 # app factory, health, middleware wiring
│   │   ├── authenticate/        # login, signup, refresh, guest, logout, JWT, deps
│   │   ├── common/              # config, errors, responses, requests, telemetry
│   │   ├── exercise/            # judge engine, sandbox, /exercise endpoints
│   │   ├── gamification/        # GET /api/achievements
│   │   ├── judge/               # legacy /api/code/* routes
│   │   ├── lecture/             # groups, roadmap/tasks/quiz/progress, OCR
│   │   ├── visualizer/          # POST /api/visualizer/trace
│   │   ├── admin.py             # admin RBAC console (/api/admin/*)
│   │   └── tutor.py             # OffByOne AI Socratic Tutor (SSE streaming)
│   ├── services/
│   │   ├── ai/                  # LLM client routing, language policy, fallback
│   │   ├── database/            # DatabaseService facade & table mixins
│   │   ├── document/            # PDF validation, extraction, selective OCR
│   │   ├── exercise/            # C++ constraint validator
│   │   ├── gamification/        # XP, levels, ranks & achievement evaluation
│   │   ├── rag/                 # PDF chunking, 1024d embed, DAG/Sync/Capstone pipeline
│   │   └── visualizer/          # Docker GDB runner & trace adapter
│   ├── sandbox/cpp_tracer/      # Dockerfile + gdb_tracer.py
│   ├── runtime/                 # generated judge/OCR files (git-ignored)
│   ├── tests/                   # automated unit & API tests
│   ├── Dockerfile
│   ├── pyproject.toml
│   └── requirements.txt
├── docs/                        # Single Source of Truth documentation
│   ├── README.md
│   ├── setup-local.md
│   ├── architecture.md
│   ├── api-contract.md
│   ├── database-schema.md
│   └── REPORT_NOTES.md
├── supabase/
│   └── schema.sql               # Single consolidated PostgreSQL/Supabase DDL + RPCs + RLS
├── scripts/                     # cross-platform dev runners (run.py, run.sh, run.ps1)
├── web/                         # Next.js 16 frontend
├── docker-compose.yml
├── package.json
└── README.md
```

## Troubleshooting

- **`API_JWT_KEY is not configured` on login/signup:** Generate a key with `python -c "import secrets; print(secrets.token_hex(32))"` and set `API_JWT_KEY=...` in `api/.env`.
- **`503 Database service is currently unavailable`:** Verify `SUPABASE_URL`, `SUPABASE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `api/.env`, and ensure you ran [`supabase/schema.sql`](supabase/schema.sql) in Supabase SQL Editor.
- **Judge returns `503` on Windows:** Set `API_JUDGE_BACKEND=process` in `api/.env` for local Windows development (`bubblewrap` requires Linux/Docker).
- **PDF upload returns `422`:** The PDF contains scanned images without selectable text and `tesseract-ocr` / `tesseract-ocr-eng` is missing.
- **Frontend `ChunkLoadError` or stale `.next` types:** Delete `web/.next` (`Remove-Item -Recurse -Force web\.next` on PowerShell), run `npm install`, and restart `npm run web`.
- **Monaco Editor assets missing offline:** Copy `web/node_modules/monaco-editor/min/vs` to `web/public/monaco/vs`.

## Contributing

This project is developed as a group assignment for the Computational Thinking course.

### Team Members

| Name | Role |
|---|---|
| Hoàng Đức Vinh | Team Leader |
| Võ Lê Hoàng | Member |
| Trần Ngọc Nghĩa | Member |
| Trần Quốc Dũng | Member |
| Phạm Bạch Đăng Khoa | Member |
| Phạm Trần Minh Tuấn | Member |
| Trương Hoàng Long | Member |

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for more information.
