# Tài liệu Kỹ thuật — OffByOne (`AI_CS_Tutor`)

> **Ngày cập nhật:** 2026-11-25  
> **Nhánh Git hiện tại:** `feat/full-stack-test`  
> **Nguyên tắc:** Toàn bộ tài liệu trong `docs/` được đồng bộ trực tiếp theo mã nguồn đang chạy trong `web/` và `api/`.

---

## Mục lục điều hướng

| Tài liệu | Nội dung chính |
| :--- | :--- |
| [architecture.md](architecture.md) | Kiến trúc hệ thống, cây thư mục thực tế, phiên bản Tech Stack (`web/package.json`, `api/requirements.txt`), sơ đồ luồng dữ liệu Mermaid và trạng thái thực tế của các module/fallback. |
| [database-schema.md](database-schema.md) | Lược đồ 6 bảng cốt lõi trên Supabase (`users`, `knowledge_documents`, `roadmap_nodes`, `tasks`, `user_progress`, `code_submissions`), cơ chế băm mật khẩu (`bcrypt` / `PBKDF2`), và hiện trạng RBAC/RLS. |
| [api-contract.md](api-contract.md) | Danh mục đầy đủ 26 route (24 OpenAPI paths) đang đăng ký trong FastAPI (`api/main.py`): Method, Endpoint, Auth/Role, Payload, Response và file xử lý. |
| [setup-local.md](setup-local.md) | Hướng dẫn cài đặt, bảng biến môi trường cho `web/.env.local` và `api/.env`, lệnh chạy local (`npm run web`, `npm run api`, `scripts/run.*`) và cách xử lý nhanh các lỗi thường gặp. |

---

## Tài liệu tham khảo bổ sung trong repo

* `docs/style.md` — Quy ước phong cách mã nguồn và đặt tên.
* `docs/api.md` & `docs/api-specs/BACKEND_API_SPECIFICATION.md` — Đặc tả thiết kế API ban đầu (xem [api-contract.md](api-contract.md) cho hợp đồng API khớp 100% code hiện tại).
* `web/docs/` — Tài liệu nội bộ chi tiết về giao diện Frontend (`admin.md`, `auth.md`, `workspace.md`, `ui-tech-stack.md`, `frontend-architecture-audit.md`).
