# Lược đồ Cơ sở Dữ liệu & Bảo mật Xác thực — OffByOne

> **Ngày cập nhật:** 2026-11-25 | **Nhánh Git:** `feat/full-stack-test`  
> **File SQL migration gốc:** [supabase/migrations/001_initial_schema.sql](../supabase/migrations/001_initial_schema.sql) — định nghĩa đầy đủ 6 bảng, khóa ngoại, index, thu hồi quyền cột `password_hash` và chính sách RLS mẫu (các mục đánh dấu `-- TODO: verify with live Supabase` cần đối chiếu lại với Supabase Dashboard trước khi chạy production).

---

## 1. Tổng quan 6 bảng trên Supabase (`public.*`)

### 1.1. Bảng `users`
Lưu thông tin tài khoản người dùng (học viên, giảng viên, quản trị viên).

| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** (RFC4122 UUID v4) |
| `email` | `text` | Unique, lưu dạng lowercase |
| `full_name` | `text` | Tên hiển thị |
| `password_hash` | `text` | **Cột nhạy cảm** — chỉ đọc trong `get_user_by_email()` khi đăng nhập; bị loại trừ khỏi mọi API public & admin |
| `role` | `text` | `student` \| `tutor` \| `admin` |
| `account_type` | `text` | `registered` \| `guest` |
| `created_at` | `timestamptz` | Thời điểm tạo |
| `updated_at` | `timestamptz` | Thời điểm cập nhật |

### 1.2. Bảng `knowledge_documents`
Lưu danh mục giáo trình / tài liệu syllabus (ví dụ CS101 DSA, CS102 OOP).

| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** |
| `name` | `text` | Tên file tài liệu (VD: `CS101_DSA_Syllabus_HCMUS.pdf`) |
| `file_url` | `text` | Đường dẫn lưu trữ tài liệu |
| `file_size` | `text` | Dung lượng hiển thị (VD: `2.4 MB`) |
| `status` | `text` | Trạng thái lập chỉ mục (`indexed`, `processing`, ...) |
| `chunks_count` | `integer` | Số đoạn chunk RAG |
| `indexed_at` | `timestamptz` | Thời điểm lập chỉ mục |
| `created_at` | `timestamptz` | Thời điểm tạo |

### 1.3. Bảng `roadmap_nodes`
Lưu các nút kỹ năng trong đồ thị lộ trình (DAG).

| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `text` | **PK** (slug định danh, VD: `oop-classes-encapsulation`, `avl-tree`) |
| `short_code` | `text` | Mã ngắn hiển thị trên node (`01`, `02`, ...) |
| `label` | `text` | Tên chủ đề |
| `description` | `text` | Mô tả ngắn |
| `target_complexity` | `text` | Độ phức tạp mục tiêu (VD: `O(log N)`) |
| `sequence_order` | `integer` | Thứ tự sắp xếp trên roadmap |
| `prerequisites` | `jsonb` (`text[]`) | Danh sách `roadmap_nodes.id` tiên quyết |
| `socratic_profile` | `jsonb` (`object`) | Metadata sư phạm (`primarySlideReference`, `keyInvariants`, ...) dùng cho AI Tutor |
| `document_id` | `uuid` | **FK** → `knowledge_documents.id` |
| `created_at` | `timestamptz` | Thời điểm tạo |

### 1.4. Bảng `tasks`
Lưu 3 loại bài học/bài tập (`theory`, `quiz`, `coding`) gắn với từng node.

| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `text` | **PK** (VD: `dsa-foundations-task-1`) |
| `node_id` | `text` | **FK** → `roadmap_nodes.id` |
| `task_type` | `text` | `theory` \| `quiz` \| `coding` |
| `title` | `text` | Tiêu đề nhiệm vụ |
| `description` | `text` | Mô tả ngắn |
| `sequence_order` | `integer` | Thứ tự trong node (1, 2, 3) |
| `content` | `jsonb` (`object`) | Nội dung chi tiết (markdown, `options`/`questions` kèm `isCorrect`, `starterCode`, `testCases` kèm `isPublic`). **Lưu ý:** Không có cột `document_id` trên bảng này. |
| `created_at` | `timestamptz` | Thời điểm tạo |

### 1.5. Bảng `user_progress`
Lưu tiến độ học tập, đáp án quiz, bản nháp code và số lượt gợi ý của từng học viên.

| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** |
| `user_id` | `uuid` | **FK** (Unique) → `users.id` (dùng làm khóa `on_conflict=user_id` khi upsert) |
| `roadmap_flow_state` | `text` | Trạng thái luồng roadmap (`empty` \| `ready`) |
| `completed_tasks` | `jsonb` (`object`) | Map `{ [taskId]: boolean }` |
| `quiz_answers` | `jsonb` (`object`) | Map trạng thái câu trả lời quiz theo `taskId` |
| `code_drafts` | `jsonb` (`object`) | Map bản nháp C++ theo `taskId` |
| `hints_remaining` | `jsonb` (`object`) | Map `{ "default": 3, "<nodeId>": <int> }` (chuẩn hóa kiểu object trên toàn Backend & Frontend) |
| `updated_at` | `timestamptz` | Thời điểm đồng bộ gần nhất |

### 1.6. Bảng `code_submissions`
Lưu lịch sử nộp bài C++ từ Workspace.

| Cột | Kiểu dữ liệu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** |
| `user_id` | `uuid` | **FK** → `users.id` |
| `task_id` | `text` | **FK** → `tasks.id` |
| `action_type` | `text` | `submit` \| `run` |
| `status` | `text` | `success` \| `failed` \| `compilation_error` |
| `code` | `text` | Mã nguồn C++ người dùng nộp |
| `language` | `text` | Ngôn ngữ (`C++`) |
| `passed_test_cases` | `integer` | Số test case vượt qua |
| `total_test_cases` | `integer` | Tổng số test case |
| `runtime_ms` | `integer` | Thời gian chạy (ms) |
| `memory_mb` | `text` | Bộ nhớ sử dụng (VD: `4.2 MB`) |
| `stdout` | `text` | Log đầu ra |
| `error_details` | `text` (nullable) | Thông tin lỗi biên dịch/runtime (nếu có) |
| `test_case_results` | `jsonb` (`array`) | Danh sách chi tiết kết quả từng test case |
| `submitted_at` | `timestamptz` | Thời điểm nộp bài |

---

## 2. Cơ chế xác thực & Băm mật khẩu hiện tại

* **Thuật toán băm (`api/modules/authenticate/security.py`):**
  * **Ưu tiên:** `bcrypt` (cost factor `12`, salt ngẫu nhiên).
  * **Fallback (khi môi trường thiếu gói `bcrypt`):** `hashlib.pbkdf2_hmac("sha256", ..., 600_000)` với salt CSPRNG 128-bit (`secrets.token_bytes(16)`), định dạng `pbkdf2_sha256$600000$<salt_hex>$<hash_hex>`.
  * **Xác thực:** So sánh hằng thời gian bằng `hmac.compare_digest` (PBKDF2) / `bcrypt.checkpw` (Bcrypt) kèm dummy hash check chống timing attack khi email không tồn tại.
  * **Gỡ bỏ plaintext legacy:** Nhánh `offbyone_demo_hash::`, `h_<sha256>`, so khớp plaintext trực tiếp và hash PBKDF2 yếu (< 100.000 vòng) đã bị **loại bỏ hoàn toàn** khỏi runtime.
* **Di trú dữ liệu cũ:** Sử dụng script chạy một lần `api/scripts/migrate_demo_hashes.py` (`--dry-run` để xem trước) để băm lại toàn bộ bản ghi `offbyone_demo_hash::` và đồng bộ 3 tài khoản demo trên Supabase.
* **Tài khoản Demo (dùng cho 3 nút quick-fill trên UI):**
  * `student@offbyone.demo` — Role: `student`
  * `tutor@offbyone.demo` — Role: `tutor`
  * `admin@offbyone.demo` — Role: `admin`
  * *(Mật khẩu demo không ghi trong tài liệu này; xem cấu hình thử nghiệm tại `web/mocks/mockUsers.js` và `api/scripts/migrate_demo_hashes.py`.)*
* **Token & Rate Limiting:**
  * Dual JWT HS256: `access_token` (15 phút) + `refresh_token` (7 ngày), lưu qua `HttpOnly` cookie (`SameSite=Lax`) và hỗ trợ `Authorization: Bearer`.
  * Chống brute-force trong bộ nhớ (`LoginRateLimiter` theo `IP + email`): khóa 30 giây sau ≥ 3 lần sai, khóa 300 giây sau ≥ 5 lần sai.

---

## 3. Hiện trạng phân quyền RBAC & RLS

* **Tầng Next.js Server (`web/middleware.ts`):** Bảo vệ toàn bộ route `/admin/:path*`. Request chưa đăng nhập bị chuyển hướng `HTTP 307` về `/?auth=login`; user có role không phải `admin`/`tutor` bị chuyển hướng `307` về `/roadmap`.
* **Tầng FastAPI (`api/modules/authenticate/dependencies.py`):**
  * `/api/admin/*` yêu cầu `require_role("admin", "tutor")` (riêng ghi/xóa trên bảng `users` chỉ cho phép `admin`).
  * `/api/progress/{user_id}` yêu cầu `get_current_user` và kiểm tra quyền sở hữu (`current_user["id"] == user_id` hoặc `admin`/`tutor`).
  * Mọi response user đi qua `PublicUserDTO` (tuyệt đối không trả `password_hash`).
* **Tầng Supabase (RLS & Column Privileges):**
  * Backend đã hỗ trợ đọc `SUPABASE_SERVICE_ROLE_KEY` trong `api/modules/common/config.py`.
  * **Khuyến nghị triển khai ngay trên Supabase SQL Editor** (sau khi điền `SUPABASE_SERVICE_ROLE_KEY` vào `api/.env`):
    * `REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE public.users FROM anon, authenticated;`
    * Bật `ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;` để chỉ Backend (`service_role`) được phép đọc cột `password_hash` và thực thi thao tác quản trị.
