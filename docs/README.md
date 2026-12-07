# OffByOne (`AI_CS_Tutor`) — Documentation

> Thư mục `docs/` được tổ chức theo nguyên tắc **Single Source of Truth**, đồng bộ trực tiếp theo mã nguồn trong `api/`, `web/` và `supabase/`.

## Tài liệu chính

| Tài liệu | Nội dung |
| :--- | :--- |
| [setup-local.md](setup-local.md) | Hướng dẫn cài đặt, biến môi trường và chạy local (Backend, Frontend, Supabase, Docker GDB Visualizer). |
| [architecture.md](architecture.md) | Kiến trúc tổng thể: Multi-Group RAG, PDF/OCR, AI Roadmap Pipeline, Zero Socratic Tutor, Judge Sandbox, GDB Visualizer, Auth/RBAC và Vận hành. |
| [api-contract.md](api-contract.md) | Quy ước HTTP/envelope và danh mục đầy đủ các endpoint đang đăng ký trong FastAPI (`api/`). |
| [database-schema.md](database-schema.md) | Lược đồ 8 bảng Supabase (`pgvector`), quy trình khởi tạo/migration và bảo mật mật khẩu/RLS. |

## Ghi chú báo cáo đồ án

- [REPORT_NOTES.md](REPORT_NOTES.md) — Tổng hợp số liệu kỹ thuật trích xuất từ codebase phục vụ viết báo cáo đồ án.
