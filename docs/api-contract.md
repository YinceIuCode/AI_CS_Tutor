# Hợp đồng API Backend (`api/`) — OffByOne

> **Ngày cập nhật:** 2026-11-25 | **Nhánh Git:** `feat/full-stack-test`  
> **Base URL (Local):** `http://127.0.0.1:8000` (Swagger UI tại `/docs`)  
> **Định dạng phản hồi chuẩn:** `{"success": true, "message": "...", ...}` hoặc `{"success": false, "message": "...", "details": ...}` (`api/modules/common/response.py`).

---

## 1. Hệ thống & Sức khỏe dịch vụ

| Method | Endpoint | Yêu cầu Auth / Role | Payload đầu vào | Response chính | File xử lý |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/` | Public | — | `{ status: "online", service, version, docs_url }` | `api/main.py` |
| `GET` | `/health` | Public | — | `{ status: "healthy" }` | `api/main.py` |

---

## 2. Xác thực & Phiên đăng nhập (`/api/auth/*`)

| Method | Endpoint | Yêu cầu Auth / Role | Payload đầu vào | Response chính | File xử lý |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public (Rate-limited IP+email) | `{ email, password }` | `{ user: PublicUserDTO, accessToken }` + set `HttpOnly` cookies `access_token`, `refresh_token` | `api/modules/authenticate/login.py` |
| `POST` | `/api/auth/register` | Public | `{ fullName, email, password, confirmPassword? }` | `201` `{ user: PublicUserDTO, accessToken }` + khởi tạo `user_progress` + set cookies | `api/modules/authenticate/signup.py` |
| `POST` | `/api/auth/signup` | Public *(alias của `/register`)* | `{ fullName, email, password, confirmPassword? }` | Giống `/api/auth/register` | `api/modules/authenticate/signup.py` |
| `POST` | `/api/auth/refresh` | Cookie `refresh_token` hoặc body | `{ refreshToken? }` | `{ accessToken, user: PublicUserDTO }` + set cookie `access_token` mới | `api/modules/authenticate/login.py` |
| `GET` | `/api/auth/me` | JWT (`get_current_user`) | — | `{ user: { id, email, fullName, role, accountType } }` | `api/modules/authenticate/login.py` |
| `POST` | `/api/auth/guest` | Public | — | `{ user: PublicUserDTO, accessToken }` (role `student`, `accountType: "guest"`) + set cookie `access_token` | `api/modules/authenticate/login.py` |
| `POST` | `/api/auth/logout` | Public | — | `{ success: true, message }` + xóa cookies `access_token`, `refresh_token` | `api/modules/authenticate/logout.py` |

---

## 3. Lộ trình học tập, Bài tập & Tiến độ (`/api/*`)

| Method | Endpoint | Yêu cầu Auth / Role | Payload đầu vào | Response chính | File xử lý |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/roadmap` | Public | Query: `document_id?` | `{ courseTitle, nodes: [...], documentMeta }` | `api/modules/lecture/roadmap.py` |
| `POST` | `/api/roadmap/generate` | Public | `{ topic?, language?, moduleCount?, targetModules? }` | Khung Roadmap Tầng 1 (`courseTitle, language, modules[]` với `isGenerated: false, tasks: null`) | `api/modules/lecture/roadmap.py` |
| `POST` | `/api/roadmap/modules/{module_id}/generate` | Public | `{ courseTitle?, language?, module, forceRegenerate? }` | Chi tiết Tầng 2 (`tasks`: `theory`, `quiz`, `coding`, tự trả cache Supabase nếu đã có, tự validate & retry tối đa 1 lần) | `api/modules/lecture/roadmap.py` |
| `GET` | `/api/tasks/{task_id}` | Public | Path: `task_id` | `TaskDetailDTO` (đã loại bỏ `isCorrect`/`explanation` với quiz và ẩn hidden test case với coding) | `api/modules/lecture/roadmap.py` |
| `POST` | `/api/quiz/evaluate` | Public | `{ taskId, selectedOption }` | `{ isCorrect, selectedOption, correctOption, explanation }` | `api/modules/lecture/roadmap.py` |
| `GET` | `/api/progress/{user_id}` | JWT (`get_current_user` + chính chủ hoặc `admin`/`tutor`) | Path: `user_id` | `UserProgressDTO` (`userId, completedTasks, quizAnswers, codeDrafts, hintsRemaining, roadmapFlowState, updatedAt`) | `api/modules/lecture/roadmap.py` |
| `PUT` | `/api/progress/{user_id}` | JWT (`get_current_user` + chính chủ hoặc `admin`/`tutor`) | `{ completedTasks, quizAnswers, codeDrafts, hintsRemaining, roadmapFlowState? }` | `{ status: "synced" \| "skipped", userId }` | `api/modules/lecture/roadmap.py` |
| `POST` | `/api/progress/draft` | Public *(stub)* | `{ taskId, code, language? }` | `{ taskId, saved: true }` *(chưa ghi trực tiếp DB ở endpoint này)* | `api/modules/tutor.py` |
| `GET` | `/api/documents` | Public | — | `{ documents: [...], source: "supabase" }` | `api/modules/admin.py` |
| `POST` | `/api/documents/upload` | Public *(stub)* | `multipart/form-data` (`file`: `.pdf`) | `{ fileName, fileSize, status: "ready", extractedTopicsCount, courseTitle, message }` | `api/modules/lecture/ocr.py` |

---

## 4. Chấm bài C++ & Trợ lý AI Socratic

| Method | Endpoint | Yêu cầu Auth / Role | Payload đầu vào | Response chính | File xử lý |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/code/run` | Public | `{ taskId, code, language? }` | `{ status, passedCount, totalCount, metrics, testCases (public), stdout, errorType?, errorTitle?, errorMessage? }` *(giả lập)* | `api/modules/judge/evaluate.py` |
| `POST` | `/api/evaluate` | Public *(alias của `/api/code/run`)* | `{ taskId, code, language? }` | Giống `/api/code/run` | `api/modules/judge/evaluate.py` |
| `POST` | `/api/code/submit` | Optional JWT (`get_optional_current_user`) | `{ taskId, code, language? }` | Giống `/api/code/run` (chạy cả hidden tests; ghi vào `code_submissions` nếu là user đã đăng nhập có UUID hợp lệ) | `api/modules/judge/evaluate.py` |
| `POST` | `/api/tutor/chat` | Public | `{ nodeId?, taskId, studentCode?, studentMessage, errorLog? }` | `{ reply, source: "gemini" \| "socratic_engine" }` | `api/modules/tutor.py` |

---

## 5. Quản trị Hệ thống (`/api/admin/*`)

> Mọi endpoint dưới đây đều bắt buộc JWT hợp lệ và kiểm tra quyền qua `Depends(require_role("admin", "tutor"))`.

| Method | Endpoint | Yêu cầu Auth / Role | Payload đầu vào | Response chính | File xử lý |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/tables/{table_name}` | `admin` \| `tutor` | Path: `table_name` (`users`, `knowledge_documents`, `roadmap_nodes`, `tasks`, `user_progress`, `code_submissions`) | `{ data: [...], source: "supabase" }` (`users` không bao giờ chứa `password_hash`) | `api/modules/admin.py` |
| `POST` | `/api/admin/tables/{table_name}` | `admin` \| `tutor` *(riêng `users` chỉ `admin`)* | JSON object bản ghi (được lọc theo allowlist cột và chuẩn hóa UUID) | `{ record, syncedSupabase: true }` | `api/modules/admin.py` |
| `DELETE` | `/api/admin/tables/{table_name}/{record_id}` | `admin` \| `tutor` *(riêng `users` chỉ `admin`)* | Path: `table_name`, `record_id` | `{ deleted: true, id }` | `api/modules/admin.py` |
| `GET` | `/api/admin/inspect` | `admin` \| `tutor` | — | `{ connected, endpoint, error, tables (ẩn password_hash), counts, audit: { orphanNodes, orphanTasks, incompleteNodes }, exportedAt }` | `api/modules/admin.py` |
| `DELETE` | `/api/admin/progress/cleanup-admin` | `admin` \| `tutor` | — | `{ cleaned: true }` (dọn bản ghi `user_progress` thừa của tài khoản admin) | `api/modules/admin.py` |
