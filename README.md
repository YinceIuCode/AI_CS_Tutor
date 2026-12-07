# AI CS Tutor - Automated DSA Learning Pathway

AI CS Tutor is an educational project developed as part of the Computational Thinking course. The system supports Data Structures and Algorithms (DSA) learning by presenting course materials and practice tasks as a roadmap, evaluating student code in a sandbox, and providing Socratic hints instead of full solutions.

The backend is a FastAPI service in `api/`. The Next.js client lives in `web/`.

1. [Introduction](#introduction)
2. [Installation](#installation)
3. [Configuration](#configuration)
4. [Database setup](#database-setup)
5. [Execution](#execution)
6. [Testing and linting](#testing-and-linting)
7. [Docker](#docker)
8. [Project structure](#project-structure)
9. [Troubleshooting](#troubleshooting)
10. [Contributing](#contributing)
11. [License](#license)

## Introduction

The system:

- extracts text from uploaded PDF syllabi, using OCR only for scanned pages;
- stores roadmap nodes, tasks and learner progress in Supabase PostgreSQL;
- compiles and runs student code in an isolated judge with CPU, memory, process and output limits;
- grades quizzes and hides answer keys from the client;
- provides Socratic tutoring through Gemini, with a deterministic fallback when no API key is configured.

Implemented API details are in [`docs/api-contract.md`](docs/api-contract.md). Architecture,
judge isolation, OCR, AI tutoring and database design are in
[`docs/architecture.md`](docs/architecture.md) and
[`docs/database-schema.md`](docs/database-schema.md) (see [`docs/README.md`](docs/README.md) for the full index).

## Installation

### Prerequisites

- Python **3.12 or newer** (the backend declares `requires-python = ">=3.12"`).
- Node.js 20 or newer and npm, for the frontend.
- Git.
- Optional for the full judge/OCR experience:
  - `bubblewrap` and `util-linux` (`taskset`) on Linux;
  - `gcc` and `g++` for C/C++ submissions;
  - Tesseract with English language data (`tesseract-ocr`, `tesseract-ocr-eng`) for scanned PDFs.

The judge's `process` backend works without bubblewrap for local development and tests, but it has **no filesystem or namespace isolation** and must not be used in production.

### Clone

```bash
git clone https://github.com/YinceIuCode/ai_cs_tutor.git
cd ai_cs_tutor
```

### Backend

Run these commands from the repository root:

```bash
cd api
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -e ".[dev]"
cp .env.example .env
```

On Windows PowerShell, activate with `.venv\Scripts\Activate.ps1` instead of `source`.

`pip install -e ".[dev]"` installs the runtime dependencies plus `pytest` and `ruff`. The equivalent helper script is:

```bash
cd api
./scripts/environment.sh
```

Edit `api/.env` before starting the server. At minimum, set a real `API_JWT_KEY`; database-backed endpoints also need `SUPABASE_URL` and `SUPABASE_KEY`.

### Frontend

```bash
cd web
npm install
cp .env.example .env
```

## Configuration

All backend settings are typed in `api/modules/common/config.py` and loaded from `api/.env` or process environment variables. `api/.env.example` documents every key.

| Variable | Required | Purpose |
| --- | --- | --- |
| `SUPABASE_URL`, `SUPABASE_KEY` | For database features | Supabase project URL and service/API key |
| `API_JWT_KEY` | Yes for authentication | HMAC secret, at least 32 characters (`openssl rand -hex 32`) |
| `API_JWT_ALGORITHM` | No | `HS256` (default), `HS384` or `HS512` |
| `ALLOWED_ORIGINS` | No | Comma-separated CORS origins; defaults to localhost:3000 |
| `API_JUDGE_BACKEND` | No | `auto` (default), `bubblewrap` or `process` |
| `API_JUDGE_TIME_LIMIT`, `API_JUDGE_MEMORY`, `API_JUDGE_CPUS` | No | Per-test time, memory (MB) and CPU quota |
| `API_OCR_*` | No | Upload size, page limit, OCR threshold, language, chunking and storage directory |
| `GEMINI_KEY` | No | Enables Gemini; empty uses the deterministic Socratic fallback |
| `API_LOG_LEVEL` | No | Python logging level, default `INFO` |

Invalid enum values (JWT algorithm, judge backend, output comparison, cookie `SameSite`) fail fast at startup.

Without Supabase credentials the application still starts and serves `/` and
`/health`. Routes that read tasks, roadmaps, users or progress return `503`,
including the judge and tutor routes, because they need a task from the
database. Without `GEMINI_KEY` the tutor uses its local fallback once a task has
been loaded.

## Database setup

The authoritative DDL is `api/services/database/schema.sql`. It is a consolidated schema containing the six core tables plus the `course_groups`, `document_chunks` and optional metadata/grounding extensions. Historical scripts are archived under `api/services/database/archive/`.

### Fresh database

Apply the consolidated schema only to an empty database:

```bash
psql "$DATABASE_URL" -f api/services/database/schema.sql
```

Or paste the file into the Supabase SQL editor.

### Existing six-table deployment

Do **not** run the consolidated schema against an already-populated database. Apply the archived additive, idempotent migration after checking compatibility and taking a backup:

```bash
psql "$DATABASE_URL" -f \
  api/services/database/archive/0002_course_groups_document_chunks.sql
```

The backend tolerates the migration not being applied: content-hash deduplication and database-backed chunk storage degrade gracefully, and ingestion keeps a local JSON index under `api/runtime/ocr/`.

See [`docs/database-schema.md`](docs/database-schema.md) for the full procedure and rollback notes. Tests never connect to a real database; they inject an in-memory fake Supabase client.

## Execution

### Backend

```bash
cd api
source .venv/bin/activate
uvicorn modules.api.__main__:app --reload --host 127.0.0.1 --port 8000
```

Alternatively:

```bash
cd api
source .venv/bin/activate
python -m modules.api
```

`python -m modules.api` starts on `0.0.0.0:8000` without auto-reload.

The service is then available at:

- API root: <http://127.0.0.1:8000/>
- Health check: <http://127.0.0.1:8000/health>
- OpenAPI docs: <http://127.0.0.1:8000/docs>

From the repository root, the helper runners are also available:

```bash
./scripts/run.sh api       # Linux/macOS
python scripts/run.py api  # cross-platform
```

### Frontend

```bash
cd web
npm run dev
```

The frontend expects `NEXT_PUBLIC_API_URL` to point at the backend (for example `http://127.0.0.1:8000`). See `web/.env.example`.

## Testing and linting

Run all commands from `api/` with the virtual environment active:

```bash
pytest                     # complete suite
pytest tests/module        # service/domain tests
pytest tests/api           # HTTP/API tests
ruff check .               # lint
ruff format --check .      # formatting check
```

Test layout and naming:

```text
tests/
├── conftest.py              # shared FastAPI TestClient fixture
├── module/                  # <unit>_test.py
│   ├── ai_test.py
│   ├── database_test.py
│   ├── document_test.py
│   └── evaluate_test.py
└── api/                     # <unit>_api_test.py
    ├── app_api_test.py
    ├── auth_api_test.py
    ├── document_api_test.py
    ├── evaluate_api_test.py
    ├── roadmap_api_test.py
    └── tutor_api_test.py
```

The tests use dependency injection and mocks; they do not require Supabase, Gemini, network access or a running judge container. Judge tests force the `process` backend so they do not depend on host user-namespace support.

## Docker

The backend image includes bubblewrap, the C/C++ toolchains, Tesseract and `taskset`. The judge runs **inside** this container; no per-evaluation container is created.

```bash
cd api
docker build -t offbyone-api .
docker run --rm -p 8000:8000 --env-file .env \
  --security-opt seccomp=unconfined \
  offbyone-api
```

`--security-opt seccomp=unconfined` is required on hosts whose default Docker seccomp profile blocks `clone` with `CLONE_NEWUSER`, which bubblewrap needs. Prefer a narrower custom seccomp profile in production. Do **not** run the container with `--privileged`.

The container writes judge temp files and OCR indexes under `/app/runtime/`, which is created and owned by the unprivileged `app` user.

## Project structure

```text
AI_CS_Tutor/
├── .github/                 # GitHub templates and workflows
├── api/                     # FastAPI backend
│   ├── modules/
│   │   ├── api/             # app factory, health, middleware wiring
│   │   ├── authenticate/    # login, signup, refresh, guest, logout, JWT, deps
│   │   ├── common/          # config, errors, responses, requests, telemetry
│   │   ├── exercise/        # judge engine, sandbox, /exercise endpoints
│   │   └── lecture/         # roadmap/tasks/quiz/progress, OCR upload, tutor
│   ├── services/
│   │   ├── ai/              # Gemini client + deterministic fallback
│   │   ├── database/        # DatabaseService facade, mixins, consolidated schema, archive
│   │   └── document/        # PDF extraction, selective OCR, chunking
│   ├── runtime/             # generated judge/OCR files (git-ignored)
│   ├── scripts/             # venv setup and formatting helpers
│   ├── tests/
│   │   ├── module/          # service/domain tests
│   │   └── api/             # HTTP tests
│   ├── Dockerfile
│   └── pyproject.toml
├── docs/
│   ├── README.md            # Documentation index (Single Source of Truth)
│   ├── setup-local.md       # Local setup (Backend, Frontend, Supabase, Docker GDB)
│   ├── architecture.md      # System architecture, RAG, Zero Tutor, Judge & Visualizer
│   ├── api-contract.md      # Active HTTP conventions and FastAPI endpoints
│   ├── database-schema.md   # Supabase schema, migrations, RBAC & RLS
│   └── REPORT_NOTES.md      # Technical report notes
├── scripts/                 # cross-platform dev runners
├── web/                     # Next.js frontend
├── .gitignore
├── LICENSE
└── README.md
```

## Troubleshooting

### Backend

- **`ModuleNotFoundError: modules`** — run `pytest`/`uvicorn` from `api/`, or reinstall with `pip install -e ".[dev]"`.
- **Startup fails on configuration** — check that enum settings in `.env` use allowed values and that `API_JWT_KEY` is not empty.
- **`503 Database service is currently unavailable`** — verify `SUPABASE_URL` and `SUPABASE_KEY`, network access to Supabase, and that the schema/migration has been applied.
- **Judge returns `503`** — bubblewrap or the compiler is unavailable. In production install `bubblewrap`, `gcc`/`g++` and run the container with the seccomp setting above. For local development only, set `API_JUDGE_BACKEND=process`.
- **PDF upload returns `422`** — OCR was required but Tesseract or its language data is missing. Install `tesseract-ocr` and `tesseract-ocr-eng`, or upload a PDF with a native text layer.
- **Port 8000 is busy** — start uvicorn with another `--port`.

### Frontend

- Ensure Node.js 20+ is installed and `npm install` completed.
- Ensure port 3000 is free and `NEXT_PUBLIC_API_URL` points to the backend.
- Progress sync requires credentials or an `Authorization` header; see [`docs/api-contract.md`](docs/api-contract.md).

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

For major changes, discuss the proposed modifications with the team before submitting a pull request. Make sure changes are tested and existing functionality is not broken.

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for more information.
