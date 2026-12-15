# OffByOne (`AI_CS_Tutor`) — Documentation

Hệ thống tài liệu kỹ thuật của **OffByOne** được tổ chức theo khung chuẩn **[Diátaxis](https://github.com/evildmp/diataxis-documentation-framework)**, phân tách rạch ròi thành **4 góc phần tư** dựa trên nhu cầu thực tế của người đọc (*Học tập vs. Làm việc* × *Thực hành vs. Nhận thức*), không pha trộn hướng dẫn cài đặt với bảng tra cứu hay bài bình luận kiến trúc.

```text
                       THỰC HÀNH (Action)                LÝ THUYẾT / NHẬN THỨC (Cognition)
                 ┌──────────────────────────────────┬──────────────────────────────────────┐
   HỌC TẬP       │  1. TUTORIALS                    │  4. EXPLANATION                      │
   (Study)       │  Học qua bài thực hành cầm tay   │  Hiểu sâu kiến trúc, lý do & đánh đổi│
                 ├──────────────────────────────────┼──────────────────────────────────────┤
   LÀM VIỆC      │  2. HOW-TO GUIDES                │  3. REFERENCE                        │
   (Work)        │  Công thức giải quyết tác vụ     │  Tra cứu chính xác API, DB, Config   │
                 └──────────────────────────────────┴──────────────────────────────────────┘
```

---

## 1. Tutorials *(Học qua thực hành — Dành cho người mới)*

Bài học dẫn dắt từng bước theo một lộ trình chắc chắn để làm quen với toàn bộ hệ thống lần đầu tiên.

| Tài liệu | Mục tiêu đạt được |
| :--- | :--- |
| **[Chạy thử OffByOne lần đầu & tạo lộ trình học đầu tiên](tutorials/getting-started-local.md)** | Khởi tạo Supabase DB, chạy local FastAPI (`:8000`) + Next.js (`:3000`), tải PDF bài giảng đầu tiên và mở khóa `Node 01` trên Skill Tree. |

---

## 2. How-to Guides *(Hướng dẫn tác vụ — Công thức thực thi cụ thể)*

Các chỉ dẫn ngắn gọn, đi thẳng vào cách giải quyết một bài toán triển khai, cấu hình hoặc gỡ lỗi thực tế.

| Tài liệu | Tác vụ giải quyết |
| :--- | :--- |
| **[Triển khai bằng Docker Compose & Build GDB Tracer](how-to/deploy-with-docker.md)** | Đóng gói production (`cpp-tracer-builder` + `api` + `web`), cấu hình cookie HTTPS và build lẻ image `offbyone-cpp-tracer:latest`. |
| **[Cấu hình AI Providers, Gmail OAuth 2.0 OTP & Admin](how-to/configure-ai-and-email.md)** | Chuyển sang Ollama nội bộ (GPU 6 GB VRAM + CPU `bge-m3`), kết nối Hybrid Cloud LLM, bật OTP Gmail API và đồng bộ tài khoản Admin. |
| **[Chạy bộ Kiểm thử (Test/Lint) & Xử lý lỗi thường gặp](how-to/run-tests-and-troubleshoot.md)** | Chạy `pytest`/`ruff` (Linux & Windows), `tsc`/`eslint`/`next build`, và khắc phục nhanh lỗi `503`, `422` Gatekeeper/OCR, xung đột cổng. |

---

## 3. Reference *(Tài liệu tra cứu — Đặc tả kỹ thuật chính xác)*

Mô tả khách quan, đầy đủ và đồng bộ trực tiếp với mã nguồn để tra cứu nhanh khi phát triển.

| Tài liệu | Nội dung đặc tả |
| :--- | :--- |
| **[System Implementation Specification](reference/implementation.md)** | Đặc tả chi tiết cài đặt kỹ thuật toàn hệ thống: AI/Prompting & RAG, Custom JWT/RBAC, Gmail OAuth 2.0 OTP, `bubblewrap` Judge & Docker GDB Tracer, Supabase DAL và bảng ánh xạ file. |
| **[HTTP & SSE API Contract](reference/api-contract.md)** | Quy ước JSON envelope, cookie xác thực, mã trạng thái và danh mục **93 operations trên 84 paths** của FastAPI (`backend/`). |
| **[Database Schema, pgvector RPCs & RLS](reference/database-schema.md)** | Lược đồ **9 bảng PostgreSQL** (`public.*`), quan hệ khóa ngoại, 2 hàm RPC `vector(1024)` và ma trận phân quyền RLS. |
| **[Configuration Variables & Package Layout](reference/configuration.md)** | Từ điển toàn bộ biến môi trường có kiểu trong `Settings` (`backend/`), biến `NEXT_PUBLIC_*` (`frontend/`), và cây module dự án. |

---

## 4. Explanation *(Giải thích chuyên sâu — Kiến trúc & Triết lý thiết kế)*

Phân tích bối cảnh, ranh giới bảo mật, lý do lựa chọn kiến trúc và cơ chế sư phạm đằng sau hệ thống (kèm sơ đồ 4K).

| Tài liệu | Chủ đề phân tích |
| :--- | :--- |
| **[Kiến trúc Tổng thể & Cổng Bảo mật Zero-Trust](explanation/system-architecture.md)** | Lý do đặt FastAPI làm cổng ghi duy nhất trước Supabase RLS, phiên `HttpOnly` JWT, Gmail HTTPS và định tuyến AI lai dưới ngưỡng 6 GB VRAM. |
| **[Multi-Group RAG, Cổng Kiểm duyệt 3 Lớp & Sư phạm Socratic](explanation/rag-and-socratic-pedagogy.md)** | Cô lập RAG theo `group_id`, cổng chặn tài liệu rác 3 lớp Fail-Closed, sinh lộ trình lười 2 tầng (`Node 01` fast-track) và kinh tế học `Hint Tokens`. |
| **[Kiến trúc Sandbox Thực thi Kép & Ước lượng Độ phức tạp Tĩnh](explanation/execution-sandboxes.md)** | Đánh đổi giữa trình chấm hàng loạt `bubblewrap`/`RLIMIT` và container GDB không mạng `offbyone-cpp-tracer`, ước lượng Big-O tĩnh và lưu snapshot đề bài. |

---

## Tài nguyên Sơ đồ Kiến trúc (`diagrams/`)

Thư mục [`diagrams/`](diagrams/) lưu trữ mã nguồn đồ họa tự chứa (`.html` + inline `.svg`) cùng các bản xuất ảnh độ phân giải cao **4K (`3840 × 2163 px`)** phục vụ trình chiếu và báo cáo kỹ thuật:
- [`01-system-architecture.html`](diagrams/01-system-architecture.html) / [`.png`](diagrams/01-system-architecture.png)
- [`02-rag-lazy-pipeline.html`](diagrams/02-rag-lazy-pipeline.html) / [`.png`](diagrams/02-rag-lazy-pipeline.png)
- [`03-sandbox-visualizer.html`](diagrams/03-sandbox-visualizer.html) / [`.png`](diagrams/03-sandbox-visualizer.png)
