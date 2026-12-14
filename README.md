<a id="readme-top"></a>

<!-- PROJECT SHIELDS -->
<div align="center">

[![Contributors][contributors-shield]][contributors-url]
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![MIT License][license-shield]][license-url]

</div>

<!-- PROJECT LOGO -->
<br />
<div align="center">
  <a href="https://github.com/YinceIuCode/AI_CS_Tutor">
    <img src="frontend/public/icon-192.png" alt="OffByOne Logo" width="80" height="80">
  </a>

  <h3 align="center">OffByOne (AI_CS_Tutor)</h3>

  <p align="center">
    <strong>Almost Right. Think Again.</strong><br />
    An AI-powered learning platform that transforms course syllabi and lecture PDFs into interactive Skill-Tree DAG roadmaps, sandboxed C++17 coding challenges, step-by-step GDB memory visualizations, and zero-spoiler Socratic AI guidance.
    <br />
    <a href="docs/README.md"><strong>Explore the docs »</strong></a>
    <br />
    <br />
    <a href="https://offbyone-tutor.duckdns.org">View Demo</a>
    &middot;
    <a href="https://github.com/YinceIuCode/AI_CS_Tutor/issues/new?labels=bug">Report Bug</a>
    &middot;
    <a href="https://github.com/YinceIuCode/AI_CS_Tutor/issues/new?labels=enhancement">Request Feature</a>
  </p>
</div>

<!-- TABLE OF CONTENTS -->
<details>
  <summary>Table of Contents</summary>
  <ol>
    <li>
      <a href="#about-the-project">About The Project</a>
      <ul>
        <li><a href="#built-with">Built With</a></li>
        <li><a href="#system-architecture">System Architecture</a></li>
      </ul>
    </li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
        <li><a href="#prerequisites">Prerequisites</a></li>
        <li><a href="#installation">Installation</a></li>
        <li><a href="#docker-deployment">Docker Deployment</a></li>
      </ul>
    </li>
    <li>
      <a href="#usage">Usage</a>
      <ul>
        <li><a href="#running-locally">Running Locally</a></li>
        <li><a href="#configuration-reference">Configuration Reference</a></li>
        <li><a href="#testing--linting">Testing &amp; Linting</a></li>
        <li><a href="#project-structure">Project Structure</a></li>
      </ul>
    </li>
    <li><a href="#roadmap">Roadmap</a></li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#contact">Contact</a></li>
    <li><a href="#acknowledgments">Acknowledgments</a></li>
  </ol>
</details>

---

<!-- ABOUT THE PROJECT -->
## About The Project

[![OffByOne System Architecture][product-screenshot]](docs/diagrams/01-system-architecture.png)

**OffByOne (`AI_CS_Tutor`)** is a full-stack educational platform originally developed for the **Computational Thinking** course at VNUHCM — University of Science (HCMUS). Instead of handing out instant solutions like generic chatbots, OffByOne turns a student's actual course materials into a structured mastery loop while enforcing strict academic grounding and Socratic guardrails.

Key capabilities:

* **Multi-Group Course-to-Roadmap DAG:** Create up to 5 isolated Course Groups per account. Upload syllabus and lecture PDFs (extracted via `PyMuPDF` with selective `Tesseract` OCR fallback) through a **3-Layer Fail-Closed Academic Gatekeeper** that rejects empty scans and non-academic files before indexing `1024`-dim `pgvector` chunks.
* **Two-Tier Lazy Lesson Synthesis:** Tier 1 builds the prerequisite Skill Tree + Capstone node; Tier 2 fast-tracks **Node 01** synchronously (~2–3 minutes to unlock the first lesson) while streaming remaining nodes in the background over SSE. Every node delivers **01 Theory**, **02 Quiz** (6 questions per standard node; 15 dual-batch questions for Capstone), and **03 C++17 Coding** with on-demand **Practice Mode** regeneration.
* **Sandboxed Code Judge & GDB Memory Visualizer:** Grade submissions inside an isolated `bubblewrap` / `RLIMIT` execution sandbox accompanied by a static AST/loop **Time & Space Big-O Estimator**, or launch an ephemeral zero-network Docker container (`offbyone-cpp-tracer`) with `GDB MI` + `LD_PRELOAD` heap hooks to inspect stack frames and pointers line by line.
* **OffByOne Socratic AI & Gamified Token Economy:** Chat with **OffByOne AI** for context-grounded hints that never leak answers. Earn difficulty-tiered XP (`175 / 250 / 350 XP`), unlock **12 Achievements**, and manage **3 Free Hints per task** backed by a persistent **Hint Tokens** wallet (`+5` starter tokens on registration, `+3` on every level-up).
* **Zero-Trust Auth & Security:** Stateless HS256 JWT sessions in `HttpOnly` cookies, 6-digit Email OTP verification & Forgot Password via **Gmail OAuth 2.0 HTTPS**, automatic Admin bootstrap, and Row-Level Security (RLS) across all 9 Supabase tables.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

### Built With

* [![Next][Next.js]][Next-url]
* [![React][React.js]][React-url]
* [![TypeScript][TypeScript-badge]][TypeScript-url]
* [![TailwindCSS][Tailwind-badge]][Tailwind-url]
* [![FastAPI][FastAPI-badge]][FastAPI-url]
* [![Python][Python-badge]][Python-url]
* [![Supabase][Supabase-badge]][Supabase-url]
* [![Docker][Docker-badge]][Docker-url]
* [![C++17][Cpp-badge]][Cpp-url]

<p align="right">(<a href="#readme-top">back to top</a>)</p>

### System Architecture

Detailed engineering documentation follows the **Diátaxis** framework in [`docs/README.md`](docs/README.md), including [`docs/explanation/system-architecture.md`](docs/explanation/system-architecture.md), [`docs/reference/api-contract.md`](docs/reference/api-contract.md), [`docs/reference/database-schema.md`](docs/reference/database-schema.md), and [`docs/reference/configuration.md`](docs/reference/configuration.md).

<details>
  <summary><strong>View Deep-Dive Pipeline &amp; Sandbox Diagrams (4K)</strong></summary>
  <br />
  <p><strong>02 — Fail-Closed Academic Gatekeeper &amp; Two-Tier Lazy RAG Pipeline</strong></p>
  <img src="docs/diagrams/02-rag-lazy-pipeline.png" alt="RAG Gatekeeper and Lazy Roadmap Pipeline">
  <br /><br />
  <p><strong>03 — C++17 Batch Code Judge &amp; Ephemeral GDB Visualizer Sequence</strong></p>
  <img src="docs/diagrams/03-sandbox-visualizer.png" alt="C++17 Judge and GDB Visualizer Sequence">
</details>

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

<!-- GETTING STARTED -->
## Getting Started

Follow these steps to get a complete local development copy running.
> **Vietnamese Guide:** Một bản hướng dẫn thực hành từng bước bằng tiếng Việt có sẵn tại [`docs/tutorials/getting-started-local.md`](docs/tutorials/getting-started-local.md).

### Prerequisites

* **Python 3.12+** (backend virtual environment lives in `backend/.venv`)
* **Node.js 20+** and **npm**
* **Git**
* **A free [Supabase](https://supabase.com) project** (PostgreSQL + `pgvector`)
* **An AI Provider:**
  * **Cloud:** [NVIDIA NIM](https://build.nvidia.com/) or any OpenAI-compatible API endpoint (OpenRouter, DeepSeek, Groq, etc.)
  * **Local (6 GB VRAM friendly):** [Ollama](https://ollama.com/) with `qwen2.5-coder:7b` (GPU) and `bge-m3` (CPU embeddings)
* **Optional Local Tooling:**
  * `g++` (C++17 compiler) + `bubblewrap` on Linux (on Windows local dev, set `API_JUDGE_BACKEND=process`)
  * **Docker Desktop** (required for the step-by-step C++ **GDB Memory Visualizer** and full-stack container runs)
  * `tesseract-ocr` (`tesseract-ocr-eng`) for scanned image-only PDFs

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/YinceIuCode/AI_CS_Tutor.git
   cd AI_CS_Tutor
   ```

2. **Initialize the Supabase database**
   * Open your Supabase project's **SQL Editor**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql), and click **Run** (enables `pgcrypto` & `vector`, creates all 9 tables, triggers, `match_group_chunks` / `match_reusable_syllabus_group` RPCs, and RLS policies).
   * Apply any incremental migrations in [`supabase/migrations/`](supabase/migrations/) (such as `003_add_user_hint_tokens.sql` and `004_add_user_onboarding_columns.sql`).
   * Copy your **Project URL**, **anon/publishable key**, and **service_role secret key** from **Project Settings → API**.

3. **Set up the FastAPI Backend (`backend/`)**

   *Linux / macOS:*
   ```bash
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   python -m pip install --upgrade pip
   pip install -r requirements.txt
   pip install -e ".[dev]"
   cp .env.example .env
   ```

   *Windows PowerShell:*
   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install --upgrade pip
   pip install -r requirements.txt
   pip install -e ".[dev]"
   Copy-Item .env.example .env
   ```

   Generate a random `>= 32`-character HMAC secret for `API_JWT_KEY` and fill in `backend/.env`:
   ```bash
   python -c "import secrets; print(secrets.token_hex(32))"
   ```
   * Set `SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `API_JWT_KEY`.
   * Configure your LLM & Embedding credentials (`LLM_*` and `EMBEDDING_*`; optionally `USE_EXTERNAL_LLM=true` + `EXTERNAL_LLM_*` for hybrid routing).
   * On Windows local dev, set `API_JUDGE_BACKEND=process` (and `ENABLE_EMAIL_OTP=false` if testing locally without Gmail OAuth credentials).

4. **Set up the Next.js Frontend (`frontend/`)**

   *Linux / macOS:*
   ```bash
   cd ../frontend
   npm install
   cp .env.example .env.local
   ```

   *Windows PowerShell:*
   ```powershell
   cd ..\frontend
   npm install
   Copy-Item .env.example .env.local
   ```

   Update `frontend/.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_KEY` (keep `NEXT_PUBLIC_API_URL=http://127.0.0.1:8000` and `NEXT_PUBLIC_USE_MOCK_DATA=false`).

5. **(Optional) Build the C++17 GDB Visualizer image for local non-Compose runs**
   ```bash
   docker build -t offbyone-cpp-tracer:latest backend/sandbox/cpp_tracer
   ```

### Docker Deployment

From the repository root, spin up the entire stack with a single command (`cpp-tracer-builder` automatically builds `offbyone-cpp-tracer:latest` and exits cleanly before `api` and `web` start):

```bash
docker compose up -d --build
```

> **Security Note:** `api` runs with `seccomp:unconfined` in [`docker-compose.yml`](docker-compose.yml) only where host Docker profiles block `CLONE_NEWUSER` for `bubblewrap`. Never run the container with `--privileged`.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

<!-- USAGE EXAMPLES -->
## Usage

### Running Locally

Open two terminals at the repository root `AI_CS_Tutor/`:

* **Terminal 1 — Backend API (`:8000`):**
  ```bash
  npm run backend
  # Or directly inside backend/ with .venv active:
  # uvicorn modules.api.__main__:app --reload --host 127.0.0.1 --port 8000
  ```
  * Health check: <http://127.0.0.1:8000/health>
  * Interactive Swagger UI: <http://127.0.0.1:8000/docs>

* **Terminal 2 — Web Client (`:3000`):**
  ```bash
  npm run frontend
  # Or directly inside frontend/:
  # npm run dev
  ```
  * App UI: <http://localhost:3000>

> **Tip:** On Windows, you can also run `npm run dev` from the repository root to launch both services together in an interactive two-panel TUI (`scripts/dev.py`).

### Configuration Reference

All backend environment settings are validated in [`backend/modules/common/config.py`](backend/modules/common/config.py). See [`backend/.env.example`](backend/.env.example), [`frontend/.env.example`](frontend/.env.example), and [`.env.example`](.env.example) for full templates.

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `SUPABASE_URL`, `SUPABASE_KEY` | Yes | Supabase Project URL and anon/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes (Prod) | Backend-only secret key used to bypass RLS safely on server writes |
| `API_JWT_KEY` | Yes | Self-generated HMAC secret (`>= 32` chars) signing `offbyone_access_token` cookies |
| `ALLOWED_ORIGINS` | No | Comma-separated CORS allowlist (defaults to `http://localhost:3000`) |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Yes | Fast/primary LLM endpoint (NVIDIA NIM or local Ollama `qwen2.5-coder:7b`) |
| `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL` | Yes | `1024`-dim embedding model (NVIDIA NIM or local CPU Ollama `bge-m3`) |
| `USE_EXTERNAL_LLM`, `EXTERNAL_LLM_*` | No | Optional `strong` OpenAI-compatible route for DAG, Quiz, Coding, and OffByOne AI |
| `API_JUDGE_BACKEND` | No | `auto`, `bubblewrap` (Linux/Docker prod), or `process` (Windows local dev) |
| `API_JUDGE_TIME_LIMIT`, `API_JUDGE_MEMORY` | No | Per-test CPU timeout (`2.0`s) and RAM limit (`256` MB) |
| `ENABLE_EMAIL_OTP`, `GMAIL_*` | No | Toggle 6-digit OTP & Welcome emails via Gmail API OAuth 2.0 (`false` skips OTP in dev) |
| `ALLOW_GUEST_LOGIN` | No | Allow guest sessions (`false` by default in production) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | No | Bootstrap/sync the Admin RBAC account automatically on FastAPI startup |

<details>
  <summary><strong>Common Troubleshooting Tips</strong></summary>
  <br />
  <ul>
    <li><strong><code>API_JWT_KEY is not configured</code>:</strong> Run <code>python -c "import secrets; print(secrets.token_hex(32))"</code> and paste the output into <code>backend/.env</code>.</li>
    <li><strong><code>503 Database service is currently unavailable</code>:</strong> Confirm <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> in <code>backend/.env</code> and verify <code>supabase/schema.sql</code> was executed.</li>
    <li><strong>Judge returns <code>503</code> on Windows:</strong> Set <code>API_JUDGE_BACKEND=process</code> in <code>backend/.env</code> (<code>bubblewrap</code> is Linux-only).</li>
    <li><strong>PDF upload returns <code>422</code>:</strong> Either the file was blocked by the 3-Layer Academic Gatekeeper (non-study document / 0 readable chunks) or <code>tesseract-ocr</code> is missing for scanned slides.</li>
    <li><strong>Stale Next.js chunks:</strong> Remove <code>frontend/.next</code> and restart <code>npm run frontend</code>.</li>
  </ul>
</details>

### Testing & Linting

* **Backend (`backend/` with `.venv` active):**
  ```bash
  pytest                     # Full test suite (Linux/Docker with bwrap & g++)
  ruff check .               # Python linter
  ruff format --check .      # Formatting verification
  ```
  *Windows local subset (skipping Linux `bubblewrap`/Docker GDB suites):*
  ```powershell
  .\.venv\Scripts\python.exe -m pytest -q --ignore=tests/manual --ignore=tests/module/evaluate_test.py --ignore=tests/api/evaluate_api_test.py --ignore=tests/visualizer_test.py
  ```

* **Frontend (`frontend/`):**
  ```bash
  npm run typecheck          # tsc --noEmit
  npm run lint               # ESLint
  npm run build              # Production Next.js build verification
  ```

### Project Structure

```text
AI_CS_Tutor/
├── backend/                     # FastAPI backend (Python 3.12)
│   ├── modules/                 # HTTP routers (authenticate, lecture, exercise, visualizer, tutor, gamification, admin)
│   ├── services/                # Core domain logic (ai, rag, document, database, exercise, gamification, visualizer)
│   ├── sandbox/cpp_tracer/      # Ephemeral GDB + LD_PRELOAD memory tracer Docker image
│   ├── tests/                   # Unit, API, and manual benchmark suites
│   └── Dockerfile
├── frontend/                    # Next.js 16 App Router client (TypeScript, Tailwind CSS 4, Monaco, XYFlow)
├── scripts/                     # Cross-platform dev runners & dual-panel TUI (run.py, dev.py)
├── supabase/                    # Consolidated PostgreSQL/pgvector schema.sql + SQL migrations
├── docs/                        # Diátaxis documentation (tutorials, how-to, reference, explanation)
│   └── diagrams/                # Editorial HTML/SVG sources + 4K PNG exports
├── docker-compose.yml           # Production orchestration (cpp-tracer-builder + api + web)
├── .env.example                 # Root Docker Compose environment template
└── README.md
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

<!-- ROADMAP -->
## Roadmap

- [x] Multi-Group Course Management & `pgvector(1024)` RAG Isolation
- [x] 3-Layer Fail-Closed Academic Document Gatekeeper & Selective OCR
- [x] Two-Tier Lazy DAG Generation (`Node 01` Fast-Track + Background SSE Workers)
- [x] 3-Stage Workspace (`01 Theory`, `02 Quiz`, `03 C++17 Coding`) & Practice Mode Regeneration
- [x] Sandboxed Code Judge, Static Big-O Complexity Estimator & Docker GDB Step-by-Step Visualizer
- [x] OffByOne Socratic AI Tutor, Tiered XP, 12 Achievements & Hint Tokens Economy
- [x] Gmail OAuth 2.0 Email OTP Verification, Admin Console & Interactive RPG Onboarding Tour
- [ ] Multi-Language Execution Sandbox Expansion (Python / Java memory visualizer support)
- [ ] Instructor Analytics Dashboard & Shared Classroom Course Groups

See the [open issues](https://github.com/YinceIuCode/AI_CS_Tutor/issues) for a full list of proposed features (and known issues).

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

<!-- CONTRIBUTING -->
## Contributing

Contributions are what make the open-source community such an amazing place to learn, inspire, and create. Any contributions you make are **greatly appreciated**.

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feat/amazing-feature`)
3. Commit your Changes (`git commit -m 'feat: add amazing feature'`)
4. Push to the Branch (`git push origin feat/amazing-feature`)
5. Open a Pull Request

### Project Team

| Member | Role |
| :--- | :--- |
| **Hoàng Đức Vinh** | Team Leader |
| **Võ Lê Hoàng** | Member |
| **Trần Ngọc Nghĩa** | Member |
| **Trần Quốc Dũng** | Member |
| **Phạm Bạch Đăng Khoa** | Member |
| **Phạm Trần Minh Tuấn** | Member |
| **Trương Hoàng Long** | Member |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

<!-- LICENSE -->
## License

Distributed under the MIT License. See [`LICENSE`](LICENSE) for more information.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

<!-- CONTACT -->
## Contact

* **Live Platform:** [https://offbyone-tutor.duckdns.org](https://offbyone-tutor.duckdns.org)
* **Project Repository:** [https://github.com/YinceIuCode/AI_CS_Tutor](https://github.com/YinceIuCode/AI_CS_Tutor)
* **Issue Tracker:** [https://github.com/YinceIuCode/AI_CS_Tutor/issues](https://github.com/YinceIuCode/AI_CS_Tutor/issues)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

<!-- ACKNOWLEDGMENTS -->
## Acknowledgments

* Computational Thinking Course — Faculty of Information Technology, VNUHCM - University of Science
* [Supabase](https://supabase.com) & [`pgvector`](https://github.com/pgvector/pgvector)
* [Monaco Editor](https://microsoft.github.io/monaco-editor/) & [React Flow (`@xyflow/react`)](https://reactflow.dev/)
* [NVIDIA NIM](https://build.nvidia.com/) & [Ollama](https://ollama.com/)
* [Diagram Design](https://github.com/cathrynlavery/diagram-design)
* [Best-README-Template](https://github.com/othneildrew/Best-README-Template)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- MARKDOWN LINKS & IMAGES -->
<!-- https://www.markdownguide.org/basic-syntax/#reference-style-links -->
[contributors-shield]: https://img.shields.io/github/contributors/YinceIuCode/AI_CS_Tutor.svg?style=for-the-badge
[contributors-url]: https://github.com/YinceIuCode/AI_CS_Tutor/graphs/contributors
[forks-shield]: https://img.shields.io/github/forks/YinceIuCode/AI_CS_Tutor.svg?style=for-the-badge
[forks-url]: https://github.com/YinceIuCode/AI_CS_Tutor/network/members
[stars-shield]: https://img.shields.io/github/stars/YinceIuCode/AI_CS_Tutor.svg?style=for-the-badge
[stars-url]: https://github.com/YinceIuCode/AI_CS_Tutor/stargazers
[issues-shield]: https://img.shields.io/github/issues/YinceIuCode/AI_CS_Tutor.svg?style=for-the-badge
[issues-url]: https://github.com/YinceIuCode/AI_CS_Tutor/issues
[license-shield]: https://img.shields.io/github/license/YinceIuCode/AI_CS_Tutor.svg?style=for-the-badge
[license-url]: https://github.com/YinceIuCode/AI_CS_Tutor/blob/main/LICENSE
[product-screenshot]: docs/diagrams/01-system-architecture.png

[Next.js]: https://img.shields.io/badge/Next.js_16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white
[Next-url]: https://nextjs.org/
[React.js]: https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB
[React-url]: https://react.dev/
[TypeScript-badge]: https://img.shields.io/badge/TypeScript_5-3178C6?style=for-the-badge&logo=typescript&logoColor=white
[TypeScript-url]: https://www.typescriptlang.org/
[Tailwind-badge]: https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white
[Tailwind-url]: https://tailwindcss.com/
[FastAPI-badge]: https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white
[FastAPI-url]: https://fastapi.tiangolo.com/
[Python-badge]: https://img.shields.io/badge/Python_3.12-3776AB?style=for-the-badge&logo=python&logoColor=white
[Python-url]: https://www.python.org/
[Supabase-badge]: https://img.shields.io/badge/Supabase_pgvector-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white
[Supabase-url]: https://supabase.com/
[Docker-badge]: https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white
[Docker-url]: https://www.docker.com/
[Cpp-badge]: https://img.shields.io/badge/C++17_%2F_GDB-00599C?style=for-the-badge&logo=cplusplus&logoColor=white
[Cpp-url]: https://isocpp.org/
