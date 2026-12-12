# Backend API Contract — OffByOne (`api/`)

> **Base URL (Local):** `http://127.0.0.1:8000` | **Swagger UI:** `/docs` | **OpenAPI:** `/openapi.json`  
> Tài liệu hợp nhất cho toàn bộ quy ước HTTP và **78 operations (70 paths)** đang đăng ký trong [`api/modules/api/__main__.py`](../api/modules/api/__main__.py).

---

## 1. Quy ước HTTP & Envelope

- **Transport:** HTTP/JSON (`Content-Type: application/json`), riêng upload PDF dùng `multipart/form-data` (`file`) và các endpoint `/stream` hoặc `/api/tutor/chat` trả `text/event-stream` (SSE).
- **Success Envelope** (`modules/common/response.py`):
  ```json
  { "success": true, "message": "...", "...": "dict payload merged at top level" }
  ```
- **Error Envelope:**
  ```json
  { "success": false, "message": "...", "details": {} }
  ```
- **Authentication Transport:** Chấp nhận `Authorization: Bearer <accessToken>` hoặc HttpOnly cookie `accessToken` (fallback `access_token`). Refresh token đọc từ cookie `refreshToken` (`refresh_token`) hoặc body `{ "refreshToken": "..." }`.
- **Request Correlation:** `RequestContextMiddleware` đọc/sinh header `X-Request-Id` và trả lại trong response header.
- **Validation & CORS:** Pydantic dùng `extra="ignore"`; lỗi validation trả `422`. `CORSMiddleware` bật `allow_credentials=True` theo `ALLOWED_ORIGINS`.
- **Mã trạng thái chuẩn:** `200` OK, `201` Created, `400` Bad Request, `401` Unauthorized, `403` Forbidden, `404` Not Found, `413` Payload Too Large, `422` Validation / OCR Unavailable, `429` Rate Limited, `500` Internal Error, `503` Database / Sandbox Unavailable.

---

## 2. Health & Metadata (`api/modules/api/__main__.py`)

| Method | Endpoint | Auth | Response chính |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Public | `{ status: "online", service, version, docs_url }` |
| `GET` | `/health` | Public | `{ status: "healthy", databaseConfigured, judgeConfigured }` |

---

## 3. Authentication (`/authenticate/*` & alias `/api/auth/*`)

> Router chuẩn nằm tại `/authenticate/*`; các alias `/api/auth/*` được giữ song song để tương thích với Frontend.

| Method | Endpoint chuẩn | Alias tương thích | Auth | Payload / Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/authenticate/sessions` | `POST /api/auth/login` | Public (Rate-limited) | `{ email, password }` → `{ user, accessToken }` + set HttpOnly cookies |
| `PATCH` | `/authenticate/sessions/current` | `POST /api/auth/refresh` | Refresh cookie / body | `{ refreshToken? }` → `{ accessToken, user }` + cập nhật access cookie |
| `GET` | `/authenticate/users/me` | `GET /api/auth/me` | `get_current_user` | Trả `{ user: PublicUserDTO }` (không bao giờ trả `password_hash`) |
| `POST` | `/authenticate/users` | `POST /api/auth/register`, `POST /api/auth/signup` | Public | `201` `{ fullName, email, password, confirmPassword?, policy_accepted, policy_version? }` + tạo `user_progress` |
| `POST` | `/authenticate/guests` | `POST /api/auth/guest` | Public | Tạo phiên khách (`role: "student"`, `accountType: "guest"`) + set access cookie |
| `DELETE` | `/authenticate/sessions/current` | `POST /api/auth/logout` | Public | Xóa các auth cookies (`accessToken`, `refreshToken`, `access_token`, `refresh_token`) |

*File xử lý:* `api/modules/authenticate/{login,signup,logout}.py`.

---

## 4. Course Groups, RAG Documents & Roadmap Pipeline (`/api/groups/*`)

> Toàn bộ route quản lý Course Group (tối đa 5 group/user), upload/pin/retry PDF RAG và sinh/sync Roadmap (bao gồm node Capstone cuối khóa).

| Method | Endpoint | Auth | Mục đích / Payload chính |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/groups` | `get_current_user` | Liệt kê các Course Group của user hiện tại |
| `POST` | `/api/groups` | `get_current_user` | `201` Tạo Course Group mới (`{ name }`, tối đa 5/user) |
| `DELETE` | `/api/groups/{group_id}` | `get_current_user` | Xóa Course Group và dữ liệu liên quan |
| `POST` | `/api/groups/{group_id}/documents` | `get_current_user` | `201` Upload PDF (`multipart/form-data`: `file`, `role`: `syllabus`\|`lecture`, `pinned_node_ids?`, `replace_document_id?`) → trích xuất, chunk, embed `1024d` |
| `POST` | `/api/groups/{group_id}/documents/{doc_id}/retry` | `get_current_user` | Thử lập chỉ mục lại tài liệu bị lỗi |
| `GET` | `/api/groups/{group_id}/documents/{doc_id}/status` | `get_current_user` | Theo dõi tiến độ indexing theo thời gian thực |
| `PATCH` | `/api/groups/{group_id}/documents/{doc_id}` | `get_current_user` | Cập nhật metadata tài liệu (đổi `role` `syllabus`/`lecture` hoặc `pinned_node_ids`) |
| `PATCH` | `/api/groups/{group_id}/documents/{doc_id}/pin` | `get_current_user` | Cập nhật phạm vi `pinned_node_ids` (gắn vào node cụ thể hoặc toàn group) |
| `DELETE` | `/api/groups/{group_id}/documents/{doc_id}` | `get_current_user` | Xóa tài liệu khỏi group |
| `GET` | `/api/groups/{group_id}/roadmap` | `get_current_user` | Lấy danh sách node DAG, trạng thái grounding, `updateAvailableNodeIds` và tài liệu của group |
| `GET` | `/api/groups/{group_id}/roadmap/status` | `get_current_user` | Polling tiến độ sinh node nền (`stage`, `completedNodes`, `totalNodes`, `currentNode`, `isReady`, `isGenerating`) |
| `POST` | `/api/groups/{group_id}/roadmap/generate` | `get_current_user` | Sinh khung Roadmap Tier 1 + node Capstone (JSON) |
| `POST` | `/api/groups/{group_id}/roadmap/generate/stream` | `get_current_user` | Sinh khung Roadmap Tier 1 kèm tiến độ **SSE stream** |
| `POST` | `/api/groups/{group_id}/roadmap/sync` | `get_current_user` | **Incremental DAG Merge:** đồng bộ PDF mới vào roadmap hiện có mà không mất tiến độ |
| `POST` | `/api/groups/{group_id}/roadmap/reset` | `get_current_user` | Xóa và đặt lại roadmap của group |
| `POST` | `/api/groups/{group_id}/roadmap/reground` | `get_current_user` | Tính lại trạng thái grounding cho các node của group |
| `POST` | `/api/groups/{group_id}/nodes/{node_id}/generate` | `get_current_user` | Sinh chi tiết Tier 2 (`theory`, `quiz`, `coding`) cho 1 node (JSON) |
| `POST` | `/api/groups/{group_id}/nodes/{node_id}/generate/stream` | `get_current_user` | Sinh chi tiết Tier 2 cho 1 node kèm tiến độ **SSE stream** |

*File xử lý:* `api/modules/lecture/groups.py`.  
*Route upload OCR riêng cho admin/tutor:* `POST /lecture/documents` (`require_role("admin", "tutor")`, `api/modules/lecture/ocr.py`).

---

## 5. Roadmap, Tasks, Practice Mode, Quiz & Progress (`/lecture/*` & `/api/*`)

| Method | Endpoint chuẩn | Alias tương thích | Auth | Mục đích |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/lecture/roadmaps` | `GET /lecture/roadmap`, `GET /api/roadmap` | Public | Lấy roadmap theo `document_id?` hoặc mặc định |
| `GET` | `/lecture/roadmap/nodes/{node_id}` | `GET /api/roadmap/nodes/{node_id}` | Public | Lấy chi tiết node + danh sách task đã sanitize |
| `GET` | `/lecture/tasks/{task_id}` | `GET /api/tasks/{task_id}` | Public | Lấy `TaskDetailDTO` (ẩn `isCorrect`/`explanation` quiz, hidden tests & `solution_code` coding) |
| `POST` | `/lecture/tasks/{task_id}/quiz-attempts` | `POST /lecture/quiz/evaluate`, `POST /api/quiz/evaluate` | Public | Chấm đáp án trắc nghiệm server-side → `{ isCorrect, selectedOption, correctOption, explanation }` |
| `POST` | `/api/nodes/{node_id}/quiz/regenerate` | — | `get_current_user` | **Practice Mode:** sinh bộ câu hỏi quiz mới (tránh trùng câu cũ), giữ trạng thái hoàn thành node |
| `POST` | `/api/nodes/{node_id}/coding/regenerate` | — | `get_current_user` | **Practice Mode:** sinh bài tập coding C++17 mới (tránh trùng đề cũ), giữ trạng thái hoàn thành node |
| `GET` | `/lecture/users/{user_id}/progress` | `GET /lecture/progress/{user_id}`, `GET /api/progress/{user_id}` | `require_self_or_admin` | Lấy `UserProgressDTO` (`completedTasks`, `quizAnswers`, `codeDrafts`, `hintsRemaining`, `roadmapFlowState`) |
| `PATCH` | `/lecture/users/{user_id}/progress` | `PUT /lecture/progress/{user_id}`, `PUT /api/progress/{user_id}` | `require_self_or_admin` | Đồng bộ tiến độ học tập lên Supabase + đánh giá thưởng Gamification (`xpEarned`, `newlyUnlocked`, `capstoneJustUnlocked`, `courseCompleted`) |
| `POST` | `/lecture/roadmap/generate` | `POST /api/roadmap/generate` | Public | *(Legacy)* Sinh skeleton roadmap độc lập |
| `POST` | `/lecture/roadmap/modules/{module_id}/generate` | `POST /api/roadmap/modules/{module_id}/generate` | Public | *(Legacy)* Sinh tasks cho 1 module độc lập |

*File xử lý:* `api/modules/lecture/roadmap.py`.

---

## 6. Socratic AI Tutor (`OffByOne AI`)

| Method | Endpoint | Auth | Payload / Response | File xử lý |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/tutor/chat` | `get_current_user` | **SSE stream.** Payload: `{ node_id, task_type ("theory"\|"quiz"\|"coding"), mode ("hint"\|"chat"), message, history[], user_code?, stderr?, test_results?, codingContext?, quizContext?, theory_context? }`. Tự động chặn spoiler & anti-guessing cho Quiz khi chưa làm đúng. | `api/modules/tutor.py` |
| `GET` | `/api/tutor/history` | `get_current_user` | Query `node_id` (+ `task_type` tùy chọn): lấy lịch sử hội thoại OffByOne AI của user tại node | `api/modules/tutor.py` |
| `DELETE` | `/api/tutor/history` | `get_current_user` | Query `node_id` (+ `task_type` tùy chọn): xóa lịch sử hội thoại OffByOne AI tại node | `api/modules/tutor.py` |
| `POST` | `/api/progress/draft` | Public | *(Legacy no-op)* `{ taskId, code, language? }` → `{ taskId, saved: true }` (lưu draft thật qua progress sync) | `api/modules/tutor.py` |
| `POST` | `/lecture/tasks/{task_id}/guidance` | Public | *(Legacy)* `{ nodeId?, studentCode, studentMessage, errorLog? }` → Gemini/fallback Socratic JSON | `api/modules/lecture/tutor.py` |

---

## 7. Code Judge, GDB Visualizer & Gamification

| Method | Endpoint | Auth | Mục đích / Payload | File xử lý |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/exercise/runs` | Public | `{ taskId, code, language?, problemId? }` → chạy **sample/public tests** trên Judge Sandbox thật (`bubblewrap`/`process`), không lưu DB | `api/modules/exercise/evaluate.py` |
| `POST` | `/exercise/submissions` | `get_current_user` | `{ taskId, code, language?, problemId? }` → chạy **public + hidden tests** (ẩn nội dung hidden test), ghi `code_submissions` kèm `problemId`/`problemSnapshot`, đánh dấu hoàn thành task khi `AC` | `api/modules/exercise/evaluate.py` |
| `GET` | `/exercise/nodes/{node_id}/submissions` | `get_current_user` | Query `limit?`, `problem_id?` → trả danh sách phiên bản đề bài & lịch sử nộp bài của user tại node (đã che hidden test) | `api/modules/exercise/evaluate.py` |
| `GET` | `/exercise/submissions/{submission_id}` | `get_current_user` | Lấy chi tiết một lần nộp bài của chính user kèm đề bài tương ứng | `api/modules/exercise/evaluate.py` |
| `GET` | `/exercise/tasks/{task_id}/problems/{problem_id}` | `get_current_user` | Lấy đề bài đã sanitize (hiện tại hoặc archived trong `problemHistory`) để làm lại | `api/modules/exercise/evaluate.py` |
| `POST` | `/api/visualizer/trace` | Public | `{ code, stdin? }` → chạy Docker GDB (`offbyone-cpp-tracer`), trả trace bộ nhớ Stack/Heap từng bước | `api/modules/visualizer/trace.py` |
| `GET` | `/api/achievements` | `get_current_user` | Trả tổng hợp XP, Level, Rank Tier, huy hiệu đã mở khóa & danh mục thành tựu | `api/modules/gamification/__init__.py` |
| `POST` | `/api/code/run`, `POST /api/evaluate`, `POST /api/code/submit` | Public / Optional JWT | *(Legacy simulated judge routes)* Giữ lại để tương thích ngược; frontend hiện gọi `/exercise/runs` và `/exercise/submissions` | `api/modules/judge/evaluate.py` |

---

## 8. Admin Console (`/api/admin/*` & `/api/documents`)

> Toàn bộ route `/api/admin/*` và `/api/documents` bắt buộc `Depends(require_role("admin", "tutor"))`; riêng thao tác ghi/xóa trên bảng `users` chỉ cho phép `admin`.

| Method | Endpoint | Auth | Mục đích |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/documents` | `admin` \| `tutor` | Danh sách `knowledge_documents` |
| `GET` | `/api/admin/ai-status` | `admin` \| `tutor` | Trạng thái cấu hình LLM (Strong / Fast / Ollama / Embedding) |
| `POST` | `/api/admin/knowledge/upload` | `admin` \| `tutor` | `201` Upload & index tài liệu hệ thống |
| `GET` | `/api/admin/knowledge/status/{doc_id}` | `admin` \| `tutor` | Trạng thái indexing tài liệu |
| `DELETE` | `/api/admin/knowledge/{doc_id}` | `admin` \| `tutor` | Xóa tài liệu & chunk liên quan |
| `GET` | `/api/admin/tables/{table_name}` | `admin` \| `tutor` | Đọc dữ liệu bảng (`users` luôn ẩn `password_hash`) |
| `POST` | `/api/admin/tables/{table_name}` | `admin` \| `tutor` (`users`: `admin`) | Thêm/cập nhật bản ghi theo allowlist cột |
| `DELETE` | `/api/admin/tables/{table_name}/{record_id}` | `admin` \| `tutor` (`users`: `admin`) | Xóa bản ghi theo ID |
| `GET` | `/api/admin/inspect` | `admin` \| `tutor` | Snapshot tổng thể bảng, số lượng và audit orphan/incomplete nodes |
| `DELETE` | `/api/admin/progress/cleanup-admin` | `admin` \| `tutor` | Dọn bản ghi `user_progress` thừa của tài khoản admin |

*File xử lý:* `api/modules/admin.py`.
