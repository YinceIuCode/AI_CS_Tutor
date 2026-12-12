# System Architecture — OffByOne (`AI_CS_Tutor`)

> Tài liệu kiến trúc tổng thể hợp nhất (Single Source of Truth), đồng bộ trực tiếp theo mã nguồn hiện tại trong `api/`, `web/` và [`supabase/schema.sql`](../supabase/schema.sql).

## Mục lục

1. [Tổng quan hệ thống & Luồng dữ liệu](#1-tổng-quan-hệ-thống--luồng-dữ-liệu)
2. [Cấu trúc gói mã nguồn Backend](#2-cấu-trúc-gói-mã-nguồn-backend)
3. [Multi-Group RAG & Xử lý tài liệu PDF/OCR](#3-multi-group-rag--xử-lý-tài-liệu-pdfocr)
4. [AI Roadmap Pipeline, Capstone & OffByOne AI Tutor](#4-ai-roadmap-pipeline-capstone--offbyone-ai-tutor)
5. [Code Judge Sandbox & Docker GDB Visualizer](#5-code-judge-sandbox--docker-gdb-visualizer)
6. [Xác thực, Phân quyền & Gamification](#6-xác-thực-phân-quyền--gamification)
7. [Cấu hình hệ thống (`Settings`)](#7-cấu-hình-hệ-thống-settings)
8. [Vận hành, Quan sát & Kiểm thử](#8-vận-hành-quan-sát--kiểm-thử)

---

## 1. Tổng quan hệ thống & Luồng dữ liệu

OffByOne gồm 2 ứng dụng chính:
- **Frontend (`web/`):** Next.js 16 (App Router, React 19, TypeScript, Tailwind CSS 4), React Flow + Dagre cho Learning Roadmap, Monaco Editor + KaTeX cho Workspace.
- **Backend (`api/`):** FastAPI (Python 3.12+), phục vụ REST API + SSE Streaming, kết nối Supabase PostgreSQL (`pgvector`), cụm LLM (External 27B / NVIDIA NIM / Local Ollama), Judge Sandbox (`bubblewrap` / `process`) và Docker GDB Tracer (`offbyone-cpp-tracer`).

```mermaid
flowchart LR
    Web["Next.js Client (web/)"] -->|HTTP/JSON + Cookies + SSE| API["FastAPI App (modules/api/__main__.py)"]
    API --> Auth["modules/authenticate"]
    API --> Lecture["modules/lecture + groups + ocr"]
    API --> Tutor["modules/tutor (OffByOne AI SSE)"]
    API --> Exercise["modules/exercise (Judge)"]
    API --> Viz["modules/visualizer (GDB)"]
    API --> Gamify["modules/gamification (XP/Badges)"]
    API --> Admin["modules/admin"]

    Lecture --> RAG["services/rag (Ingestion + Roadmap Pipeline)"]
    Lecture --> Doc["services/document (PyMuPDF / Selective OCR)"]
    Tutor --> LLM["services/ai/llm_client (Strong / Fast / Ollama)"]
    RAG --> LLM
    Exercise --> Constraints["services/exercise/constraints"]
    Exercise --> GamifySvc["services/gamification"]
    Lecture --> GamifySvc
    Gamify --> GamifySvc

    Auth --> DBS["services/database (DatabaseService)"]
    Lecture --> DBS
    Tutor --> DBS
    Exercise --> DBS
    GamifySvc --> DBS
    Admin --> DBS

    DBS -->|supabase-py + pgvector| Supabase[("Supabase PostgreSQL")]
    Exercise --> Sandbox["bubblewrap / process + gcc/g++/python3"]
    Viz --> DockerGDB["Docker: offbyone-cpp-tracer"]
```

### Vòng đời Request (Request Lifecycle)
1. `RequestContextMiddleware` gán/echo `X-Request-Id` và log `method`, `path`, `status` (không log body).
2. `CORSMiddleware` áp dụng `ALLOWED_ORIGINS` kèm `allow_credentials=True`.
3. FastAPI validate payload bằng Pydantic (`extra="ignore"` để tương thích ngược); lỗi validation trả `422` theo chuẩn envelope.
4. Các route bảo vệ chạy dependency xác thực (`get_current_user`, `require_role`, `require_self_or_admin`).
5. Handler gọi `DatabaseService` / `services.rag` / `services.ai` / `Judge` / `DockerGDB` và trả `success_response` hoặc `error_response`.

---

## 2. Cấu trúc gói mã nguồn Backend

```text
api/
├── main.py                      # Entry point re-exporting modules.api.__main__:app
├── modules/
│   ├── api/__main__.py          # App factory, middleware, CORS, router registration, /health
│   ├── authenticate/            # login, signup, logout, security (bcrypt/JWT/rate-limit), deps
│   ├── common/                  # config.py (Settings), error.py, telemetry.py, request.py, response.py
│   ├── lecture/                 # groups.py, roadmap.py, roadmap_generator.py, ocr.py, tutor.py
│   ├── tutor.py                 # OffByOne AI Socratic Tutor (SSE streaming, RAG context, anti-guessing)
│   ├── exercise/                # evaluate.py + sandbox.py (bubblewrap / process judge)
│   ├── gamification/            # GET /api/achievements
│   ├── judge/                   # evaluate.py (legacy /api/code/* routes)
│   ├── visualizer/              # trace.py (POST /api/visualizer/trace)
│   └── admin.py                 # Admin RBAC console (/api/admin/*)
├── services/
│   ├── ai/                      # llm_client.py, language_policy.py, client.py, ai.py
│   ├── database/                # DatabaseService facade + mixins (users, groups, chunks, roadmap, ...)
│   ├── document/                # pdf.py (PDF validation, native extraction, selective OCR)
│   ├── exercise/                # constraints.py (C++17 library & syntax constraint checks)
│   ├── gamification/            # achievements_catalog.py, service.py (XP, ranks, node evaluation)
│   ├── rag/                     # ingestion.py (chunking + 1024d embed), roadmap_pipeline.py
│   └── visualizer/              # cpp_gdb_runner.py, adapter.py, opt_runner.py
├── sandbox/cpp_tracer/          # Dockerfile + gdb_tracer.py for offbyone-cpp-tracer
└── runtime/                     # Temp judge dirs & local OCR JSON indexes (git-ignored)
```

---

## 3. Multi-Group RAG & Xử lý tài liệu PDF/OCR

### Mô hình Multi-Group
- **1 Group = 1 Course = 1 Roadmap độc lập** (tối đa **5 Groups / user**).
- Mọi truy vấn RAG (`match_group_chunks`) đều cô lập tuyệt đối theo `group_id`.
- Mỗi PDF có vai trò (`role`):
  - `syllabus`: dẫn hướng sinh khung lộ trình **Tier 1 (Skeleton)**.
  - `lecture`: lập chỉ mục chunk vector `1024d` phục vụ **Tier 2 (Grounded Content)** và OffByOne AI; hỗ trợ gắn `pinned_node_ids` (phạm vi từng node hoặc rỗng để áp dụng cho toàn group).

### Quy trình trích xuất PDF & Selective OCR (`services/document/pdf.py`, `services/rag/ingestion.py`)
1. **Validation:** Kiểm tra đuôi `.pdf`, header `%PDF-`, kích thước tối đa `API_OCR_MAX_FILE_MB` (mặc định `25 MB`), số trang tối đa `API_OCR_MAX_PAGES` (`500`).
2. **Native-first extraction:** Trích xuất văn bản trực tiếp bằng `PyMuPDF` (`fitz`) / `pypdf`.
3. **Selective OCR:** Chỉ gọi `pypdfium2` + `Tesseract` cho các trang có lượng ký tự nhỏ hơn `API_OCR_MIN_TEXT_CHARS` (`40`). Nếu toàn bộ PDF là trang scan nhưng máy thiếu Tesseract, trả `422`.
4. **Chunking & Deduplication:**
   - Pipeline RAG chia đoạn theo trang với `CHUNK_TARGET_SIZE = 700` ký tự, `CHUNK_OVERLAP = 100`, khử ký tự điều khiển PostgreSQL (`sanitize_postgres_text`). *(Biến `API_OCR_CHUNK_SIZE=1000` chỉ dùng trong `services/document/pdf.py` cho luồng legacy `/lecture/documents`).*
   - Tái sử dụng embedding theo `content_hash` (**Delta Embedding**), chia lô upsert tối đa `30` chunk/lần qua HTTP/1.1 (`http2=False`, retry với backoff).
   - **Embedding model:** `EMBEDDING_DIMENSIONS = 1024` (NVIDIA NIM `nemotron-3.5-embed-1b` hoặc Ollama `bge-m3` ép chạy CPU `num_gpu: 0`).
5. **Strict Grounding:** Ngưỡng tương đồng `GROUNDING_THRESHOLD = 0.35` (tái sử dụng syllabus ngữ nghĩa `COW_SEMANTIC_THRESHOLD = 0.94`). Nếu chunk truy hồi dưới ngưỡng, node được đánh dấu `ungrounded` thay vì bịa kiến thức.

---

## 4. AI Roadmap Pipeline, Capstone & OffByOne AI Tutor

### Multi-Tier Lazy Generation, Capstone & Practice Mode (`services/rag/roadmap_pipeline.py`)
Không bao giờ sinh toàn bộ roadmap + toàn bộ bài tập trong một lệnh LLM duy nhất. Hệ thống đi theo chuỗi:
1. **Tier 1 — Skeleton (`generate_group_skeleton`):** Route `strong` LLM sinh cây kỹ năng (Strict Tree DAG 1..4 tier, mỗi node con đúng 1 `prerequisites` ở tier thấp hơn). Khi `len(nodes) >= 2`, hệ thống tự động nối thêm node **Capstone & Final Review** (`_append_capstone_node`) nhận toàn bộ leaf nodes làm điều kiện tiên quyết.
2. **Tier 2 — Lazy & Background Generation (`generate_node_tasks`):** Khi sinh viên mở node (hoặc sinh nền sau skeleton và theo dõi qua `GET /api/groups/{group_id}/roadmap/status`), sinh tuần tự: `01 Theory` (`fast`) → `02 Quiz` (`fast`, xáo trộn đáp án trong Python) → `03 Coding` (`strong`, bắt buộc C++17 không VLA, có `// TODO`).
3. **Practice Mode (`regenerate_single_node_task`):** Cho phép sinh lại đề `quiz` hoặc `coding` mới qua `POST /api/nodes/{node_id}/quiz/regenerate` và `/coding/regenerate` kèm anti-duplication prompt, vẫn bảo toàn trạng thái hoàn thành của node (`preserve_completed=True`).
4. **Incremental DAG Merge (`sync_group_roadmap`):** Khi tải lên PDF mới chưa đồng bộ, LLM ánh xạ vào node cũ (`map_to_existing`) hoặc tạo node mới (`new_nodes`) mà không làm mất tiến độ.
5. **Resilient JSON Parser (`parse_llm_json`):** Bóc `<think>...</think>`, trích object `{...}` cân bằng ngoặc, sửa dấu `\` của LaTeX, hỗ trợ `json-repair` fallback.

### Ràng buộc Local AI (Ollama — 6 GB VRAM)
- LLM `qwen2.5-coder:7b` chạy trên GPU **tuần tự nghiêm ngặt** (dùng async lock, không bắn đồng thời để tránh VRAM thrashing).
- Embedding `bge-m3` ép chạy trên CPU (`num_gpu: 0`).

### OffByOne AI Socratic Tutor (`modules/tutor.py` & `services/ai/language_policy.py`)
- Giao tiếp thời gian thực qua **SSE Streaming** (`POST /api/tutor/chat`), hỗ trợ lịch sử hội thoại theo `node_id` (`GET/DELETE /api/tutor/history`), tự động fallback từ `strong` sang `fast` LLM khi lỗi.
- **Các khối luật cốt lõi trong System Prompt:**
  - `LANGUAGE_POLICY_CHAT`: Bám ngôn ngữ tin nhắn mới nhất của sinh viên, giữ thuật ngữ CS/IT tiếng Anh, chống trượt từ ngoại lai.
  - `ANTI-PARROTING` & `ANTI-SYCOPHANCY`: Không lặp lại câu hỏi của sinh viên; không khen bừa khi sinh viên hiểu sai khái niệm.
  - `SCOPE GUARDRAIL` (3 cấp): Node khác trong roadmap (Level 1) / Kiến thức nền CS (Level 2) / Lạc đề & prompt injection (Level 3).
  - **Quiz Zero-Spoiler & Anti-Guessing Probe:** Khi `isCorrect != True` và `quizCompleted != True`, hệ thống lọc sạch toàn bộ trường đáp án (`correctAnswer`, `correctIndex`, `explanation`, `isCorrect`...) khỏi context LLM và cấm tuyệt đối xác nhận/phủ nhận phương án sinh viên hỏi đoán.
  - **Quiz Post-Answer Explanation:** Khi sinh viên đã trả lời đúng (`isCorrect=True`) hoặc hoàn thành quiz (`quizCompleted=True`), tự động tắt Zero-Spoiler để giải thích đáp án đúng và các phương án nhiễu.
  - **Natural Progressive Hinting:** Điều chỉnh độ sâu gợi ý tự nhiên theo `history` qua nút *Ask OffByOne for a Hint*.

---

## 5. Code Judge Sandbox & Docker GDB Visualizer

### Code Judge (`modules/exercise/evaluate.py`, `sandbox.py`, `services/exercise/constraints.py`)
- **Pre-compile Constraint Check:** Kiểm tra ràng buộc thư viện/cú pháp C++17 (VD: cấm thư viện ngoài chuẩn hoặc VLA nếu đề yêu cầu) trước khi biên dịch.
- **Luồng chấm bài:** Biên dịch 1 lần (`g++ -std=c++17 -O2 -fmax-errors=10` cho C++, `gcc -O2 -fmax-errors=10` cho C) → chạy từng test case trong tiến trình con có giới hạn tài nguyên → tổng hợp verdict xấu nhất: `AC < WA < RE < TLE < MLE < CE < CONSTRAINT_VIOLATION`.
- **Backend cô lập:**
  - `bubblewrap` (production/Linux): `--unshare-all --unshare-user --disable-userns --cap-drop ALL --new-session`, mount read-only `/w`, `/b` cho compile, `/io` cho stdin/stdout/stderr, áp dụng `ulimit` + `taskset`.
  - `process`: chỉ dùng cho phát triển/test local trên Windows (không cô lập filesystem/network). Chế độ `auto` **fail-closed** (`503`) nếu thiếu `bwrap`.
- **Giới hạn mặc định:** `2.0s` runtime, `10.0s` compile, `256 MB` RAM runtime, `512 MB` RAM compile, `64` PIDs, `1024 KB` output, tối đa `100` test cases / `64 KB` source / `1 MB` input.
- **Bảo mật test ẩn:** Hidden tests (`isPublic: false`) bị ẩn hoàn toàn `input`/`expected`/`actual` trong response (`hidden: true`).

### Docker GDB Visualizer (`services/visualizer/cpp_gdb_runner.py`, `modules/visualizer/trace.py`)
- Nhận mã C++ qua `POST /api/visualizer/trace`, chạy trong container `offbyone-cpp-tracer` cô lập hoàn toàn (`--network none --memory=256m --cpus=1 --cap-drop=ALL --security-opt=no-new-privileges`, timeout `12s`).
- Trả về danh sách frame thực thi từng dòng (call stack, biến cục bộ, con trỏ/heap, stdout, hoặc lỗi biên dịch/runtime kèm số dòng).

---

## 6. Xác thực, Phân quyền & Gamification

- **Mật khẩu (`modules/authenticate/security.py`):** Băm bằng `bcrypt` (cost 12) kèm `DUMMY_BCRYPT_HASH` timing mitigation khi email không tồn tại (chỉ hỗ trợ verify-nâng-cấp đối với hash demo cũ `offbyone_demo_hash::`).
- **Dual JWT (HS256):**
  - `access_token` (mặc định 15 phút) và `refresh_token` (mặc định 7 ngày).
  - Truyền qua `Authorization: Bearer <token>` hoặc `HttpOnly` cookie (`accessToken` / `access_token`, `SameSite=Lax`).
- **Rate Limiting:** `LoginRateLimiter` in-memory theo `client_ip:email` (khóa tạm 30s từ lần sai thứ 3–4, khóa 300s khi đạt `API_LOGIN_MAX_FAILURES=5`).
- **Phân quyền (FastAPI Dependencies + Next.js Middleware):**
  - `get_current_user`: `/api/groups/*`, `/api/tutor/*`, `/api/nodes/*/regenerate`, `/exercise/submissions`, `/api/achievements`, `/authenticate/users/me`.
  - `require_self_or_admin`: `/api/progress/{user_id}` và `/lecture/users/{user_id}/progress`.
  - `require_role("admin", "tutor")`: `/api/admin/*`, `GET /api/documents`, và `POST /lecture/documents`.
  - `web/middleware.ts`: bảo vệ tuyến `/admin/:path*` phía Next.js server.
- **Gamification (`modules/gamification`, `services/gamification`):** Tính XP theo loại task (`theory`/`quiz`/`coding`), nâng cấp Rank Tier, đánh giá mở khóa huy hiệu (`first_blood`, `one_shot`, `perfectionist`, `xray_vision`, `zeros_apprentice` / *OffByOne's Apprentice*...) lưu tại `public.user_achievements`, và báo hiệu `capstoneJustUnlocked` / `courseCompleted`.

---

## 7. Cấu hình hệ thống (`Settings`)

Toàn bộ cấu hình được định nghĩa có kiểu tại [`api/modules/common/config.py`](../api/modules/common/config.py) (`pydantic-settings`), đọc từ `api/.env` và biến môi trường hệ thống. Xem hướng dẫn thiết lập chi tiết tại [setup-local.md](setup-local.md) và [`api/.env.example`](../api/.env.example).

Các giá trị enum không hợp lệ (`API_JWT_ALGORITHM`, `API_JUDGE_BACKEND`, `API_JUDGE_OUTPUT_COMPARISON`, `API_COOKIE_SAMESITE`) sẽ **fail-fast** ngay lúc khởi động.

---

## 8. Vận hành, Quan sát & Kiểm thử

- **Logging & Correlation:** `configure_logging()` dùng `API_LOG_LEVEL` (mặc định `INFO`, hạ `httpx`/`httpcore` xuống `WARNING`). Mỗi response đều kèm header `X-Request-Id`.
- **Health check:** `GET /health` trả `{ status, databaseConfigured, judgeConfigured }` (dùng cho Docker `HEALTHCHECK` mỗi 30s).
- **Docker Backend (`api/Dockerfile`):** Image Python 3.12 slim tích hợp `bubblewrap`, `gcc`, `g++`, `taskset`, `tesseract-ocr`, chạy dưới user không đặc quyền `app` (UID 10001), lưu file tạm tại `/app/runtime/`.
- **Kiểm thử tự động (`api/tests/`):** Hiện gồm **25 file test tự động** (`*_test.py`) tách lớp `tests/module/`, `tests/api/` và các suite chuyên biệt (RAG, DAG, Sync, OffByOne AI Tutor, LLM Client, Gamification, Constraints, Visualizer).
