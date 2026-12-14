# Reference: HTTP & SSE API Contract (`backend/`)

> **Diátaxis Quadrant:** `Reference` *(Information-oriented · Đặc tả giao thức & danh mục toàn bộ endpoints)*  
> **Base URL (Local):** `http://127.0.0.1:8000` · **Swagger UI:** `/docs` · **OpenAPI JSON:** `/openapi.json`  
> **Phạm vi:** Đặc tả chính xác **93 operations trên 84 paths** đăng ký tại [`backend/modules/api/__main__.py`](../../backend/modules/api/__main__.py).

---

## 1. Quy ước Giao vận & Phong bì JSON (Envelope)

- **Định dạng trao đổi:**
  - Mặc định: `application/json`.
  - Tải lên tài liệu PDF: `multipart/form-data` (trường `file`).
  - Luồng sự kiện thời gian thực (`/stream`, `/api/tutor/chat`): `text/event-stream` (Server-Sent Events — SSE).
- **Phong bì thành công (`modules/common/response.py`):**
  ```json
  {
    "success": true,
    "message": "OK",
    "...": "các trường dữ liệu nghiệp vụ được gộp ở cấp gốc"
  }
  ```
- **Phong bì lỗi:**
  ```json
  {
    "success": false,
    "message": "Mô tả lỗi",
    "details": {}
  }
  ```
- **Truyền thông tin xác thực:**
  - Header `Authorization: Bearer <accessToken>`, hoặc
  - Cookie `HttpOnly` (`accessToken` / `access_token`; refresh token qua `refreshToken` / `refresh_token` hoặc trường body `refreshToken`).
- **Truy vết yêu cầu:** `RequestContextMiddleware` đọc hoặc tự sinh header `X-Request-Id` và gắn lại vào mọi phản hồi HTTP.
- **Mã trạng thái HTTP:**

| Mã | Ý nghĩa kỹ thuật |
| :---: | :--- |
| `200` | Thành công (`OK`) |
| `201` | Khởi tạo tài nguyên thành công (`Created`) |
| `400` | Tham số hoặc trạng thái nghiệp vụ không hợp lệ (`Bad Request`) |
| `401` | Thiếu hoặc hết hạn/sai chữ ký JWT (`Unauthorized`) |
| `403` | Không đủ quyền RBAC hoặc tài khoản chưa xác thực OTP (`Forbidden`) |
| `404` | Không tìm thấy tài nguyên (`Not Found`) |
| `413` | Vượt quá giới hạn kích thước tệp/mã nguồn (`Payload Too Large`) |
| `422` | Lỗi kiểm tra schema Pydantic, bị từ chối bởi Academic Gatekeeper, hoặc thiếu OCR |
| `429` | Vượt ngưỡng giới hạn tần suất đăng nhập/gửi lại OTP (`Too Many Requests`) |
| `500` | Lỗi nội bộ không mong đợi (`Internal Server Error`) |
| `503` | Chưa cấu hình CSDL hoặc thiếu backend cô lập `bubblewrap` (`Service Unavailable`) |

---

## 2. Health & Service Metadata (`backend/modules/api/__main__.py`)

| Method | Path | Auth | Phản hồi chính |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Public | `{ status: "online", service, version: "2.0.0", docs_url: "/docs" }` |
| `GET` | `/health` | Public | `{ status: "healthy", databaseConfigured, judgeConfigured }` |

---

## 3. Authentication, Email OTP & Onboarding (`backend/modules/authenticate/`)

Các tuyến chuẩn đặt dưới `/authenticate/*`; toàn bộ alias tương thích `/api/auth/*` hoạt động song song.

| Method | Path chuẩn | Alias `/api/auth/*` | Auth | Payload / Hành vi |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/authenticate/sessions` | `POST /api/auth/login` | Public (Rate-limited) | `{ email, password }` → cấp JWT + set `HttpOnly` cookies |
| `PATCH` | `/authenticate/sessions/current` | `POST /api/auth/refresh` | Refresh cookie/body | `{ refreshToken? }` → làm mới `accessToken` + cookie |
| `DELETE` | `/authenticate/sessions/current` | `POST /api/auth/logout` | Public | Xóa toàn bộ auth cookies |
| `GET` | `/authenticate/users/me` | `GET /api/auth/me` | `get_current_user` | Trả `{ user: PublicUserDTO }` (gồm `hint_tokens` và 2 cờ onboarding; ẩn `password_hash`) |
| `PATCH` | `/authenticate/users/me/onboarding` | `PATCH /api/auth/me/onboarding` | `get_current_user` | `{ roadmap_onboarding_completed?, workspace_onboarding_completed? }` → lưu cờ hoàn thành tour vào `public.users` |
| `POST` | `/authenticate/users` | `POST /api/auth/register`, `POST /api/auth/signup` | Public | `201` Tạo tài khoản (`STARTER_HINT_TOKENS = 5`); gửi OTP 6 số qua Gmail API khi `ENABLE_EMAIL_OTP=true` |
| `POST` | `/authenticate/verify-otp` | `POST /api/auth/verify-otp` | Public | `{ email, otp }` → kích hoạt tài khoản, cấp phiên đăng nhập và xếp hàng gửi Welcome Email ngầm |
| `POST` | `/authenticate/resend-otp` | `POST /api/auth/resend-otp` | Public (Cooldown 60s) | `{ email }` → phát hành lại mã OTP 6 chữ số |
| `POST` | `/authenticate/forgot-password` | `POST /api/auth/forgot-password` | Public | `{ email }` → gửi mã OTP đặt lại mật khẩu (hết hạn sau 10 phút) |
| `POST` | `/authenticate/reset-password` | `POST /api/auth/reset-password` | Public | `{ email, otp, newPassword }` → xác minh OTP và cập nhật `password_hash` mới |
| `POST` | `/authenticate/guests` | `POST /api/auth/guest` | Public | Trả `403` khi `ALLOW_GUEST_LOGIN=false` (mặc định); tạo phiên khách khi bật |

---

## 4. Course Groups, RAG Documents & Roadmap Pipeline (`backend/modules/lecture/groups.py`)

| Method | Path | Auth | Payload / Hành vi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/groups` | `get_current_user` | Danh sách Course Groups của user hiện tại |
| `POST` | `/api/groups` | `get_current_user` | `201` `{ name }` → tạo Course Group mới (tối đa 5 groups/user) |
| `DELETE` | `/api/groups/{group_id}` | `get_current_user` | Xóa Course Group và toàn bộ tài liệu/node trực thuộc |
| `POST` | `/api/groups/{group_id}/documents` | `get_current_user` | `201` Upload PDF (`file`, `role`: `syllabus`\|`lecture`, `pinned_node_ids?`, `replace_document_id?`) qua 3-Layer Gatekeeper → chunk & embed `1024d` |
| `POST` | `/api/groups/{group_id}/documents/{doc_id}/retry` | `get_current_user` | Chạy lại quá trình lập chỉ mục cho tài liệu lỗi |
| `GET` | `/api/groups/{group_id}/documents/{doc_id}/status` | `get_current_user` | Trạng thái và tiến độ chunk/embedding của tài liệu |
| `PATCH` | `/api/groups/{group_id}/documents/{doc_id}` | `get_current_user` | Cập nhật `role` hoặc `pinned_node_ids` |
| `PATCH` | `/api/groups/{group_id}/documents/{doc_id}/pin` | `get_current_user` | Cập nhật mảng `pinned_node_ids` |
| `DELETE` | `/api/groups/{group_id}/documents/{doc_id}` | `get_current_user` | Xóa tài liệu khỏi group |
| `GET` | `/api/groups/{group_id}/roadmap` | `get_current_user` | Lấy đồ thị DAG nodes, `grounding_status`, `updateAvailableNodeIds`, và danh sách tài liệu |
| `GET` | `/api/groups/{group_id}/roadmap/status` | `get_current_user` | Trạng thái sinh node nền (`stage`, `completedNodes`, `totalNodes`, `currentNode`, `isReady`, `isGenerating`) |
| `POST` | `/api/groups/{group_id}/roadmap/generate` | `get_current_user` | Sinh khung DAG Tier 1 + Capstone + ưu tiên hoàn tất `Node 01` (JSON) |
| `POST` | `/api/groups/{group_id}/roadmap/generate/stream` | `get_current_user` | Sinh khung DAG Tier 1 + `Node 01` qua **SSE stream** |
| `POST` | `/api/groups/{group_id}/roadmap/sync` | `get_current_user` | Incremental DAG Merge cho tài liệu PDF mới mà không xóa tiến độ cũ |
| `POST` | `/api/groups/{group_id}/roadmap/reset` | `get_current_user` | Đặt lại toàn bộ roadmap của group |
| `POST` | `/api/groups/{group_id}/roadmap/reground` | `get_current_user` | Đánh giá lại `grounding_status` các node trong group |
| `POST` | `/api/groups/{group_id}/nodes/{node_id}/generate` | `get_current_user` | Sinh nội dung Tier 2 (`theory`, `quiz`, `coding`) cho 1 node (JSON) |
| `POST` | `/api/groups/{group_id}/nodes/{node_id}/generate/stream` | `get_current_user` | Sinh nội dung Tier 2 cho 1 node qua **SSE stream** |

*Tuyến OCR nội bộ cho quản trị:* `POST /lecture/documents` (`require_role("admin", "tutor")`, [`backend/modules/lecture/ocr.py`](../../backend/modules/lecture/ocr.py)).

---

## 5. Nodes, Tasks, Practice Mode & User Progress (`backend/modules/lecture/roadmap.py`)

| Method | Path chuẩn | Alias tương thích | Auth | Hành vi |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/lecture/roadmaps` | `GET /lecture/roadmap`, `GET /api/roadmap` | Public | Lấy roadmap theo `document_id?` hoặc mặc định |
| `GET` | `/lecture/roadmap/nodes/{node_id}` | `GET /api/roadmap/nodes/{node_id}` | Public | Chi tiết node và danh sách task đã lọc bỏ đáp án/test ẩn |
| `GET` | `/lecture/tasks/{task_id}` | `GET /api/tasks/{task_id}` | Public | `TaskDetailDTO` (đã loại bỏ `isCorrect`, `explanation`, `solution_code`, hidden tests) |
| `POST` | `/lecture/tasks/{task_id}/quiz-attempts` | `POST /lecture/quiz/evaluate`, `POST /api/quiz/evaluate` | Public | Chấm bài trắc nghiệm phía server → `{ isCorrect, selectedOption, correctOption, explanation }` |
| `POST` | `/api/nodes/{node_id}/quiz/regenerate` | — | `get_current_user` | **Practice Mode:** sinh bộ Quiz mới (6 câu cho node thường, 15 câu 2-batch cho Capstone), giữ trạng thái hoàn thành node |
| `POST` | `/api/nodes/{node_id}/coding/regenerate` | — | `get_current_user` | **Practice Mode:** sinh bài tập Coding C++17 mới, lưu trữ đề cũ vào `problemHistory` |
| `GET` | `/lecture/users/{user_id}/progress` | `GET /api/users/{user_id}/progress`, `GET /lecture/progress/{user_id}`, `GET /api/progress/{user_id}` | `require_self_or_admin` | Đọc `UserProgressDTO` (`completedTasks`, `quizAnswers`, `codeDrafts`, `hintsRemaining`, `roadmapFlowState`) |
| `PATCH` | `/lecture/users/{user_id}/progress` | `PATCH /api/users/{user_id}/progress`, `PUT /lecture/progress/{user_id}`, `PUT /api/progress/{user_id}` | `require_self_or_admin` | Ghi đồng bộ tiến độ lên Supabase, cộng XP theo độ khó (`175/250/350`), cấp Hint Tokens khi tăng cấp & kiểm tra thành tựu |
| `POST` | `/lecture/roadmap/generate` | `POST /api/roadmap/generate` | Public | *(Legacy)* Sinh skeleton độc lập |
| `POST` | `/lecture/roadmap/modules/{module_id}/generate` | `POST /api/roadmap/modules/{module_id}/generate` | Public | *(Legacy)* Sinh tasks cho module độc lập |

---

## 6. Socratic AI Tutor — `OffByOne AI` (`backend/modules/tutor.py`)

| Method | Path | Auth | Hành vi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/tutor/chat` | `get_current_user` | **SSE stream.** Payload `{ node_id, task_type, mode, message, history[], user_code?, stderr?, test_results?, codingContext?, quizContext?, theory_context? }`. Tự động trừ 3 Free Hints/task rồi trừ ví `hint_tokens` ở tab `quiz`/`coding`; lọc bỏ đáp án khi chưa làm đúng. |
| `GET` | `/api/tutor/history` | `get_current_user` | Lấy lịch sử chat theo `node_id` (và `task_type?`) |
| `DELETE` | `/api/tutor/history` | `get_current_user` | Xóa lịch sử chat theo `node_id` (và `task_type?`) |
| `POST` | `/api/progress/draft` | Public | *(Legacy no-op)* Giữ tương thích ngược cho lưu nháp |
| `POST` | `/lecture/tasks/{task_id}/guidance` | Public | *(Legacy)* Tuyến gợi ý JSON cũ trong `backend/modules/lecture/tutor.py` |

---

## 7. Code Judge, GDB Visualizer & Gamification (`backend/modules/exercise/`, `visualizer/`, `gamification/`)

| Method | Path | Auth | Hành vi |
| :--- | :--- | :--- | :--- |
| `POST` | `/exercise/runs` | Public | `{ taskId, code, language?, problemId? }` → biên dịch & chạy sample/public tests + ước lượng Big-O tĩnh (không ghi DB) |
| `POST` | `/exercise/submissions` | `get_current_user` | `{ taskId, code, language?, problemId? }` → chấm toàn bộ public + hidden tests, lưu `code_submissions` kèm `problemSnapshot`, trả `newly_completed` + thưởng XP/Tokens lần đầu đạt `AC` |
| `GET` | `/exercise/nodes/{node_id}/submissions` | `get_current_user` | Lịch sử nộp bài và danh sách các phiên bản đề tại node (che nội dung hidden tests) |
| `GET` | `/exercise/submissions/{submission_id}` | `get_current_user` | Chi tiết một lần nộp bài kèm snapshot đề bài tại thời điểm nộp |
| `GET` | `/exercise/tasks/{task_id}/problems/{problem_id}` | `get_current_user` | Tải lại một phiên bản đề bài hiện hành hoặc đã lưu trong `problemHistory` |
| `POST` | `/api/visualizer/trace` | Public | `{ code, stdin? }` → chạy container `offbyone-cpp-tracer:latest` (GDB MI + `alloc_hook`), trả danh sách frame Stack/Heap từng dòng |
| `GET` | `/api/achievements` | `get_current_user` | Tổng hợp XP, Level, Rank Tier, `hint_tokens` và trạng thái 12 huy hiệu thành tựu |
| `POST` | `/api/code/run`, `POST /api/evaluate`, `POST /api/code/submit` | Public / Optional JWT | *(Legacy)* Các tuyến chấm mô phỏng cũ tại `backend/modules/judge/evaluate.py` |

---

## 8. Admin RBAC Console (`backend/modules/admin.py`)

Yêu cầu `Depends(require_role("admin", "tutor"))`; riêng thao tác ghi/xóa trên bảng `users` chỉ cho phép `admin`.

| Method | Path | Quyền | Hành vi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/documents` | `admin` \| `tutor` | Liệt kê `knowledge_documents` toàn hệ thống |
| `GET` | `/api/admin/ai-status` | `admin` \| `tutor` | Thông tin kết nối model `strong`, `fast`, và `embedding` đang kích hoạt |
| `POST` | `/api/admin/knowledge/upload` | `admin` \| `tutor` | `201` Upload & index tài liệu hệ thống |
| `GET` | `/api/admin/knowledge/status/{doc_id}` | `admin` \| `tutor` | Kiểm tra trạng thái xử lý tài liệu |
| `DELETE` | `/api/admin/knowledge/{doc_id}` | `admin` \| `tutor` | Xóa tài liệu & vector chunks liên quan |
| `GET` | `/api/admin/tables/{table_name}` | `admin` \| `tutor` | Truy vấn bảng theo allowlist (luôn loại bỏ `password_hash`) |
| `POST` | `/api/admin/tables/{table_name}` | `admin` \| `tutor` (`users`: `admin`) | Thêm/cập nhật bản ghi theo allowlist cột |
| `DELETE` | `/api/admin/tables/{table_name}/{record_id}` | `admin` \| `tutor` (`users`: `admin`) | Xóa bản ghi theo khóa chính |
| `GET` | `/api/admin/inspect` | `admin` \| `tutor` | Báo cáo thống kê số dòng các bảng và kiểm toán orphan/incomplete nodes |
| `DELETE` | `/api/admin/progress/cleanup-admin` | `admin` \| `tutor` | Dọn dẹp bản ghi `user_progress` dư thừa của tài khoản quản trị |
