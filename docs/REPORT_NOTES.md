# OffByOne (AI CS Tutor) — Technical Report Notes

> Tài liệu ghi chú kỹ thuật tổng hợp trực tiếp từ codebase hiện tại (`api/`, `web/`, [`supabase/schema.sql`](../supabase/schema.sql)), phục vụ viết báo cáo đồ án.

---

## 1. Tech Stack & Phiên bản

### Frontend (`web/package.json`)
- **Framework & Runtime:** Next.js `16.4.6` (App Router), React `19.3.0`, TypeScript `^5`, Tailwind CSS `^4`.
- **State & Data Fetching:** `@tanstack/react-query` `^5.105.0`, `@supabase/supabase-js` `^2.119.0`, `@supabase/ssr` `^0.12.7`.
- **Roadmap Graph & Layout:** `@xyflow/react` `^12.12.0` (React Flow), `@dagrejs/dagre` `^3.1.3`.
- **IDE & Math Rendering:** `monaco-editor` `^0.58.0` (`@monaco-editor/react` `^4.7.0`), `katex` `^0.19.1`, `remark-math` `^6.0.0`, `rehype-katex` `^7.0.1`.
- **UI Primitives & Effects:** `@base-ui/react` `^1.9.0`, `shadcn` `^4.22.0`, `lucide-react` `^1.58.0`, `next-themes` `^0.4.6`, `canvas-confetti` `^1.9.4`.

### Backend (`api/pyproject.toml` & `api/requirements.txt`)
- **Framework & Server:** Python `>=3.12`, FastAPI `>=0.115`, Uvicorn `>=0.30`, Pydantic / `pydantic-settings` `>=2.4`.
- **Database & Auth:** `supabase` `>=2.10` (PostgreSQL + `pgvector`), `httpx` `>=0.27` (HTTP/1.1 + retry), `PyJWT` `>=2.9`, `bcrypt` `>=4.1`.
- **PDF & OCR Ingestion:** `PyMuPDF` (`fitz`, native text extraction), `pypdf` `>=5.0`, `pypdfium2` `>=4.30`, `pytesseract` `>=0.3.13`, `Pillow` `>=10.0`.
- **AI / LLM & Sandbox:** OpenAI-compatible HTTP client (NVIDIA NIM / University 27B API / Local Ollama), `json-repair`, Google Gemini optional fallback, Docker + GDB (`offbyone-cpp-tracer`), Linux `bubblewrap` (`bwrap`) / `process` sandbox.
- **Testing & Lint:** `pytest` `>=8.0`, `ruff` `>=0.6`.

---

## 2. Kiến trúc & Thống kê hệ thống

### Tổng số API Endpoints (**78 operations / 70 paths** đăng ký trên FastAPI)
| Nhóm Module | File nguồn | Số lượng | Endpoint tiêu biểu |
|---|---|---:|---|
| **Course Groups, RAG & Sync** | `api/modules/lecture/groups.py`, `ocr.py` | 19 | `GET/POST /api/groups`, `POST /api/groups/{id}/documents`, `GET .../roadmap/status`, `POST .../roadmap/generate/stream`, `POST .../roadmap/sync`, `POST .../nodes/{id}/generate/stream`, `POST /lecture/documents` |
| **Roadmap, Practice Mode, Quiz & Progress** | `api/modules/lecture/roadmap.py` | 22 | `GET /lecture/roadmaps`, `GET /api/roadmap/nodes/{id}`, `GET /api/tasks/{id}`, `POST /api/quiz/evaluate`, `POST /api/nodes/{id}/quiz/regenerate`, `POST /api/nodes/{id}/coding/regenerate`, `GET/PUT /api/progress/{user_id}`, `GET/PATCH /lecture/users/{id}/progress` |
| **Authentication** | `api/modules/authenticate/{login,signup,logout}.py` | 13 | `POST /authenticate/sessions`, `POST /authenticate/users`, `GET /authenticate/users/me`, `POST /authenticate/guests`, cùng bộ alias `/api/auth/{login,register,signup,refresh,me,guest,logout}` |
| **Admin & Knowledge Ops** | `api/modules/admin.py` | 10 | `GET /api/documents`, `GET /api/admin/ai-status`, `POST /api/admin/knowledge/upload`, `GET/POST/DELETE /api/admin/tables/{table}`, `GET /api/admin/inspect` |
| **Exercise / Judge** | `api/modules/exercise/evaluate.py`, `modules/judge/evaluate.py` | 5 | `POST /exercise/runs`, `POST /exercise/submissions`, cùng legacy `/api/code/run`, `/api/code/submit`, `/api/evaluate` |
| **Socratic Tutor (OffByOne AI)** | `api/modules/tutor.py`, `modules/lecture/tutor.py` | 5 | `POST /api/tutor/chat` (SSE stream), `GET/DELETE /api/tutor/history`, `POST /api/progress/draft`, `POST /lecture/tasks/{id}/guidance` |
| **GDB Visualizer** | `api/modules/visualizer/trace.py` | 1 | `POST /api/visualizer/trace` |
| **Gamification** | `api/modules/gamification/__init__.py` | 1 | `GET /api/achievements` |
| **Health / Metadata** | `api/modules/api/__main__.py` | 2 | `GET /`, `GET /health` |

### Các bảng chính trong Supabase ([`supabase/schema.sql`](../supabase/schema.sql) — 9 bảng)
1. `public.users` (`email`, `full_name`, `password_hash`, `role`, `account_type`, `policy_accepted_at`, `policy_version`, `hint_tokens`, `roadmap_onboarding_completed`, `workspace_onboarding_completed`)
2. `public.course_groups` (`user_id`, `name`, `source_syllabus_hash`, `outline_embedding vector(1024)`, `is_reusable` — tối đa 5 Course Group / user)
3. `public.knowledge_documents` (`group_id`, `user_id`, `name`, `role`: `syllabus`/`lecture`, `pinned_node_ids text[]`, `file_hash`, `page_count`, `status`, `chunks_count`)
4. `public.document_chunks` (`file_hash`, `content_hash`, `page_number`, `chunk_index`, `content`, `content_length`, `embedding vector(1024)` + RPC `match_group_chunks` & `match_reusable_syllabus_group`)
5. `public.roadmap_nodes` (`group_id`, `document_id`, `short_code`, `prerequisites`, `target_complexity`, `socratic_profile`, `grounding_status`, `retrieval_query`)
6. `public.tasks` (`node_id`, `task_type`: `theory`/`quiz`/`coding`, `content` JSONB)
7. `public.user_progress` (`completed_tasks`, `quiz_answers`, `code_drafts`, `hints_remaining`, `roadmap_flow_state`, `tutor_state`)
8. `public.code_submissions` (`action_type`, `status`, `code`, `passed_test_cases`, `total_test_cases`, `runtime_ms`, `memory_mb`, `test_case_results`)
9. `public.user_achievements` (`user_id`, `achievement_id`, `unlocked_at` — lưu huy hiệu Gamification)

### Sơ đồ luồng dữ liệu chính
```mermaid
flowchart LR
    U[Student / Next.js Web] -->|Upload PDF| ING[RAG Ingestion: PyMuPDF / OCR + Chunking + 1024d Embed]
    ING --> DB[(Supabase PostgreSQL + pgvector)]
    U -->|Generate / Sync Roadmap| RP[Roadmap Pipeline: Tier 1 DAG + Capstone -> Tier 2 Lazy Tasks]
    DB -->|Vector Search by group_id & pinned_node_ids| RP
    RP -->|LLM Strong / Fast| LLM[External 27B / NVIDIA NIM / Local Ollama]
    RP -->|Save Nodes & Tasks| DB
    U -->|Theory / Quiz / Coding / Practice Mode| WS[Workspace IDE + KaTeX + Monaco]
    WS -->|Run / Submit| J[Judge Sandbox: bwrap / process]
    WS -->|Visualize C++| V[Docker GDB Tracer: offbyone-cpp-tracer]
    WS -->|SSE Chat & Hint| Z[OffByOne AI Tutor + RAG Context]
    DB -->|Chunks & History| Z
    Z --> LLM
```

---

## 3. Chi tiết kỹ thuật các module lõi

### RAG Pipeline (`api/services/rag/ingestion.py`, `roadmap_pipeline.py`, `services/database/chunks.py`)
- **Trích xuất PDF:** Ưu tiên native text qua `PyMuPDF` (`fitz`), chỉ fallback OCR cho trang ảnh/scan.
- **Chunking:** `CHUNK_TARGET_SIZE = 700` ký tự, `CHUNK_OVERLAP = 100` ký tự; khử ký tự điều khiển PostgreSQL (`sanitize_postgres_text`).
- **Embedding & Deduplication:** Vector `1024` chiều (`EMBEDDING_DIMENSIONS = 1024`, `bge-m3` ép CPU `num_gpu: 0` khi chạy Ollama local, hoặc NVIDIA NIM `nemotron-3.5-embed-1b`). Tái sử dụng embedding theo `content_hash` (Delta Embedding) và chia lô upsert tối đa `30` chunk/lần qua HTTP/1.1 (`http2=False`, retry với backoff).
- **Cô lập phạm vi & Capstone:** Truy vấn `match_group_chunks` lọc chặt theo `group_id` và `node_id` (ưu tiên tài liệu đã `Pin`). Ngưỡng grounding `GROUNDING_THRESHOLD = 0.35`, tái sử dụng syllabus `COW_SEMANTIC_THRESHOLD = 0.94`. Node cuối khóa **Capstone & Final Review** tự động nối sau các leaf nodes để tổng hợp kiến thức toàn môn.

### LLM & Prompt Engineering (`api/services/ai/llm_client.py`, `language_policy.py`, `modules/tutor.py`)
- **Định tuyến mô hình:** Hỗ trợ mô hình Fast (`nvidia/nemotron-3.5-lightning-30b-a3b` / Ollama `qwen2.5-coder:7b`) cho Theory/Quiz và Strong (External 27B API) cho Roadmap DAG, Coding & OffByOne AI Chat; tự động fallback sang Fast LLM nếu Strong API lỗi.
- **Bộ parse JSON chịu lỗi LaTeX (`parse_llm_json`):** Bóc `<think>...</think>` và code fence, trích xuất object `{...}` cân bằng ngoặc, tự sửa dấu `\` chưa double-escape (`\partial`, `\nabla`, `\frac`, `\beta`, `\times`...), xóa trailing comma, hỗ trợ `json-repair` fallback.
- **Chính sách ngôn ngữ (`LANGUAGE_POLICY_CONTENT`, `LANGUAGE_POLICY_CHAT`):** Nội dung bài học tự bám ngôn ngữ chủ đạo của slide; Chat **OffByOne AI** bám ngôn ngữ tin nhắn mới nhất của sinh viên.
- **Cơ chế Socratic (`OffByOne AI`):** `Zero-Spoiler` + `Anti-Parroting` + `Anti-Sycophancy` + `Scope Guardrail` 3 cấp + **Natural Progressive Hinting** + **Post-Answer Explanation** khi quiz đã trả lời đúng hoặc hoàn thành.

### Judge Sandbox & GDB Visualizer (`api/modules/exercise/`, `api/services/visualizer/`)
- **Judge Sandbox (`evaluate.py`, `sandbox.py`):**
  - Backend: `bubblewrap` (`bwrap` cô lập namespace + read-only filesystem) và `process` (dev/test local trên Windows).
  - Giới hạn mặc định: `2.0s` runtime, `10.0s` compile, `256 MB` RAM runtime, `512 MB` RAM compile, `64` PIDs, `1024 KB` output, tối đa `100` test case / `64 KB` source / `1 MB` input.
  - Biên dịch C++17 bằng `g++ -std=c++17 -O2 -fmax-errors=10`, so sánh output mặc định theo chế độ `tokens`, kiểm tra constraint C++17 trước khi biên dịch (`services/exercise/constraints.py`).
  - Che kín hidden test (`isPublic: false` → `input/expected/actual = ""`, `hidden: true`) và strip `solution_code`/`referenceSolution` khi trả task về client.
- **GDB Visualizer (`cpp_gdb_runner.py`, `trace.py`):**
  - Chạy container cô lập `offbyone-cpp-tracer` (`--network none --memory=256m --cpus=1 --cap-drop=ALL --security-opt=no-new-privileges`, timeout `12s`), trả trace từng bước (stack frames, biến, heap/con trỏ, stdout, runtime/compile error kèm số dòng).

---

## 4. Danh sách tính năng đã hoàn thiện trên UI (`web/`)

1. **Learning Roadmap (`/roadmap`):** Biểu đồ DAG tương tác (`React Flow` + `Dagre`), hỗ trợ **Capstone Node**, thanh lọc `All | Beginner | Intermediate | Advanced`, polling tiến độ sinh node nền (`/roadmap/status`), sidebar tiến độ + Node Detail Drawer, và nút **Sync Updates (N)**.
2. **Knowledge Sources Modal (`RagSourcesModal.tsx`):** Modal 2 cột quản lý PDF `Lecture`/`Syllabus`, progress bar theo thời gian thực, multi-select `Scope` theo node, retry/xóa và `Sync Roadmap`.
3. **Theory Workspace (`01 Theory`):** Render Markdown + KaTeX (`TheoryMarkdownView.tsx`), trích dẫn trang slide, đánh dấu hoàn thành mở khóa Quiz.
4. **Quiz Workspace (`02 Quiz`) & Practice Mode:** Trắc nghiệm nhiều câu, render KaTeX + `wrapBareLatex`, chấm đáp án server-side không lộ đáp án trước khi chọn, kèm nút sinh bộ câu hỏi **Practice Mode** mới (`/quiz/regenerate`).
5. **Coding & GDB Visualizer Workspace (`03 Coding`) & Practice Mode:** IDE chia cột kéo thả (`Monaco Editor` + `ProblemDescriptionPanel` + `CodeAnalysisPanel`), nối Judge Sandbox thật (`/exercise/runs`, `/exercise/submissions`), **Practice Mode** (`/coding/regenerate`), và **Visualize** bộ nhớ Stack/Heap theo từng bước.
6. **OffByOne AI Socratic Tutor (`SocraticTutorPanel.tsx`):** Streaming SSE mượt, render Markdown + KaTeX, nút `Ask OffByOne for a Hint`, tự động đính kèm `quizContext` và `codingContext`.
7. **Gamification:** XP badge trên header, level/rank tier, bảng thành tựu (`GET /api/achievements`), modal chúc mừng hoàn thành node / mở khóa Capstone / hoàn thành khóa học (`NodeClearedModal.tsx`).

---

## 5. Bộ kiểm thử tự động (`api/tests/` — 25 file test tự động)

- **Database & RAG Ingestion (4 file):** `module/database_test.py`, `rag_retry_and_sanitize_test.py`, `delta_embedding_test.py`, `module/document_test.py`.
- **Roadmap DAG, Sync & Progressive Push (4 file):** `roadmap_dag_test.py`, `roadmap_sync_test.py`, `api/roadmap_api_test.py`, `progressive_push_test.py`.
- **LLM Client & OffByOne AI Tutor (5 file):** `tutor_chat_test.py`, `llm_client_test.py`, `module/ai_test.py`, `api/tutor_api_test.py`, `nvidia_nim_test.py`.
- **Auth, App, Gamification & Admin (6 file):** `api/app_api_test.py`, `api/auth_api_test.py`, `api/document_api_test.py`, `api/gamification_api_test.py`, `admin_test.py`, `signup_policy_test.py`.
- **Coding Constraints, Judge Sandbox & GDB Visualizer (5 file):** `coding_starter_sanity_test.py`, `windows_process_judge_test.py`, `module/evaluate_test.py`, `api/evaluate_api_test.py`, `visualizer_test.py`.
- **Theory Normalization (1 file):** `theory_markdown_normalize_test.py`.
- *(Ngoài ra còn `conftest.py` cho pytest fixture và `tests/manual/test_multitier_roadmap.py` để benchmark thủ công.)*

---

## 6. Hạn chế hiện tại & Hướng phát triển

### Hạn chế kỹ thuật hiện tại
1. **Phụ thuộc môi trường Linux/Docker cho Sandbox & GDB:** Judge `bubblewrap` và GDB Visualizer (`offbyone-cpp-tracer`) yêu cầu Linux/Docker (trên Windows local phải chuyển `API_JUDGE_BACKEND=process`); Visualizer hiện chưa có ô nhập Custom `stdin`.
2. **Phạm vi ngôn ngữ lập trình:** Luồng chấm bài & Visualizer tối ưu cho **C++17** (Python/C mới dừng ở mức hỗ trợ cơ bản).

### Hướng phát triển
- Bổ sung Custom `stdin` cho GDB Visualizer, hỗ trợ Special Judge/checker cho bài đa đáp án, và mở rộng thêm ngôn ngữ (Python, Java) trên Judge Sandbox.
