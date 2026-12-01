# TÀI LIỆU HỆ THỐNG CƠ SỞ DỮ LIỆU (`api/services/database/`)

**Hệ thống:** OffByOne - AI CS Tutor  
**CSDL:** PostgreSQL (Supabase) — 6 bảng cốt lõi  
**Lớp truy xuất (DAL):** `DatabaseService` theo mô hình **Facade + Domain Mixins**

> **Cập nhật (backend audit):** Sáu bảng cốt lõi bên dưới vẫn là nền tảng đã
> triển khai. Backend hiện định nghĩa thêm hai bảng mở rộng tùy chọn
> (`course_groups`, `document_chunks`) cùng các cột tùy chọn cho
> `knowledge_documents`/`roadmap_nodes` phục vụ chống trùng lặp và RAG. Xem
> [`docs/database/README.md`](../database/README.md),
> [`schema.md`](../database/schema.md), [`migrations.md`](../database/migrations.md)
> và [`findings.md`](../database/findings.md) để biết trạng thái
> implemented/partial/planned. Ứng dụng vẫn hoạt động nếu chưa chạy migration.

---

## 1. Tổng quan Kiến trúc & Cách sử dụng

Lớp Database (`api/services/database/`) đóng gói toàn bộ thao tác với Supabase PostgreSQL qua một điểm vào duy nhất là `DatabaseService`.

```text
api/services/database/
├── schema.sql       # DDL PostgreSQL: 6 bảng, ràng buộc, indexes và triggers
├── __init__.py      # Re-export DatabaseService, 5 mixins và các Database exceptions
├── base.py          # _BaseDatabase (CRUD primitives), exceptions, _ClassOrInstanceMethod
├── client.py        # DatabaseService Facade hợp nhất 5 mixins + lazy singleton / DI
├── users.py         # Mixin Users: tài khoản & tạo đồng bộ user + progress
├── documents.py     # Mixin Documents: giáo trình / tài liệu OCR & RAG
├── roadmap.py       # Mixin Roadmap: cây kỹ năng (nodes) & bài học (tasks)
├── progress.py      # Mixin Progress: tiến độ, bài làm nháp & hạn mức gợi ý
└── submissions.py   # Mixin Submissions: lịch sử chạy thử & nộp bài code
```

### Cơ chế hoạt động chính
- **Gọi tĩnh hoặc Dependency Injection (DI):** Nhờ descriptor `_ClassOrInstanceMethod` và thread-safe lazy singleton (`_get_default_instance()`), mọi phương thức đều hỗ trợ 2 cách gọi:
  - Gọi trực tiếp qua class: `DatabaseService.get_user_by_email(email)` (tự khởi tạo Supabase client từ `SUPABASE_URL` và `SUPABASE_KEY` trong `api/.env`).
  - Truyền client giả lập khi test: `db = DatabaseService(client=fake_client)` rồi gọi `db.get_user_by_email(email)` (có `DatabaseService.reset_default_instance()` để reset singleton).
- **Chuẩn hóa ngoại lệ (`base.py`):** Tầng DAL không nuốt lỗi thành `None` mà dịch lỗi Supabase/SQL sang cây exception thống nhất:
  - `DatabaseError`: Lớp cơ sở cho mọi lỗi DB.
  - `DatabaseUnavailableError`: Client chưa được khởi tạo hoặc thiếu cấu hình Supabase.
  - `DatabaseQueryError`: Lỗi truy vấn SQL, Supabase hoặc kết nối.
  - `DuplicateRecordError` *(kế thừa `DatabaseQueryError`)*: Vi phạm ràng buộc duy nhất (PostgreSQL code `23505` / duplicate key).
- **Nguyên tắc bất biến đầu vào:** Các hàm tạo/ghi dữ liệu sao chép dict/list đầu vào trước khi chuẩn hóa hoặc bổ sung trường (như lowercase email, sinh UUID), không làm biến đổi tham số của caller.

---

## 2. Sơ đồ Quan hệ Dữ liệu (ER Overview)

```mermaid
erDiagram
    knowledge_documents ||--o{ roadmap_nodes : "document_id (SET NULL)"
    roadmap_nodes ||--o{ tasks : "node_id (CASCADE)"
    users ||--|| user_progress : "user_id (CASCADE, 1-1)"
    users ||--o{ code_submissions : "user_id (CASCADE)"
    tasks ||--o{ code_submissions : "task_id (CASCADE)"
```

---

## 3. Lược đồ Cơ sở dữ liệu ([schema.sql](file:///d:/HK4/Computational%20Thinking/Project/AI_CS_Tutor/api/services/database/schema.sql))

### 3.1. `public.users` — Tài khoản người dùng
Lưu thông tin định danh, xác thực và phân quyền.

| Cột | Kiểu | Ràng buộc / Mặc định | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK`, `NOT NULL`, `DEFAULT gen_random_uuid()` | Định danh duy nhất người dùng |
| `email` | `varchar` | `NOT NULL`, `UNIQUE` | Email đăng nhập (unique theo `lower(email)`) |
| `full_name` | `varchar` | `NOT NULL` | Họ tên hiển thị |
| `password_hash` | `varchar` | Nullable | Mật khẩu băm Bcrypt (`NULL` nếu là guest) |
| `role` | `varchar` | `NOT NULL`, `DEFAULT 'student'`, `CHECK` | `'student'`, `'tutor'`, `'admin'` |
| `account_type` | `varchar` | `NOT NULL`, `DEFAULT 'registered'`, `CHECK` | `'registered'`, `'guest'` |
| `created_at` | `timestamptz` | `NOT NULL`, `DEFAULT CURRENT_TIMESTAMP` | Thời điểm tạo tài khoản |
| `updated_at` | `timestamptz` | `NOT NULL`, `DEFAULT CURRENT_TIMESTAMP` | Tự cập nhật khi `UPDATE` qua trigger |

- **Index:** `users_email_lower_uq` (`UNIQUE` trên `lower(email)`).

### 3.2. `public.knowledge_documents` — Giáo trình & Tài liệu RAG
Quản lý file giáo trình PDF được tải lên để bóc tách và xây dựng lộ trình.

| Cột | Kiểu | Ràng buộc / Mặc định | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK`, `NOT NULL`, `DEFAULT gen_random_uuid()` | ID tài liệu |
| `name` | `varchar` | `NOT NULL` | Tên file giáo trình |
| `file_url` | `text` | Nullable | Đường dẫn lưu trữ file gốc |
| `file_size` | `varchar` | Nullable | Dung lượng file hiển thị (VD: `'2.4 MB'`) |
| `status` | `varchar` | `NOT NULL`, `DEFAULT 'indexed'`, `CHECK` | `'indexed'`, `'processing'`, `'error'` |
| `chunks_count` | `integer` | `NOT NULL`, `DEFAULT 48` | Số đoạn chunk phục vụ RAG |
| `indexed_at` | `timestamptz` | Nullable, `DEFAULT CURRENT_TIMESTAMP` | Thời điểm hoàn tất index |
| `created_at` | `timestamptz` | `NOT NULL`, `DEFAULT CURRENT_TIMESTAMP` | Thời điểm tải lên |

### 3.3. `public.roadmap_nodes` — Nút kỹ năng trên lộ trình
Các chủ đề kiến thức thuộc một giáo trình, sắp xếp theo trình tự và liên kết tiên quyết.

| Cột | Kiểu | Ràng buộc / Mặc định | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `varchar` | `PK`, `NOT NULL` | Mã node (VD: `'08'`, `'oop-01'`) |
| `short_code` | `varchar` | `NOT NULL` | Ký hiệu ngắn (VD: `'AVL'`) |
| `label` | `varchar` | `NOT NULL` | Tên hiển thị của nút kỹ năng |
| `description` | `text` | `NOT NULL` | Tóm tắt kiến thức của nút |
| `target_complexity` | `varchar` | Nullable | Độ phức tạp mục tiêu (VD: `'O(log N)'`) |
| `sequence_order` | `integer` | `NOT NULL`, `DEFAULT 1` | Thứ tự sắp xếp trên roadmap |
| `prerequisites` | `jsonb` | `NOT NULL`, `DEFAULT '[]'::jsonb` | Mảng `id` các node tiên quyết |
| `socratic_profile` | `jsonb` | `NOT NULL`, `DEFAULT '{}'::jsonb` | Hồ sơ định hướng cho AI Tutor |
| `created_at` | `timestamptz` | `NOT NULL`, `DEFAULT CURRENT_TIMESTAMP` | Thời điểm tạo |
| `document_id` | `uuid` | Nullable, `FK -> knowledge_documents(id)` (`ON DELETE SET NULL`) | Giáo trình chứa node này |

- **Index:** `roadmap_nodes_document_sequence_idx` trên `(document_id, sequence_order)`.

### 3.4. `public.tasks` — Bài học trong từng Node
Chi tiết các hoạt động học tập (`theory`, `quiz`, `coding`) thuộc một `roadmap_nodes`.

| Cột | Kiểu | Ràng buộc / Mặc định | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `varchar` | `PK`, `NOT NULL` | Mã bài học (VD: `'08-theory'`, `'08-code'`) |
| `node_id` | `varchar` | `NOT NULL`, `FK -> roadmap_nodes(id)` (`ON DELETE CASCADE`) | Node chứa bài học |
| `task_type` | `varchar` | `NOT NULL`, `CHECK` | `'theory'`, `'quiz'`, `'coding'` |
| `title` | `varchar` | `NOT NULL` | Tiêu đề bài học |
| `description` | `text` | `NOT NULL` | Mô tả ngắn |
| `sequence_order` | `integer` | `NOT NULL`, `DEFAULT 1` | Thứ tự hiển thị trong node |
| `content` | `jsonb` | `NOT NULL`, `DEFAULT '{}'::jsonb` | Nội dung chi tiết (Markdown, câu hỏi, test cases) |
| `created_at` | `timestamptz` | `NOT NULL`, `DEFAULT CURRENT_TIMESTAMP` | Thời điểm tạo |

- **Index:** `tasks_node_sequence_idx` trên `(node_id, sequence_order)`.

### 3.5. `public.user_progress` — Tiến độ học tập (1-1 với `users`)
Lưu trạng thái học tập, bài nháp và lượt gợi ý theo từng người dùng.

| Cột | Kiểu | Ràng buộc / Mặc định | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK`, `NOT NULL`, `DEFAULT gen_random_uuid()` | ID bản ghi tiến độ |
| `user_id` | `uuid` | `NOT NULL`, `UNIQUE`, `FK -> users(id)` (`ON DELETE CASCADE`) | Chủ sở hữu tiến độ |
| `roadmap_flow_state` | `varchar` | `NOT NULL`, `DEFAULT 'ready'` | Trạng thái luồng hiển thị roadmap |
| `completed_tasks` | `jsonb` | `NOT NULL`, `DEFAULT '{}'::jsonb` | Map hoàn thành: `{"<task_id>": true}` |
| `quiz_answers` | `jsonb` | `NOT NULL`, `DEFAULT '{}'::jsonb` | Đáp án quiz đã chọn theo `task_id` |
| `code_drafts` | `jsonb` | `NOT NULL`, `DEFAULT '{}'::jsonb` | Bản nháp code theo `task_id` |
| `hints_remaining` | `jsonb` | `NOT NULL`, `DEFAULT '{"default": 3}'::jsonb` | Lượt gợi ý còn lại theo `node_id` |
| `updated_at` | `timestamptz` | `NOT NULL`, `DEFAULT CURRENT_TIMESTAMP` | Tự cập nhật khi `UPDATE` qua trigger |

### 3.6. `public.code_submissions` — Lịch sử chạy & nộp code
Lưu kết quả biên dịch và chấm test case cho mỗi lần `run` hoặc `submit`.

| Cột | Kiểu | Ràng buộc / Mặc định | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK`, `NOT NULL`, `DEFAULT gen_random_uuid()` | ID lần nộp bài |
| `user_id` | `uuid` | `NOT NULL`, `FK -> users(id)` (`ON DELETE CASCADE`) | Người nộp bài |
| `task_id` | `varchar` | `NOT NULL`, `FK -> tasks(id)` (`ON DELETE CASCADE`) | Bài tập coding được nộp |
| `action_type` | `varchar` | `NOT NULL`, `DEFAULT 'submit'`, `CHECK` | `'run'`, `'submit'` |
| `status` | `varchar` | `NOT NULL`, `CHECK` | `'success'`, `'failed'`, `'compilation_error'`, `'timeout'` |
| `code` | `text` | `NOT NULL` | Mã nguồn đã nộp |
| `language` | `varchar` | `NOT NULL`, `DEFAULT 'C++'` | Ngôn ngữ lập trình |
| `passed_test_cases` | `integer` | `NOT NULL`, `DEFAULT 0` | Số test case đạt |
| `total_test_cases` | `integer` | `NOT NULL`, `DEFAULT 0` | Tổng số test case |
| `runtime_ms` | `integer` | `NOT NULL`, `DEFAULT 0` | Thời gian chạy (ms) |
| `memory_mb` | `varchar` | Nullable | RAM tiêu thụ (VD: `'4.2 MB'`) |
| `stdout` | `text` | Nullable | Đầu ra chuẩn |
| `error_details` | `jsonb` | Nullable | Chi tiết lỗi biên dịch / runtime |
| `test_case_results` | `jsonb` | Nullable, `DEFAULT '[]'::jsonb` | Kết quả từng test case |
| `submitted_at` | `timestamptz` | `NOT NULL`, `DEFAULT CURRENT_TIMESTAMP` | Thời điểm nộp bài |

- **Index:** `code_submissions_user_task_submitted_idx` trên `(user_id, task_id, submitted_at DESC)`.

### 3.7. Triggers tự động
- Hàm `public.set_updated_at()` gán `NEW.updated_at = CURRENT_TIMESTAMP` trước mỗi lệnh `UPDATE`.
- Áp dụng trên `public.users` (`trg_users_set_updated_at`) và `public.user_progress` (`trg_user_progress_set_updated_at`).

---

## 4. Đặc tả Chức năng các Hàm (`DatabaseService`)

### 4.1. Lớp nền & Quản lý kết nối ([base.py](file:///d:/HK4/Computational%20Thinking/Project/AI_CS_Tutor/api/services/database/base.py), [client.py](file:///d:/HK4/Computational%20Thinking/Project/AI_CS_Tutor/api/services/database/client.py))
- `_BaseDatabase`: Cung cấp các primitive dùng chung cho toàn bộ mixins: `_require_client`, `_execute_query` (bắt & dịch ngoại lệ), `_get_one`, `_get_many`, `_insert_one`, `_update_one`, `_update_and_return_one`, `_upsert_one`, `_upsert_many` (trả `[]` ngay nếu danh sách rỗng), `_delete_one`.
- `DatabaseService(client=...)`: Khởi tạo với client truyền vào hoặc mặc định tạo Supabase client lười qua `_create_supabase_client()`.
- `DatabaseService.reset_default_instance()`: Xóa singleton mặc định đang cache (dùng trong test).

### 4.2. Users ([users.py](file:///d:/HK4/Computational%20Thinking/Project/AI_CS_Tutor/api/services/database/users.py))

| Phương thức | Tham số & Kiểu trả về | Chức năng & Hành vi |
| :--- | :--- | :--- |
| `get_user_by_email` | `(email: str) -> dict \| None` | Tìm 1 user theo email (chuẩn hóa `strip().lower()`). |
| `get_user_by_id` | `(user_id: str) -> dict \| None` | Lấy 1 user theo khóa chính `id`. |
| `create_user` | `(user_data: dict) -> dict \| None` | Tạo bản ghi mới trong `users`; tự lowercase `email` trên bản sao payload. |
| `update_user_password` | `(user_id: str, new_password_hash: str) -> bool` | Cập nhật `password_hash` theo `id`; trả `True` nếu có dòng được cập nhật. |
| `delete_user` | `(user_id: str) -> bool` | Xóa user theo `id` (dọn dẹp hoặc rollback). |
| `create_user_with_progress` | `(user_data: dict, initial_progress: dict \| None = None) -> dict \| None` | Tạo `users` rồi khởi tạo `user_progress` mặc định (`hints_remaining={"default": 3}`). Nếu bước tạo progress lỗi hoặc thất bại, tự động chạy `_compensate_delete_user` để xóa user vừa tạo và tránh dữ liệu mồ côi. |

### 4.3. Knowledge Documents ([documents.py](file:///d:/HK4/Computational%20Thinking/Project/AI_CS_Tutor/api/services/database/documents.py))

| Phương thức | Tham số & Kiểu trả về | Chức năng & Hành vi |
| :--- | :--- | :--- |
| `get_documents` | `() -> list[dict]` | Lấy toàn bộ tài liệu trong `knowledge_documents`, sắp xếp theo `created_at`. |
| `get_document_by_id` | `(document_id: str) -> dict \| None` | Lấy chi tiết 1 tài liệu theo `id`. |
| `create_document` | `(doc_data: dict) -> dict \| None` | Thêm bản ghi tài liệu mới. |
| `update_document` | `(document_id: str, update_data: dict) -> dict \| None` | Cập nhật trường cho phép (tự loại bỏ khóa `id` khỏi payload); nếu payload sau lọc rỗng thì gọi `get_document_by_id` trả về bản ghi hiện tại. |
| `delete_document` | `(document_id: str) -> bool` | Xóa tài liệu theo `id` (các `roadmap_nodes` liên quan sẽ có `document_id = NULL`). |

### 4.4. Roadmap & Tasks ([roadmap.py](file:///d:/HK4/Computational%20Thinking/Project/AI_CS_Tutor/api/services/database/roadmap.py))

| Phương thức | Tham số & Kiểu trả về | Chức năng & Hành vi |
| :--- | :--- | :--- |
| `get_roadmap_nodes` | `(document_id: str \| None = None) -> list[dict]` | Lấy danh sách `roadmap_nodes` theo `sequence_order`; lọc theo `document_id` nếu có. |
| `get_roadmap_node_by_id` | `(node_id: str) -> dict \| None` | Lấy chi tiết 1 node (gồm `socratic_profile`, `prerequisites`). |
| `create_roadmap_nodes` | `(nodes_data: list[dict]) -> list[dict]` | Bulk upsert vào `roadmap_nodes` (`on_conflict="id"`); trả `[]` nếu đầu vào rỗng. |
| `get_tasks_by_node_ids` | `(node_ids: list[str], include_content: bool = False) -> list[dict]` | Loại trùng `node_ids` và lấy tasks sắp xếp theo `sequence_order`. Mặc định chỉ chọn cột tóm tắt (`id, node_id, task_type, title, description, sequence_order`); truyền `include_content=True` để lấy cả `content`. |
| `get_tasks_for_roadmap` | `(document_id: str \| None = None) -> list[dict]` | Lấy danh sách tóm tắt tasks phục vụ dựng cây roadmap; nếu có `document_id` thì lọc theo các node thuộc giáo trình đó. |
| `get_task_by_id` | `(task_id: str) -> dict \| None` | Lấy đầy đủ thông tin (kèm `content` JSONB) của 1 task. |
| `create_tasks` | `(tasks_data: list[dict]) -> list[dict]` | Bulk upsert vào `tasks` (`on_conflict="id"`); trả `[]` nếu đầu vào rỗng. |

### 4.5. User Progress ([progress.py](file:///d:/HK4/Computational%20Thinking/Project/AI_CS_Tutor/api/services/database/progress.py))

| Phương thức | Tham số & Kiểu trả về | Chức năng & Hành vi |
| :--- | :--- | :--- |
| `get_user_progress` | `(user_id: str) -> dict \| None` | Lấy bản ghi tiến độ duy nhất của `user_id` trong `user_progress`. |
| `upsert_user_progress` | `(progress_data: dict) -> bool` | Chèn hoặc cập nhật `user_progress` (`on_conflict="user_id"`). Tự chuẩn hóa `hints_remaining` từ `int` sang `{"default": n}` để tương thích ngược. |
| `update_code_draft` | `(user_id: str, task_id: str, draft_data: dict) -> bool` | Cập nhật riêng khóa `code_drafts[task_id]` mà không ghi đè `completed_tasks` hay `quiz_answers`. Tự tạo row `user_progress` mặc định nếu user chưa có. |
| `mark_task_completed` | `(user_id: str, task_id: str, completed: bool = True) -> bool` | Cập nhật riêng khóa `completed_tasks[task_id]` thành `bool(completed)` (cũng tự bootstrap row nếu chưa tồn tại). |
| `decrement_hint` | `(user_id: str, node_id: str) -> dict` | Giảm 1 lượt gợi ý cho `node_id` trong `hints_remaining` (từ giá trị hiện tại hoặc `default=3`, chặn dưới tại `0`, kiểm tra `node_id` không rỗng). Tự khởi tạo row nếu chưa có và trả về `{node_id, previous, remaining, decremented, hints_remaining}`. |

### 4.6. Code Submissions ([submissions.py](file:///d:/HK4/Computational%20Thinking/Project/AI_CS_Tutor/api/services/database/submissions.py))

| Phương thức | Tham số & Kiểu trả về | Chức năng & Hành vi |
| :--- | :--- | :--- |
| `record_submission` | `(submission_data: dict) -> dict \| None` | Lưu 1 lượt chạy/nộp bài vào `code_submissions`; tự sinh UUID (`uuid4()`) nếu payload chưa có `id`. |
| `get_submissions_by_user` | `(user_id: str, task_id: str \| None = None, limit: int = 20) -> list[dict]` | Lấy lịch sử nộp bài của user theo thứ tự `submitted_at DESC`; hỗ trợ lọc theo `task_id` và kẹp `limit` trong khoảng `1..100`. |
| `get_submission_by_id` | `(submission_id: str) -> dict \| None` | Lấy chi tiết 1 lần nộp bài theo `id`. |
