# OffByOne (AI CS Tutor) — Technical Report Notes

> Tài liệu ghi chú kỹ thuật tổng hợp trực tiếp từ codebase hiện tại (`api/`, `web/`, `supabase/`), phục vụ viết báo cáo đồ án.

---

## 1. Tech Stack & Phiên bản

### Frontend (`web/package.json`)
- **Framework & Runtime:** Next.js `16.4.6` (App Router), React `19.3.0`, TypeScript `^5`, Tailwind CSS `^4`.
- **State & Data Fetching:** `@tanstack/react-query` `^5.105.0`, `@supabase/supabase-js` `^2.119.0`, `@supabase/ssr` `^0.12.7`.
- **Roadmap Graph & Layout:** `@xyflow/react` `^12.12.0` (React Flow), `@dagrejs/dagre` `^3.1.3`.
- **IDE & Math Rendering:** `monaco-editor` `^0.58.0` (`@monaco-editor/react` `^4.7.0`), `katex` `^0.19.1`, `remark-math` `^6.0.0`, `rehype-katex` `^7.0.1`.
- **UI Primitives & Theme:** `@base-ui/react` `^1.9.0`, `shadcn` `^4.22.0`, `lucide-react` `^1.58.0`, `next-themes` `^0.4.6`.

### Backend (`api/pyproject.toml` & `api/requirements.txt`)
- **Framework & Server:** Python `>=3.12`, FastAPI `>=0.115`, Uvicorn `>=0.30`, Pydantic / `pydantic-settings` `>=2.4`.
- **Database & Auth:** `supabase` `>=2.10` (PostgreSQL + `pgvector`), `httpx` `>=0.27` (HTTP/1.1 + retry), `PyJWT` `>=2.9`, `bcrypt` `>=4.1`.
- **PDF & OCR Ingestion:** `PyMuPDF` (`fitz`, native text extraction), `pypdf` `>=5.0`, `pypdfium2` `>=4.30`, `pytesseract` `>=0.3.13`, `Pillow` `>=10.0`.
- **AI / LLM & Sandbox:** OpenAI-compatible HTTP client (NVIDIA NIM / University 27B API / Local Ollama), Google Gemini fallback, Docker + GDB (`offbyone-cpp-tracer`), Linux `bubblewrap` (`bwrap`) / `process` sandbox.
- **Testing & Lint:** `pytest` `>=8.0`, `ruff` `>=0.6`.

---

## 2. Kiến trúc & Thống kê hệ thống

### Tổng số API Endpoints (**74 routes** đăng ký trên FastAPI)
| Nhóm Module | File nguồn | Số lượng | Endpoint tiêu biểu |
|---|---|---:|---|
| **Course Groups, RAG & Sync** | `api/modules/lecture/groups.py`, `ocr.py` | 18 | `GET/POST /api/groups`, `POST /api/groups/{id}/documents`, `POST .../roadmap/generate/stream`, `POST .../roadmap/sync`, `POST .../nodes/{id}/generate/stream`, `POST /lecture/documents` |
| **Roadmap, Quiz & Progress** | `api/modules/lecture/roadmap.py` | 20 | `GET /lecture/roadmaps`, `GET /api/roadmap/nodes/{id}`, `GET /api/tasks/{id}`, `POST /api/quiz/evaluate`, `POST /lecture/tasks/{id}/quiz-attempts`, `GET/PUT /api/progress/{user_id}`, `GET/PATCH /lecture/users/{id}/progress` |
| **Authentication** | `api/modules/authenticate/{login,signup,logout}.py` | 13 | `POST /authenticate/sessions`, `POST /authenticate/users`, `GET /authenticate/users/me`, `POST /authenticate/guests`, cùng bộ alias tương thích `/api/auth/{login,register,signup,refresh,me,guest,logout}` |
| **Admin & Knowledge Ops** | `api/modules/admin.py` | 10 | `GET /api/admin/ai-status`, `POST /api/admin/knowledge/upload`, `GET/POST/DELETE /api/admin/tables/{table}`, `GET /api/admin/inspect` |
| **Exercise / Judge** | `api/modules/exercise/evaluate.py`, `modules/judge/evaluate.py` | 5 | `POST /exercise/runs`, `POST /exercise/submissions`, `POST /api/code/run`, `POST /api/code/submit`, `POST /api/evaluate` |
| **Socratic Tutor (Zero)** | `api/modules/tutor.py`, `modules/lecture/tutor.py` | 5 | `POST /api/tutor/chat` (SSE stream), `GET/DELETE /api/tutor/history`, `POST /api/progress/draft`, `POST /lecture/tasks/{id}/guidance` |
| **GDB Visualizer** | `api/modules/visualizer/trace.py` | 1 | `POST /api/visualizer/trace` |
| **Health / Metadata** | `api/modules/api/__main__.py` | 2 | `GET /`, `GET /health` |

### Các bảng chính trong Supabase (`supabase/migrations/` & `api/services/database/schema.sql`)
- **6 bảng lõi (có bật RLS trong `001_initial_schema.sql`):**
  1. `public.users` (bổ sung `policy_accepted_at`, `policy_version` trong `002_add_user_policy_columns.sql`)
  2. `public.knowledge_documents` (metadata tài liệu PDF, `role`: `syllabus`/`lecture`, `pinned_node_ids`, `file_hash`, `status`, `chunks_count`)
  3. `public.roadmap_nodes` (cấu trúc DAG: `group_id`, `short_code`, `prerequisites`, `target_complexity`, `socratic_profile`, `grounding_status`)
  4. `public.tasks` (`node_id`, `task_type`: `theory`/`quiz`/`coding`, `content` JSONB)
  5. `public.user_progress` (`completed_tasks`, `quiz_answers`, `code_drafts`, `hints_remaining`, `roadmap_flow_state`)
  6. `public.code_submissions` (`action_type`, `status`, `code`, `passed_test_cases`, `total_test_cases`, `runtime_ms`, `memory_mb`, `test_case_results`)
- **2 bảng mở rộng cho Multi-Group RAG (`schema.sql` & `ADMIN_TABLE_COLUMNS`):**
  7. `public.course_groups` (`user_id`, `name`, `source_syllabus_hash` — tối đa 5 Course Group / user)
  8. `public.document_chunks` (`file_hash`, `content_hash`, `page_number`, `chunk_index`, `content`, vector embedding `1024d`, RPC `match_group_chunks` & `match_reusable_syllabus_group`)

### Sơ đồ luồng dữ liệu chính
```mermaid
flowchart LR
    U[Student / Next.js Web] -->|Upload PDF| ING[RAG Ingestion: PyMuPDF / OCR + Chunking + 1024d Embed]
    ING --> DB[(Supabase PostgreSQL + pgvector)]
    U -->|Generate / Sync Roadmap| RP[Roadmap Pipeline: Tier 1 DAG -> Tier 2 Lazy Tasks]
    DB -->|Vector Search by group_id & pinned_node_ids| RP
    RP -->|LLM Strong / Fast| LLM[External 27B / NVIDIA NIM / Local Ollama]
    RP -->|Save Nodes & Tasks| DB
    U -->|Theory / Quiz / Coding| WS[Workspace IDE + KaTeX + Monaco]
    WS -->|Run / Submit| J[Judge Sandbox: bwrap / process]
    WS -->|Visualize C++| V[Docker GDB Tracer: offbyone-cpp-tracer]
    WS -->|SSE Chat & Hint| Z[Zero Socratic Tutor + RAG Context]
    DB -->|Chunks & History| Z
    Z --> LLM
```

---

## 3. Chi tiết kỹ thuật các module lõi

### RAG Pipeline (`api/services/rag/ingestion.py`, `roadmap_pipeline.py`, `services/database/chunks.py`)
- **Trích xuất PDF:** Ưu tiên native text qua `PyMuPDF` (`fitz`), chỉ fallback OCR cho trang ảnh/scan.
- **Chunking:** `CHUNK_TARGET_SIZE = 700` ký tự, `CHUNK_OVERLAP = 100` ký tự; khử ký tự điều khiển PostgreSQL (`sanitize_postgres_text`).
- **Embedding & Deduplication:** Vector `1024` chiều (`EMBEDDING_DIMENSIONS = 1024`, `bge-m3` ép CPU `num_gpu: 0` khi chạy Ollama local, hoặc NVIDIA NIM `nemotron-3.5-embed-1b`). Tái sử dụng embedding theo `content_hash` (Delta Embedding) và chia lô upsert tối đa `30` chunk/lần qua HTTP/1.1 (`http2=False`, timeout `30s`, retry 3 lần với backoff `0.5s`/`1.0s`).
- **Cô lập phạm vi (Scope Isolation):** Truy vấn `match_group_chunks` lọc chặt theo `group_id` và `node_id` (ưu tiên tài liệu đã `Pin` vào node hoặc scope `All Nodes`). Ngưỡng grounding `GROUNDING_THRESHOLD = 0.35`, tái sử dụng syllabus `COW_SEMANTIC_THRESHOLD = 0.94`; dưới ngưỡng sẽ đánh dấu `ungrounded` thay vì hallucinate.

### LLM & Prompt Engineering (`api/services/ai/llm_client.py`, `language_policy.py`, `modules/tutor.py`)
- **Định tuyến mô hình:** Hỗ trợ mô hình Fast (`nvidia/nemotron-3.5-lightning-30b-a3b` / Ollama `qwen2.5-coder:7b`) cho Theory/Quiz và Strong (External 27B API) cho Roadmap DAG, Coding & Zero Chat; tự động fallback sang Fast LLM nếu Strong API lỗi.
- **Bộ parse JSON chịu lỗi LaTeX (`parse_llm_json`):** Bóc `<think>...</think>` và code fence, trích xuất object `{...}` cân bằng ngoặc, tự sửa dấu `\` chưa double-escape (`\partial`, `\nabla`, `\frac`, `\beta`, `\times`...), xóa trailing comma, khôi phục `\x0c`/`\x08` thành `\f`/`\b` và log `WARNING` kèm 250 ký tự đầu/cuối nếu lỗi.
- **Chính sách ngôn ngữ (`LANGUAGE_POLICY_CONTENT`, `LANGUAGE_POLICY_CHAT`):**
  - Nội dung bài học tự bám ngôn ngữ chủ đạo của slide (giữ thuật ngữ CS/IT, code, JSON keys và độ khó `Beginner`/`Intermediate`/`Advanced` bằng tiếng Anh).
  - Chat Zero bám ngôn ngữ tin nhắn mới nhất của sinh viên, có guardrail chống trượt từ ngoại lai ngoài thuật ngữ CS/Toán.
- **Cơ chế Socratic (`Zero`):**
  - `Zero-Spoiler` + `Anti-Parroting` + `Anti-Sycophancy` + `Scope Guardrail` 3 cấp (node khác trong roadmap / kiến thức nền CS / off-topic & prompt injection).
  - **Natural Progressive Hinting:** Điều chỉnh độ sâu gợi ý tự nhiên theo lịch sử hội thoại thay vì ép cứng Tier 1–2–3.
  - **Post-Answer Explanation (Quiz):** Khi `quizContext.isCorrect == True` hoặc `quizCompleted == True`, tự động tắt `Zero-Spoiler` để giải thích trực tiếp đáp án đúng và các phương án nhiễu.

### Judge Sandbox & GDB Visualizer (`api/modules/exercise/`, `api/services/visualizer/`)
- **Judge Sandbox (`evaluate.py`, `sandbox.py`):**
  - Backend: `bubblewrap` (`bwrap` cô lập user/PID/network/IPC/UTS/cgroup namespace + read-only filesystem) và `process` (dev/test).
  - Giới hạn mặc định: `API_JUDGE_TIME_LIMIT = 2.0s`, `API_JUDGE_COMPILE_TIME_LIMIT = 10.0s`, `API_JUDGE_MEMORY = 256 MB`, `API_JUDGE_COMPILE_MEMORY = 512 MB`, `API_JUDGE_PIDS = 64`, `API_JUDGE_MAX_OUTPUT = 1024 KB` (1 MB), tối đa `100` test case / `64 KB` source / `1 MB` input.
  - Biên dịch C++ bằng `g++ -O2 -fmax-errors=10` (chưa gắn cờ `-std=c++17`), so sánh output mặc định theo chế độ `tokens`.
  - Che kín hidden test (`isPublic: false` → `input/expected/actual = ""`, `hidden: true`) trong `_test_case_payload` và lọc hidden test ở `_sanitize_coding_content`.
- **GDB Visualizer (`cpp_gdb_runner.py`, `trace.py`):**
  - Chạy container cô lập `offbyone-cpp-tracer` (`--network none --memory=256m --cpus=1 --cap-drop=ALL --security-opt=no-new-privileges`, timeout `12s`), trả trace từng bước (stack frames, biến, heap/con trỏ, stdout, runtime/compile error kèm số dòng).

---

## 4. Danh sách tính năng đã hoàn thiện trên UI (`web/`)

1. **Learning Roadmap (`/roadmap`):**
   - Biểu đồ DAG tương tác (`React Flow` + `Dagre`), thanh lọc độ khó `All | Beginner | Intermediate | Advanced` đồng bộ 100% nhãn tiếng Anh (tương thích ngược dữ liệu cũ trong DB).
   - Sidebar phải gọn chỉ còn **Learning Progress** (Tree Mastery, danh sách node, nút `Resume Workspace`) và **Node Detail Drawer** (Header gọn, source pills, dải Prerequisites, thanh tiến độ gộp vào Tasks, micro-badge `THEORY`/`QUIZ`/`CODING`, sticky CTA `Enter Workspace →`).
   - Nút floating **Sync Updates (N)** duy nhất trên canvas để cập nhật tuần tự các node có chấm tím `Update Available`.
2. **Knowledge Sources Modal (`RagSourcesModal.tsx`):**
   - Modal 2 cột rộng rãi tách khỏi sidebar: cột trái kéo thả PDF, chọn `Lecture`/`Syllabus`, `Choose PDF` / `+ Add Sample`; cột phải quản lý `INDEXED KNOWLEDGE DOCUMENTS` (progress bar theo thời gian thực, đổi role, multi-select `Scope` theo node, retry/xóa), kèm thanh `Sync Roadmap` khi có tài liệu chưa đồng bộ.
3. **Theory Workspace (`01 Theory`):**
   - Render Markdown + KaTeX (`TheoryMarkdownView.tsx`), trích dẫn trang slide có thể bấm mở PDF viewer, đánh dấu hoàn thành để mở khóa Quiz.
4. **Quiz Workspace (`02 Quiz`):**
   - Trắc nghiệm nhiều câu tự đủ ngữ cảnh, render KaTeX + fallback `wrapBareLatex` cho công thức trần, chấm đáp án server-side không lộ đáp án trước khi chọn, hiển thị giải thích & đồng bộ tiến độ.
5. **Coding & GDB Visualizer Workspace (`03 Coding`):**
   - IDE chia cột kéo thả (`Monaco Editor` + `ProblemDescriptionPanel` + `CodeAnalysisPanel`), nút `Run` / `Submit` / `Visualize` (chế độ xem bộ nhớ Stack/Heap theo từng bước với `GridVisualizerCanvas`, `TraceInspectorPanel`, `PlaybackConsolePanel`).
6. **Zero Socratic Tutor (`SocraticTutorPanel.tsx`):**
   - Streaming SSE mượt, render Markdown + KaTeX, 1 nút `Ask Zero for a Hint` duy nhất không giới hạn số lượt (đã gỡ bỏ hoàn toàn UI `Progressive Hint Ladder` Tier 1/2/3 và bộ đếm `(X/3)`), tự động đính kèm `quizContext` và ngữ cảnh code/stderr/trace.

---

## 5. Kết quả kiểm thử hiện tại

- **Frontend TypeScript (`cd web; npx tsc --noEmit`):** **PASS — 0 lỗi**.
- **Backend Unit & API Tests (`cd api; .\.venv\Scripts\python.exe -m pytest -q`):** **162/162 PASS (0 lỗi)** *(bỏ qua `tests/manual` và 3 file cần Linux `bwrap`/`g++` hoặc Docker GDB trên môi trường Windows local)*.

### Các nhóm test trong `api/tests/` (tổng 21 file test tự động)
- **Database & RAG Ingestion (4 file):** `module/database_test.py` (53), `rag_retry_and_sanitize_test.py` (5), `delta_embedding_test.py` (4), `module/document_test.py` (7).
- **Roadmap DAG, Sync & Progressive Push (4 file):** `roadmap_dag_test.py` (11), `roadmap_sync_test.py` (5), `api/roadmap_api_test.py` (9), `progressive_push_test.py` (4).
- **LLM Client & Socratic Tutor (5 file):** `tutor_chat_test.py` (10), `llm_client_test.py` (9), `module/ai_test.py` (9), `api/tutor_api_test.py` (7), `nvidia_nim_test.py` (5).
- **Auth, App & Admin (5 file):** `api/app_api_test.py` (6), `api/auth_api_test.py` (5), `api/document_api_test.py` (5), `admin_test.py` (3), `signup_policy_test.py` (2).
- **Judge Sandbox & GDB Visualizer (3 file — chạy trong container Linux/Docker):** `module/evaluate_test.py` (12), `api/evaluate_api_test.py` (9), `visualizer_test.py` (9).

---

## 6. Hạn chế hiện tại & Hướng phát triển

### Hạn chế kỹ thuật thực tế đã ghi nhận
1. **Nối luồng chấm bài thật:** `web/services/executionService.ts` hiện vẫn gọi `/api/code/run` & `/api/code/submit` (Judge giả lập cũ trong `modules/judge/evaluate.py`), cần chuyển sang nối trực tiếp Judge Sandbox thật (`/exercise/runs`, `/exercise/submissions`) và bổ sung cờ `-std=c++17` trong `modules/exercise/evaluate.py`.
2. **Đồng bộ schema Coding & Context Zero:** `WorkspaceView.tsx` cần map thêm `taskDetail.problemStatement`, `tc.expectedOutput`, sửa `zeroLiveTestResults` đọc đúng `executionResult.testCases`, và bổ sung chế độ Post-AC Review cho Zero ở màn Coding; `_sanitize_coding_content` cần strip thêm `solution_code`/`referenceSolution`.
3. **Phụ thuộc môi trường Linux/Docker:** Judge `bubblewrap` và GDB Visualizer (`offbyone-cpp-tracer`) yêu cầu Linux/Docker (chưa chạy native trên Windows); Visualizer hiện chưa có ô nhập Custom `stdin`.
4. **Phạm vi ngôn ngữ lập trình:** Luồng chấm bài & Visualizer mới tối ưu cho **C++17** (Python mới dừng ở mức hỗ trợ cơ bản).

### Hướng phát triển
- **Tích hợp kho bài AOJ `dsa_bank` đã kiểm định** (có sẵn 100% hidden test thật, 0 bài đa đáp án, sample nhỏ tương thích GDB Visualizer) làm *Core Verified Coding Bank* kết hợp với luồng AI sinh bài theo slide cho các môn ngoài DSA (OOP, HTMT, Mạng, CSDL...).
- Bổ sung Custom Input cho GDB Visualizer, hỗ trợ Special Judge/checker cho bài đa đáp án và mở rộng thêm ngôn ngữ (Python, Java) trên Judge Sandbox.
