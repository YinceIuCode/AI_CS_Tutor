# Database Schema & Security — OffByOne (`AI_CS_Tutor`)
---

## 1. Quan hệ tổng thể (9 bảng trên `public.*`)

```text
users 1──1 user_progress
users 1──* code_submissions
users 1──* course_groups
users 1──* knowledge_documents (nullable user_id)
users 1──* user_achievements (user_id text)
course_groups 1──* knowledge_documents
course_groups 1──* roadmap_nodes
knowledge_documents 1──* roadmap_nodes (nullable document_id)
knowledge_documents (file_hash) ──* document_chunks (file_hash)
roadmap_nodes 1──* tasks
tasks 1──* code_submissions
```

---

## 2. Chi tiết 9 bảng dữ liệu

### 2.1. `public.users`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `gen_random_uuid()` |
| `email` | `varchar` | `NOT NULL UNIQUE` + unique index `users_email_lower_uq` trên `lower(email)` |
| `full_name` | `varchar` | `NOT NULL` |
| `password_hash` | `varchar` | **Cột nhạy cảm** — nullable cho guest; chỉ đọc lúc đăng nhập, luôn bị loại khỏi mọi API response |
| `role` | `varchar` | `student` \| `tutor` \| `admin` (mặc định `student`, index `idx_users_role`) |
| `account_type` | `varchar` | `registered` \| `guest` (mặc định `registered`) |
| `policy_accepted_at` | `timestamptz` | Thời điểm đồng ý điều khoản & chính sách chia sẻ tri thức |
| `policy_version` | `text` | Phiên bản điều khoản đã đồng ý |
| `hint_tokens` | `integer` | `NOT NULL DEFAULT 0`, số token gợi ý OffByOne AI còn lại (tặng `5` token khởi đầu cho tài khoản đăng ký / nâng cấp từ guest) |
| `roadmap_onboarding_completed` | `boolean` | `NOT NULL DEFAULT false`, đánh dấu đã hoàn thành hướng dẫn tương tác trang Roadmap |
| `workspace_onboarding_completed` | `boolean` | `NOT NULL DEFAULT false`, đánh dấu đã hoàn thành hướng dẫn tương tác trang Workspace |
| `created_at`, `updated_at` | `timestamptz` | Trigger `trg_users_set_updated_at` (`public.set_updated_at()`) |

### 2.2. `public.course_groups`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK** (1 Group = 1 Course = 1 Roadmap, tối đa 5 Group / user) |
| `user_id` | `uuid` | `NOT NULL`, **FK** → `users.id` (`ON DELETE CASCADE`) |
| `name` | `varchar` | `NOT NULL`, tên môn học / Course Group |
| `source_syllabus_hash` | `varchar` | Hash syllabus có prefix cache version phục vụ Semantic Copy-on-Write |
| `outline_embedding` | `vector(1024)` | Vector dàn ý phục vụ RPC `match_reusable_syllabus_group` |
| `is_reusable` | `boolean` | Mặc định `true` |
| `created_at`, `updated_at` | `timestamptz` | Trigger `trg_course_groups_set_updated_at` |

### 2.3. `public.knowledge_documents`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `gen_random_uuid()` |
| `name` | `varchar` | `NOT NULL`, tên file PDF hiển thị |
| `file_url` | `text` | Đường dẫn/URL nội bộ (nullable) |
| `file_size` | `varchar` | Dung lượng hiển thị (VD: `2.4 MB`) |
| `status` | `varchar` | `reading` \| `indexing` \| `processing` \| `indexed` \| `cached` \| `error` (mặc định `indexed`) |
| `chunks_count` | `integer` | Số lượng chunk RAG (mặc định `0`) |
| `group_id` | `uuid` | **FK** → `course_groups.id` (`ON DELETE CASCADE`) |
| `user_id` | `uuid` | **FK** → `users.id` (`ON DELETE SET NULL`) |
| `role` | `varchar` | `syllabus` \| `lecture` (mặc định `lecture`) |
| `pinned_node_ids` | `text[]` | Mảng `roadmap_nodes.id` được pin; rỗng (`'{}'`) nghĩa là áp dụng toàn group |
| `file_hash` | `varchar` | SHA-256 nội dung file PDF gốc (index `knowledge_documents_file_hash_idx`) |
| `page_count` | `integer` | Số trang PDF (mặc định `0`) |
| `is_reusable` | `boolean` | Mặc định `true` |
| `indexed_at`, `created_at` | `timestamptz` | Thời điểm lập chỉ mục & tạo |

### 2.4. `public.document_chunks`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `gen_random_uuid()` |
| `file_hash` | `varchar` | `NOT NULL`, SHA-256 file nguồn; cặp `(file_hash, chunk_index)` là `UNIQUE` (khóa `on_conflict` khi upsert) |
| `page_number` | `integer` | `NOT NULL`, số trang nguồn (mặc định `1`) |
| `chunk_index` | `integer` | `NOT NULL`, thứ tự chunk (mặc định `0`) |
| `content` | `text` | `NOT NULL`, văn bản chunk đã khử ký tự điều khiển PostgreSQL |
| `content_length` | `integer` | `NOT NULL`, độ dài ký tự của `content` |
| `embedding` | `vector(1024)` | Vector `1024` chiều (`pgvector`) phục vụ RPC `match_group_chunks` |
| `content_hash` | `text` | Hash nội dung chunk phục vụ Delta Embedding (tái sử dụng vector trùng lặp) |
| `created_at` | `timestamptz` | Thời điểm tạo |

### 2.5. `public.roadmap_nodes`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `varchar` | **PK** (VD: `<8hex_group_id>_<slug>`) |
| `short_code` | `varchar` | `NOT NULL`, mã hiển thị trên node (`01`, `02`, ...) |
| `label` | `varchar` | `NOT NULL`, tiêu đề node |
| `description` | `text` | `NOT NULL`, mô tả mục tiêu học tập |
| `target_complexity` | `varchar` | Độ phức tạp Big-O hoặc cấp độ `Beginner` \| `Intermediate` \| `Advanced` |
| `sequence_order` | `integer` | `NOT NULL`, thứ tự sắp xếp (mặc định `1`) |
| `prerequisites` | `jsonb` | Danh sách `roadmap_nodes.id` tiên quyết (mặc định `'[]'`) |
| `socratic_profile` | `jsonb` | Metadata sư phạm (`tier`, `is_capstone`, `node_type`, `source_file_hashes`, ...) |
| `document_id` | `uuid` | **FK** → `knowledge_documents.id` (`ON DELETE SET NULL`) |
| `group_id` | `uuid` | **FK** → `course_groups.id` (`ON DELETE CASCADE`) |
| `grounding_status` | `varchar` | `grounded` \| `ungrounded` \| `update_available` (mặc định `grounded`) |
| `retrieval_query` | `text` | Từ khóa truy vấn RAG theo slide |
| `created_at` | `timestamptz` | Thời điểm tạo |

### 2.6. `public.tasks`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `varchar` | **PK** (VD: `<node_id>-task-1`) |
| `node_id` | `varchar` | `NOT NULL`, **FK** → `roadmap_nodes.id` (`ON DELETE CASCADE`) |
| `task_type` | `varchar` | `theory` \| `quiz` \| `coding` |
| `title`, `description` | `varchar`, `text` | `NOT NULL`, tiêu đề & mô tả nhiệm vụ |
| `sequence_order` | `integer` | `NOT NULL`, thứ tự trong node (`1`, `2`, `3`) |
| `content` | `jsonb` | Payload chi tiết (Markdown, `questions`/`isCorrect`, `starterCode`, `testCases`/`isPublic`). Đáp án quiz, `solution_code`/`referenceSolution` và hidden test được lọc bỏ ở Backend trước khi trả về client. |
| `created_at` | `timestamptz` | Thời điểm tạo |

### 2.7. `public.user_progress`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `gen_random_uuid()` |
| `user_id` | `uuid` | `NOT NULL UNIQUE`, **FK** → `users.id` (`ON DELETE CASCADE`), khóa `on_conflict=user_id` |
| `roadmap_flow_state` | `varchar` | `NOT NULL`, mặc định `'ready'` (`empty` \| `loading` \| `ready` \| `populated`) |
| `completed_tasks` | `jsonb` | `{ [taskId]: boolean }` |
| `quiz_answers` | `jsonb` | Trạng thái đáp án quiz theo `taskId` |
| `code_drafts` | `jsonb` | Bản nháp code theo `taskId` |
| `hints_remaining` | `jsonb` | Mặc định `{"default": 3}` |
| `tutor_state` | `jsonb` | Lịch sử hội thoại OffByOne AI theo khóa `<node_id>:<task_type>` |
| `updated_at` | `timestamptz` | Trigger `trg_user_progress_set_updated_at` |

### 2.8. `public.code_submissions`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `gen_random_uuid()` |
| `user_id` | `uuid` | `NOT NULL`, **FK** → `users.id` (`ON DELETE CASCADE`) |
| `task_id` | `varchar` | `NOT NULL`, **FK** → `tasks.id` (`ON DELETE CASCADE`) |
| `action_type` | `varchar` | `run` \| `submit` (mặc định `submit`) |
| `status` | `varchar` | `success` \| `failed` \| `compilation_error` \| `timeout` |
| `code`, `language` | `text`, `varchar` | Mã nguồn và ngôn ngữ (mặc định `'C++'`) |
| `passed_test_cases`, `total_test_cases` | `integer` | Số test pass / tổng số test |
| `runtime_ms`, `memory_mb` | `integer`, `varchar` | Thời gian chạy (ms) & bộ nhớ sử dụng |
| `stdout`, `error_details` | `text`, `jsonb` | Đầu ra giới hạn kích thước & thông tin lỗi |
| `test_case_results` | `jsonb` | Kết quả từng test case (che nội dung hidden test) |
| `submitted_at` | `timestamptz` | Index `(user_id, task_id, submitted_at DESC)` |

### 2.9. `public.user_achievements`
| Cột | Kiểu | Ràng buộc / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `gen_random_uuid()` |
| `user_id` | `text` | `NOT NULL` (UUID của user dạng text), index `user_achievements_user_id_idx` |
| `achievement_id` | `text` | `NOT NULL`, mã huy hiệu trong `achievements_catalog.py` |
| `unlocked_at` | `timestamptz` | Mặc định `now()` |
| *Ràng buộc duy nhất* | `UNIQUE` | `user_achievements_user_achievement_uq (user_id, achievement_id)` phục vụ upsert `on_conflict` |

---

## 3. Hàm RPC Vector Search (`pgvector`)

Hai hàm RPC được định nghĩa sẵn trong [`supabase/schema.sql`](../supabase/schema.sql):

1. `public.match_group_chunks(p_group_id uuid, p_query_embedding vector(1024), p_match_threshold double precision DEFAULT 0.35, p_match_count integer DEFAULT 20, p_node_id text DEFAULT NULL)`:
   - Cô lập tuyệt đối theo `group_id` qua bảng `knowledge_documents` (ưu tiên tài liệu có `pinned_node_ids = '{}'` hoặc chứa `p_node_id`).
   - Trả về `(id, file_hash, page_number, chunk_index, content, similarity)` sắp xếp giảm dần theo cosine similarity (`1 - (embedding <=> p_query_embedding)`).
2. `public.match_reusable_syllabus_group(p_outline_embedding vector(1024), p_match_threshold double precision DEFAULT 0.94, p_match_count integer DEFAULT 3)`:
   - Tìm `course_groups` có `is_reusable = true` đạt ngưỡng tương đồng ngữ nghĩa `>= 0.94` để phục vụ Semantic Copy-on-Write.

---

## 4. Khởi tạo Database mới

Mở **Supabase SQL Editor**, dán toàn bộ [`supabase/schema.sql`](../supabase/schema.sql) và chạy một lần duy nhất (hoặc dùng `psql "$DATABASE_URL" -f supabase/schema.sql`).

> **Lưu ý:** Toàn bộ các file DDL/migration lịch sử rời rạc (bao gồm các bản bổ sung `hint_tokens` và cờ onboarding trên `public.users`) đã được gộp vào [`supabase/schema.sql`](../supabase/schema.sql) để làm nguồn cấu trúc duy nhất cho cả 9 bảng.

---

## 5. Bảo mật Mật khẩu, RBAC & RLS

- **Băm mật khẩu (`api/modules/authenticate/security.py`):** Sử dụng `bcrypt` (cost 12) kèm kiểm tra `DUMMY_BCRYPT_HASH` chống timing attack khi email không tồn tại; chỉ còn hỗ trợ đọc-nâng-cấp đối với chuỗi legacy `offbyone_demo_hash::`.
- **Che cột nhạy cảm:** `password_hash` bị loại khỏi mọi response công khai và Admin (`ADMIN_TABLE_COLUMNS` trong `api/services/database/base.py`).
- **RLS trên Supabase:** [`supabase/schema.sql`](../supabase/schema.sql) bật RLS trên cả 9 bảng, thu hồi quyền trực tiếp của `anon` / `authenticated` trên `public.users` và các bảng dữ liệu ghi từ server. Backend FastAPI kết nối bằng `SUPABASE_SERVICE_ROLE_KEY` để vượt qua RLS theo đúng thiết kế gateway.
