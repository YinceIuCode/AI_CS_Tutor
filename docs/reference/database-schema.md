# Reference: Database Schema, pgvector RPCs & RLS (`supabase/`)

> **Diátaxis Quadrant:** `Reference` *(Information-oriented · Đặc tả lược đồ PostgreSQL, hàm RPC và chính sách bảo mật dữ liệu)*  
> **Nguồn định nghĩa:** [`supabase/schema.sql`](../../supabase/schema.sql) và [`supabase/migrations/`](../../supabase/migrations/).

---

## 1. Extensions & Quan hệ Thực thể (`public.*`)

- **PostgreSQL Extensions:** `pgcrypto` (sinh UUID `gen_random_uuid()`), `vector` (`pgvector`, số chiều cố định `vector(1024)`).
- **Tổng số bảng:** **9 bảng cốt lõi** trong schema `public`.

```text
users (1) ────────── (1) user_progress
users (1) ────────── (*) course_groups
users (1) ────────── (*) knowledge_documents   [ON DELETE SET NULL]
users (1) ────────── (*) code_submissions
users (1) ────────── (*) user_achievements     [user_id lưu dạng text]
course_groups (1) ── (*) knowledge_documents   [ON DELETE CASCADE]
course_groups (1) ── (*) roadmap_nodes         [ON DELETE CASCADE]
knowledge_documents ─(*) document_chunks       [liên kết logic qua file_hash]
roadmap_nodes (1) ── (*) tasks                 [ON DELETE CASCADE]
tasks (1) ────────── (*) code_submissions      [ON DELETE CASCADE]
```

---

## 2. Đặc tả Cột của 9 Bảng Dữ liệu

### 2.1. `public.users`
| Cột | Kiểu dữ liệu | Ràng buộc / Mặc định / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `DEFAULT gen_random_uuid()` |
| `email` | `varchar` | `NOT NULL UNIQUE`, kèm unique index `users_email_lower_uq` trên `lower(email)` |
| `full_name` | `varchar` | `NOT NULL` |
| `password_hash` | `varchar` | Nullable; băm `bcrypt` (cost 12); bị thu hồi quyền `SELECT` khỏi `anon`/`authenticated` |
| `role` | `varchar` | `CHECK IN ('student', 'tutor', 'admin')`, `DEFAULT 'student'` |
| `account_type` | `varchar` | `CHECK IN ('registered', 'guest')`, `DEFAULT 'registered'` |
| `policy_accepted_at` | `timestamptz` | Thời điểm chấp thuận điều khoản sử dụng |
| `policy_version` | `text` | Phiên bản điều khoản đã đồng ý |
| `hint_tokens` | `integer` | `NOT NULL DEFAULT 0` ([`003_add_user_hint_tokens.sql`](../../supabase/migrations/003_add_user_hint_tokens.sql); auto-migrated khi app khởi động) |
| `roadmap_onboarding_completed` | `boolean` | `NOT NULL DEFAULT FALSE` ([`004_add_user_onboarding_columns.sql`](../../supabase/migrations/004_add_user_onboarding_columns.sql)) |
| `workspace_onboarding_completed` | `boolean` | `NOT NULL DEFAULT FALSE` ([`004_add_user_onboarding_columns.sql`](../../supabase/migrations/004_add_user_onboarding_columns.sql)) |
| `created_at`, `updated_at` | `timestamptz` | `DEFAULT now()`, trigger `trg_users_set_updated_at` |

### 2.2. `public.course_groups`
| Cột | Kiểu dữ liệu | Ràng buộc / Mặc định / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `DEFAULT gen_random_uuid()` |
| `user_id` | `uuid` | `NOT NULL`, **FK** → `users.id` (`ON DELETE CASCADE`) |
| `name` | `varchar` | `NOT NULL` (tối đa 5 Course Groups / user ở tầng ứng dụng) |
| `source_syllabus_hash` | `varchar` | Hash phục vụ đối sánh đề cương tái sử dụng |
| `outline_embedding` | `vector(1024)` | Vector nhúng dàn ý phục vụ `match_reusable_syllabus_group` |
| `is_reusable` | `boolean` | `DEFAULT true` |
| `created_at`, `updated_at` | `timestamptz` | `DEFAULT now()`, trigger `trg_course_groups_set_updated_at` |

### 2.3. `public.knowledge_documents`
| Cột | Kiểu dữ liệu | Ràng buộc / Mặc định / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `DEFAULT gen_random_uuid()` |
| `name` | `varchar` | `NOT NULL`, tên hiển thị file PDF |
| `file_url` | `text` | Đường dẫn tệp nội bộ (nullable) |
| `file_size` | `varchar` | Chuỗi dung lượng tệp (ví dụ `2.4 MB`) |
| `status` | `varchar` | `CHECK IN ('reading', 'indexing', 'processing', 'indexed', 'cached', 'error')` |
| `chunks_count` | `integer` | `DEFAULT 0` |
| `group_id` | `uuid` | **FK** → `course_groups.id` (`ON DELETE CASCADE`) |
| `user_id` | `uuid` | **FK** → `users.id` (`ON DELETE SET NULL`) |
| `role` | `varchar` | `CHECK IN ('syllabus', 'lecture')`, `DEFAULT 'lecture'` |
| `pinned_node_ids` | `text[]` | `DEFAULT '{}'`; rỗng nghĩa là áp dụng cho toàn group |
| `file_hash` | `varchar` | SHA-256 nội dung nhị phân của tệp PDF |
| `page_count` | `integer` | `DEFAULT 0` |
| `is_reusable` | `boolean` | `DEFAULT true` |
| `indexed_at`, `created_at` | `timestamptz` | Mốc thời gian lập chỉ mục và tạo bản ghi |

### 2.4. `public.document_chunks`
| Cột | Kiểu dữ liệu | Ràng buộc / Mặc định / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `DEFAULT gen_random_uuid()` |
| `file_hash` | `varchar` | `NOT NULL`; `UNIQUE (file_hash, chunk_index)` chống trùng lặp liên nhóm |
| `page_number` | `integer` | `NOT NULL DEFAULT 1` |
| `chunk_index` | `integer` | `NOT NULL DEFAULT 0` |
| `content` | `text` | `NOT NULL`, văn bản sạch đã loại bỏ ký tự điều khiển NUL |
| `content_length` | `integer` | `NOT NULL` |
| `embedding` | `vector(1024)` | Vector nhúng `1024` chiều (`pgvector`) |
| `content_hash` | `text` | Partial index `WHERE content_hash IS NOT NULL` phục vụ Delta Embedding |
| `created_at` | `timestamptz` | `DEFAULT now()` |

### 2.5. `public.roadmap_nodes`
| Cột | Kiểu dữ liệu | Ràng buộc / Mặc định / Ghi chú |
| :--- | :--- | :--- |
| `id` | `varchar` | **PK** (định dạng `<group_prefix>_<slug>`) |
| `short_code` | `varchar` | `NOT NULL` (`01`, `02`, ...) |
| `label` | `varchar` | `NOT NULL` |
| `description` | `text` | `NOT NULL` |
| `target_complexity` | `varchar` | Cấp độ độ khó (`Beginner` \| `Intermediate` \| `Advanced`) hoặc Big-O mục tiêu |
| `sequence_order` | `integer` | `NOT NULL DEFAULT 1` |
| `prerequisites` | `jsonb` | `DEFAULT '[]'::jsonb`, mảng ID các node tiên quyết |
| `socratic_profile` | `jsonb` | Metadata sư phạm (`tier`, `is_capstone`, `node_type`, `source_file_hashes`, ...) |
| `document_id` | `uuid` | **FK** → `knowledge_documents.id` (`ON DELETE SET NULL`) |
| `group_id` | `uuid` | **FK** → `course_groups.id` (`ON DELETE CASCADE`) |
| `grounding_status` | `varchar` | `CHECK IN ('grounded', 'ungrounded', 'update_available')`, `DEFAULT 'grounded'` |
| `retrieval_query` | `text` | Chuỗi truy vấn ngữ nghĩa dùng để lấy chunk RAG cho node |
| `created_at` | `timestamptz` | `DEFAULT now()` |

### 2.6. `public.tasks`
| Cột | Kiểu dữ liệu | Ràng buộc / Mặc định / Ghi chú |
| :--- | :--- | :--- |
| `id` | `varchar` | **PK** (`<node_id>-task-1`, `-task-2`, `-task-3`) |
| `node_id` | `varchar` | `NOT NULL`, **FK** → `roadmap_nodes.id` (`ON DELETE CASCADE`) |
| `task_type` | `varchar` | `CHECK IN ('theory', 'quiz', 'coding')` |
| `title`, `description` | `varchar`, `text` | `NOT NULL` |
| `sequence_order` | `integer` | `NOT NULL` (`1`, `2`, `3`) |
| `content` | `jsonb` | Payload bài học; với `coding` lưu thêm `problemId` và mảng `problemHistory` khi tạo bài mới ở Practice Mode |
| `created_at` | `timestamptz` | `DEFAULT now()` |

### 2.7. `public.user_progress`
| Cột | Kiểu dữ liệu | Ràng buộc / Mặc định / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `DEFAULT gen_random_uuid()` |
| `user_id` | `uuid` | `NOT NULL UNIQUE`, **FK** → `users.id` (`ON DELETE CASCADE`) |
| `roadmap_flow_state` | `varchar` | `NOT NULL DEFAULT 'ready'` |
| `completed_tasks` | `jsonb` | Bản đồ `{ "<task_id>": true }` |
| `quiz_answers` | `jsonb` | Đáp án trắc nghiệm đã nộp theo `task_id` |
| `code_drafts` | `jsonb` | Mã nguồn lưu nháp theo `task_id` |
| `hints_remaining` | `jsonb` | `DEFAULT '{"default": 3}'::jsonb` (3 lượt Free Hints mỗi task) |
| `tutor_state` | `jsonb` | Lịch sử hội thoại OffByOne AI theo `<node_id>:<task_type>` |
| `updated_at` | `timestamptz` | `DEFAULT now()`, trigger `trg_user_progress_set_updated_at` |

### 2.8. `public.code_submissions`
| Cột | Kiểu dữ liệu | Ràng buộc / Mặc định / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `DEFAULT gen_random_uuid()` |
| `user_id` | `uuid` | `NOT NULL`, **FK** → `users.id` (`ON DELETE CASCADE`) |
| `task_id` | `varchar` | `NOT NULL`, **FK** → `tasks.id` (`ON DELETE CASCADE`) |
| `action_type` | `varchar` | `CHECK IN ('run', 'submit')`, `DEFAULT 'submit'` |
| `status` | `varchar` | `CHECK IN ('success', 'failed', 'compilation_error', 'timeout')` |
| `code`, `language` | `text`, `varchar` | Mã nguồn nộp và ngôn ngữ (`DEFAULT 'C++'`) |
| `passed_test_cases`, `total_test_cases` | `integer` | Số lượng test đạt / tổng số test |
| `runtime_ms`, `memory_mb` | `integer`, `varchar` | Thời gian thực thi (ms) và đỉnh bộ nhớ |
| `stdout` | `text` | Kết quả in chuẩn (đã cắt giới hạn) |
| `error_details` | `jsonb` | Chi tiết lỗi biên dịch/runtime + `problemId`, `problemTitle`, `problemSnapshot` |
| `test_case_results` | `jsonb` | Kết quả từng test case (che dữ liệu hidden tests) |
| `submitted_at` | `timestamptz` | Composite index `(user_id, task_id, submitted_at DESC)` |

### 2.9. `public.user_achievements`
| Cột | Kiểu dữ liệu | Ràng buộc / Mặc định / Ghi chú |
| :--- | :--- | :--- |
| `id` | `uuid` | **PK**, `DEFAULT gen_random_uuid()` |
| `user_id` | `text` | `NOT NULL` (UUID dạng chuỗi) |
| `achievement_id` | `text` | `NOT NULL`; `UNIQUE (user_id, achievement_id)` |
| `unlocked_at` | `timestamptz` | `DEFAULT now()` |

---

## 3. Hàm RPC Truy vấn Vector (`pgvector`)

| Tên hàm | Chữ ký tham số | Ngưỡng mặc định | Quy tắc lọc & Đầu ra |
| :--- | :--- | :---: | :--- |
| `public.match_group_chunks` | `(p_group_id uuid, p_query_embedding vector(1024), p_match_threshold float8, p_match_count int, p_node_id text)` | `0.35` (`count = 20`) | Join `document_chunks` ↔ `knowledge_documents` qua `file_hash`; lọc bắt buộc `kd.group_id = p_group_id` và `pinned_node_ids = '{}'` hoặc chứa `p_node_id`; sắp xếp giảm dần theo `1 - (embedding <=> p_query_embedding)` |
| `public.match_reusable_syllabus_group` | `(p_outline_embedding vector(1024), p_match_threshold float8, p_match_count int)` | `0.94` (`count = 3`) | Tìm các `course_groups` có `is_reusable = true` đạt độ tương đồng cosine `>= p_match_threshold` |

---

## 4. Ma trận Phân quyền SQL & Row-Level Security (RLS)

Toàn bộ **9/9 bảng** đều bật `ENABLE ROW LEVEL SECURITY`. Quyền `INSERT`, `UPDATE`, `DELETE` bị thu hồi (`REVOKE`) hoàn toàn khỏi hai role `anon` và `authenticated`; chỉ Backend FastAPI kết nối qua `SUPABASE_SERVICE_ROLE_KEY` mới có quyền ghi.

| Bảng | RLS | Quyền đọc cho `anon` / `authenticated` | Policy đang áp dụng |
| :--- | :---: | :--- | :--- |
| `public.users` | Bật | `authenticated` chỉ được `SELECT` các cột không nhạy cảm (`password_hash` bị thu hồi ở mức cột) | `users_select_own_profile` (`auth.uid() = id`) |
| `public.user_progress` | Bật | `authenticated` (chỉ bản ghi của mình) | `user_progress_select_own` (`auth.uid() = user_id`) |
| `public.code_submissions` | Bật | `authenticated` (chỉ bài nộp của mình) | `code_submissions_select_own` (`auth.uid() = user_id`) |
| `public.user_achievements` | Bật | `authenticated` (chỉ thành tựu của mình) | `user_achievements_select_own` (`auth.uid()::text = user_id`) |
| `public.knowledge_documents` | Bật | `anon`, `authenticated` | `knowledge_documents_select_public` (`USING (true)`) |
| `public.roadmap_nodes` | Bật | `anon`, `authenticated` | `roadmap_nodes_select_public` (`USING (true)`) |
| `public.course_groups` | Bật | **Khóa hoàn toàn** (chỉ `service_role`) | Không mở policy cho client |
| `public.document_chunks` | Bật | **Khóa hoàn toàn** (chỉ `service_role`) | Không mở policy cho client |
| `public.tasks` | Bật | **Khóa hoàn toàn** (chỉ `service_role`) | Không mở policy cho client |
