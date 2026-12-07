# Database Schema & Migrations — OffByOne (`AI_CS_Tutor`)

> Tài liệu hợp nhất duy nhất về lược đồ cơ sở dữ liệu Supabase PostgreSQL (`pgvector`), quy trình khởi tạo/migration và bảo mật RBAC/RLS.  
> **Nguồn DDL chuẩn:** [api/services/database/schema.sql](../api/services/database/schema.sql) và thư mục [supabase/migrations/](../supabase/migrations/).

---

## 1. Quan hệ tổng thể (8 bảng trên `public.*`)

```text
users 1──1 user_progress
users 1──* code_submissions
users 1──* course_groups
course_groups 1──* knowledge_documents
course_groups 1──* roadmap_nodes
knowledge_documents 1──* roadmap_nodes
knowledge_documents 1──* document_chunks
roadmap_nodes 1──* tasks
tasks 1──* code_submissions
```

*Chú thích:* **Core** = 6 bảng cốt lõi ban đầu; **Extension** = 2 bảng và các cột mở rộng phục vụ Multi-Group RAG & Grounding.

---

## 2. Chi tiết 8 bảng dữ liệu

### 2.1. `public.users` *(Core)*
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `gen_random_uuid()` |
| `email` | `varchar` / `text` | Unique (index `users_email_lower_uq` trên `lower(email)`) |
| `full_name` | `varchar` / `text` | Tên hiển thị |
| `password_hash` | `varchar` / `text` | **Cột nhạy cảm** — nullable cho guest; chỉ đọc lúc đăng nhập, luôn bị loại khỏi mọi API response |
| `role` | `varchar` | `student` \| `tutor` \| `admin` (mặc định `student`) |
| `account_type` | `varchar` | `registered` \| `guest` (mặc định `registered`) |
| `policy_accepted_at` | `timestamptz` | *(Migration `002`)* Thời điểm đồng ý điều khoản |
| `policy_version` | `text` | *(Migration `002`)* Phiên bản điều khoản đã đồng ý |
| `created_at`, `updated_at` | `timestamptz` | Trigger `public.set_updated_at()` |

### 2.2. `public.course_groups` *(Extension — Multi-Group)*
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** (1 Group = 1 Course = 1 Roadmap, tối đa 5 Group / user) |
| `user_id` | `uuid` | **FK** → `users.id` (`ON DELETE SET NULL`) |
| `name` | `varchar` | Tên môn học / Course Group |
| `description` | `text` | Mô tả ngắn |
| `source_syllabus_hash` | `varchar(64)` | SHA-256 của syllabus gốc (index `course_groups_syllabus_hash_idx`) |
| `is_reusable` | `boolean` | Mặc định `true` (hỗ trợ Semantic Copy-on-Write) |
| `created_at`, `updated_at` | `timestamptz` | Trigger `public.set_updated_at()` |

### 2.3. `public.knowledge_documents` *(Core + Extension)*
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** |
| `name` | `varchar` | Tên file PDF hiển thị |
| `file_url` | `text` | Đường dẫn lưu trữ / index nội bộ |
| `file_size` | `varchar` | Dung lượng hiển thị (VD: `2.4 MB`) |
| `status` | `varchar` | `indexed` \| `processing` \| `error` |
| `chunks_count` | `integer` | Số lượng chunk RAG (mặc định `0`) |
| `role` | `text` | `syllabus` \| `lecture` (mặc định `lecture`) |
| `file_hash` / `content_hash` | `varchar(64)` | SHA-256 phục vụ khử trùng lặp & Delta Embedding |
| `pinned_node_ids` | `jsonb` (`text[]`) | Phạm vi áp dụng của tài liệu (gắn node cụ thể hoặc toàn group) |
| `group_id` / `course_group_id` | `uuid` | **FK** → `course_groups.id` |
| `page_count` | `integer` | Số trang PDF (mặc định `0`) |
| `ocr_used` | `boolean` | Đánh dấu có dùng OCR hay không (mặc định `false`) |
| `indexed_at`, `created_at` | `timestamptz` | Thời điểm lập chỉ mục & tạo |

### 2.4. `public.document_chunks` *(Extension — RAG Vector Store)*
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** |
| `document_id` | `uuid` | **FK** → `knowledge_documents.id` (`ON DELETE CASCADE`) |
| `file_hash` | `varchar(64)` | Hash file nguồn |
| `content_hash` | `varchar(64)` | Hash nội dung chunk (dùng cho Delta Embedding) |
| `chunk_index` | `integer` | Thứ tự chunk (0-based), unique `(document_id, chunk_index)` |
| `page_number` | `integer` | Số trang nguồn (1-based), index `(document_id, page_number)` |
| `content` | `text` | Văn bản chunk đã khử ký tự điều khiển |
| `token_count` | `integer` | Ước lượng số token |
| `embedding` | `vector(1024)` / `jsonb` | Vector `1024` chiều (`pgvector`), phục vụ RPC `match_group_chunks` & `match_reusable_syllabus_group` |
| `created_at` | `timestamptz` | Thời điểm tạo |

### 2.5. `public.roadmap_nodes` *(Core + Extension)*
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `varchar` / `text` | **PK** (slug định danh, VD: `avl-tree`) |
| `short_code` | `varchar` | Mã hiển thị trên node (`01`, `02`, ...) |
| `label` | `varchar` | Tiêu đề node |
| `description` | `text` | Mô tả mục tiêu học tập |
| `target_complexity` | `varchar` | Độ phức tạp Big-O (môn DSA) hoặc cấp độ `Beginner` \| `Intermediate` \| `Advanced` |
| `sequence_order` | `integer` | Thứ tự sắp xếp (mặc định `1`) |
| `prerequisites` | `jsonb` (`text[]`) | Danh sách `roadmap_nodes.id` tiên quyết |
| `socratic_profile` | `jsonb` | Metadata sư phạm (`primarySlideReference`, `keyInvariants`, ...) |
| `document_id` | `uuid` | **FK** → `knowledge_documents.id` (`ON DELETE SET NULL`) |
| `group_id` / `course_group_id` | `uuid` | **FK** → `course_groups.id` |
| `grounding_status` | `varchar` | `grounded` \| `partial` \| `ungrounded` |
| `retrieval_query` | `text` | Từ khóa truy vấn RAG theo slide |
| `outline_embedding` | `jsonb` | Vector nhúng dàn ý node |
| `created_at` | `timestamptz` | Thời điểm tạo |

### 2.6. `public.tasks` *(Core)*
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `varchar` / `text` | **PK** (VD: `<node_id>-task-1`) |
| `node_id` | `varchar` / `text` | **FK** → `roadmap_nodes.id` (`ON DELETE CASCADE`) |
| `task_type` | `varchar` | `theory` \| `quiz` \| `coding` |
| `title`, `description` | `varchar` / `text` | Tiêu đề & mô tả nhiệm vụ |
| `sequence_order` | `integer` | Thứ tự trong node (`1`, `2`, `3`) |
| `content` | `jsonb` | Payload chi tiết (Markdown, `questions`/`isCorrect`, `starterCode`, `testCases`/`isPublic`). Đáp án quiz & hidden test được lọc bỏ ở Backend trước khi trả về client. |
| `created_at` | `timestamptz` | Thời điểm tạo |

### 2.7. `public.user_progress` *(Core)*
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** |
| `user_id` | `uuid` | Unique, **FK** → `users.id` (`ON DELETE CASCADE`), khóa `on_conflict=user_id` |
| `roadmap_flow_state` | `varchar` | `empty` \| `loading` \| `ready` \| `populated` |
| `completed_tasks` | `jsonb` | `{ [taskId]: boolean }` |
| `quiz_answers` | `jsonb` | Trạng thái đáp án quiz theo `taskId` |
| `code_drafts` | `jsonb` | Bản nháp code C++ theo `taskId` |
| `hints_remaining` | `jsonb` | Mặc định `{"default": 3}` (giữ tương thích ngược) |
| `updated_at` | `timestamptz` | Trigger `public.set_updated_at()` |

### 2.8. `public.code_submissions` *(Core)*
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** |
| `user_id` | `uuid` | **FK** → `users.id` (`ON DELETE CASCADE`) |
| `task_id` | `varchar` | **FK** → `tasks.id` (`ON DELETE CASCADE`) |
| `action_type` | `varchar` | `run` \| `submit` |
| `status` | `varchar` | `success` \| `failed` \| `compilation_error` \| `timeout` |
| `code`, `language` | `text`, `varchar` | Mã nguồn và ngôn ngữ (mặc định `C++`) |
| `passed_test_cases`, `total_test_cases` | `integer` | Số test pass / tổng số test |
| `runtime_ms`, `memory_mb` | `integer`, `varchar` | Thời gian chạy (ms) & bộ nhớ sử dụng |
| `stdout`, `error_details` | `text`, `jsonb` | Đầu ra giới hạn kích thước & thông tin lỗi |
| `test_case_results` | `jsonb` | Kết quả từng test case (đã che nội dung hidden test) |
| `submitted_at` | `timestamptz` | Thời điểm nộp bài; index `(user_id, task_id, submitted_at DESC)` |

---

## 3. Khởi tạo & Quy trình Migration

### 3.1. Cài đặt mới (Database trống)
Chạy file DDL hợp nhất trên database trống (hoặc dán vào Supabase SQL Editor), sau đó chạy migration bổ sung cột policy:

```bash
psql "$DATABASE_URL" -f api/services/database/schema.sql
psql "$DATABASE_URL" -f supabase/migrations/002_add_user_policy_columns.sql
```

> **Cảnh báo:** Không chạy `api/services/database/schema.sql` trực tiếp lên database đã có dữ liệu vì file dùng lệnh `CREATE TABLE` thuần.

### 3.2. Nâng cấp từ bản triển khai 6 bảng cũ
Sao lưu dữ liệu trước, sau đó chạy script nâng cấp bổ sung (idempotent — dùng `IF NOT EXISTS`):

```bash
psql "$DATABASE_URL" -f api/services/database/archive/0002_course_groups_document_chunks.sql
psql "$DATABASE_URL" -f supabase/migrations/002_add_user_policy_columns.sql
```

Backend chịu lỗi tốt khi migration mở rộng chưa chạy: các thao tác ghi cột mở rộng và `document_chunks` tự fallback về payload lõi và lưu local JSON index tại `API_OCR_STORAGE_DIR/<sha256>.json`.

### 3.3. Danh sách file SQL trong repo
| File | Vai trò |
| :--- | :--- |
| [api/services/database/schema.sql](../api/services/database/schema.sql) | DDL hợp nhất đầy đủ 8 bảng cho database mới |
| [supabase/migrations/001_initial_schema.sql](../supabase/migrations/001_initial_schema.sql) | Schema 6 bảng lõi + chính sách RLS & revoke `password_hash` |
| [supabase/migrations/002_add_user_policy_columns.sql](../supabase/migrations/002_add_user_policy_columns.sql) | Thêm `policy_accepted_at`, `policy_version` cho `public.users` |
| `api/services/database/archive/original_schema.sql` | Lịch sử schema 6 bảng gốc (chỉ tham khảo) |
| `api/services/database/archive/0002_course_groups_document_chunks.sql` | Script nâng cấp cộng thêm cho deployment 6 bảng cũ |

### 3.4. Ghi chú Rollback (chỉ dùng khi chắc chắn không cần giữ dữ liệu mở rộng)
```sql
DROP TABLE IF EXISTS public.document_chunks;
ALTER TABLE public.knowledge_documents
  DROP COLUMN IF EXISTS content_hash,
  DROP COLUMN IF EXISTS page_count,
  DROP COLUMN IF EXISTS ocr_used,
  DROP COLUMN IF EXISTS course_group_id;
ALTER TABLE public.roadmap_nodes
  DROP COLUMN IF EXISTS course_group_id,
  DROP COLUMN IF EXISTS grounding_status,
  DROP COLUMN IF EXISTS retrieval_query,
  DROP COLUMN IF EXISTS outline_embedding;
DROP TABLE IF EXISTS public.course_groups;
```

---

## 4. Bảo mật Mật khẩu, RBAC & RLS

- **Băm mật khẩu (`api/modules/authenticate/security.py`):** Ưu tiên `bcrypt` (cost 12), fallback `PBKDF2-HMAC-SHA256` (600.000 vòng) kèm dummy hash check chống timing attack. Script di trú hash cũ: `api/scripts/migrate_demo_hashes.py` (`--dry-run` để kiểm tra trước).
- **Che cột nhạy cảm:** `password_hash` bị loại khỏi mọi response công khai và Admin (`PublicUserDTO`).
- **RLS trên Supabase:** Khi triển khai production với `SUPABASE_SERVICE_ROLE_KEY` trong `api/.env`, đảm bảo khóa quyền trực tiếp từ `anon`/`authenticated` trên `public.users`:
  ```sql
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE public.users FROM anon, authenticated;
  ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
  ```
