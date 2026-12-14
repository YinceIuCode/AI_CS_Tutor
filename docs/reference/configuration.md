# Reference: Configuration Variables & Package Layout

> **Diátaxis Quadrant:** `Reference` *(Information-oriented · Danh mục toàn bộ biến môi trường có kiểu và cấu trúc module)*  
> **Nguồn định nghĩa:** [`backend/modules/common/config.py`](../../backend/modules/common/config.py), [`backend/.env.example`](../../backend/.env.example), [`frontend/.env.example`](../../frontend/.env.example), [`.env.example`](../../.env.example).

---

## 1. Biến môi trường Backend (`backend/.env` → `Settings`)

Các biến kiểu liệt kê (`API_JWT_ALGORITHM`, `API_COOKIE_SAMESITE`, `API_JUDGE_BACKEND`, `API_JUDGE_OUTPUT_COMPARISON`) được kiểm tra nghiêm ngặt khi khởi tạo `Settings` và sẽ dừng tiến trình ngay lập tức (**fail-fast**) nếu nhận giá trị ngoài tập hợp hợp lệ.

### 1.1. Cơ sở dữ liệu & CORS

| Biến | Mặc định | Ràng buộc / Ý nghĩa |
| :--- | :--- | :--- |
| `SUPABASE_URL` | `""` | URL dự án Supabase (`https://<ref>.supabase.co`) |
| `SUPABASE_KEY` | `""` | Khóa `anon` / `publishable` của Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | `""` | Khóa bí mật `service_role` dùng riêng cho FastAPI vượt qua RLS |
| `ALLOWED_ORIGINS` | `"http://localhost:3000,http://127.0.0.1:3000"` | Danh sách origin CORS phân tách bằng dấu phẩy |
| `API_LOG_LEVEL` | `"INFO"` | Cấp độ ghi log Python (`DEBUG`, `INFO`, `WARNING`, `ERROR`) |

### 1.2. Xác thực, Cookie Phiên & Giới hạn Đăng nhập

| Biến | Mặc định | Ràng buộc / Ý nghĩa |
| :--- | :--- | :--- |
| `API_JWT_KEY` | `""` | Bí mật ký HMAC-SHA (`>= 32` ký tự; fallback đọc từ `JWT_SECRET_KEY`) |
| `API_JWT_ALGORITHM` | `"HS256"` | Chỉ chấp nhận `HS256`, `HS384`, `HS512` |
| `API_ACCESS_TOKEN_TTL_SECONDS` | `900` | Thời hạn sống của access token (15 phút) |
| `API_REFRESH_TOKEN_TTL_SECONDS` | `604800` | Thời hạn sống của refresh token (7 ngày) |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `10080` | Thời hạn hiệu lực phiên cookie (phút) |
| `API_COOKIE_SECURE` | `false` | Đặt `true` khi chạy sau HTTPS trên production |
| `API_COOKIE_SAMESITE` | `"lax"` | Chỉ chấp nhận `lax`, `strict`, `none` |
| `API_COOKIE_DOMAIN` | `None` | Tên miền gắn cookie (tùy chọn) |
| `API_TRUST_PROXY_HEADERS` | `false` | Tin cậy `X-Forwarded-For` từ reverse proxy khi tính IP rate-limit |
| `API_LOGIN_MAX_FAILURES` | `5` | Số lần đăng nhập sai tối đa trước khi khóa tạm |
| `API_LOGIN_LOCK_SECONDS` | `300` | Thời gian khóa đăng nhập tạm thời (giây) |
| `ALLOW_GUEST_LOGIN` | `false` | Cho phép hay chặn tạo phiên khách (`/authenticate/guests`) |
| `ADMIN_EMAIL` | `""` | Email tài khoản Admin đồng bộ tự động lúc khởi động |
| `ADMIN_PASSWORD` | `""` | Mật khẩu tài khoản Admin đồng bộ tự động lúc khởi động |
| `ADMIN_FULL_NAME` | `"OffByOne Admin"` | Tên hiển thị mặc định khi khởi tạo mới Admin |

### 1.3. Gmail API OAuth 2.0 & Email OTP

| Biến | Mặc định | Ràng buộc / Ý nghĩa |
| :--- | :--- | :--- |
| `ENABLE_EMAIL_OTP` | `false` (code) / `true` (`.env.example`) | Bật xác thực OTP 6 số khi đăng ký tài khoản mới |
| `GMAIL_CLIENT_ID` | `""` | OAuth 2.0 Client ID trên Google Cloud |
| `GMAIL_CLIENT_SECRET` | `""` | OAuth 2.0 Client Secret |
| `GMAIL_REFRESH_TOKEN` | `""` | Refresh token có quyền `gmail.send` |
| `GMAIL_SENDER_EMAIL` | `""` | Địa chỉ hộp thư Gmail gửi đi |
| `MAIL_FROM_NAME` | `"OffByOne AI"` | Tên người gửi hiển thị trong tiêu đề thư |
| `FRONTEND_URL` | `"https://offbyone-tutor.duckdns.org"` | Đường dẫn nút CTA trong Welcome Email |
| `GMAIL_TIMEOUT_SECONDS` | `15.0` | Timeout gọi HTTPS tới Google OAuth / Gmail REST API |
| `OTP_TTL_SECONDS` | `600` | Thời hạn hiệu lực của mã OTP 6 chữ số (10 phút) |
| `OTP_RESEND_COOLDOWN_SECONDS` | `60` | Khoảng chờ tối thiểu giữa 2 lần yêu cầu gửi lại OTP |

### 1.4. Điều phối LLM & Vector Embeddings

| Biến | Mặc định | Ràng buộc / Ý nghĩa |
| :--- | :--- | :--- |
| `LLM_BASE_URL` | `"http://localhost:11434/v1"` | Endpoint OpenAI-compatible của tuyến `fast` / mặc định |
| `LLM_API_KEY` | `"ollama"` | Khóa xác thực cho `LLM_BASE_URL` |
| `LLM_MODEL` | `"qwen2.5-coder:7b"` | Tên model mặc định khi không tách riêng `FAST_LLM_MODEL` |
| `FAST_LLM_MODEL`, `STRONG_LLM_MODEL` | `""` | Ghi đè tên model cho từng tuyến trên cùng provider |
| `USE_EXTERNAL_LLM` | `false` | Kích hoạt provider riêng cho tuyến `strong` |
| `EXTERNAL_LLM_BASE_URL` | `""` | Endpoint OpenAI-compatible của tuyến `strong` |
| `EXTERNAL_LLM_API_KEY` | `""` | Khóa xác thực cho tuyến `strong` |
| `EXTERNAL_LLM_MODEL` | `""` | Tên model suy luận mạnh (DAG, Quiz, Coding, OffByOne AI) |
| `EXTERNAL_LLM_TIMEOUT` | `180.0` | Timeout chờ sinh phản hồi tuyến `strong` (giây) |
| `EXTERNAL_LLM_FALLBACK_TO_OLLAMA` | `true` | Tự động chuyển về `LLM_*` nếu tuyến `strong` gặp sự cố |
| `TUTOR_LLM_TARGET` | `"strong"` | Tuyến model ưu tiên cho OffByOne AI (`strong` hoặc `fast`) |
| `EMBEDDING_BASE_URL` | Fallback sang `LLM_BASE_URL` | Endpoint dịch vụ sinh vector nhúng |
| `EMBEDDING_API_KEY` | `"ollama"` | Khóa xác thực dịch vụ nhúng |
| `EMBEDDING_MODEL` | `"bge-m3"` | Tên model nhúng (phải khớp số chiều `EMBEDDING_DIMENSIONS`) |
| `EMBEDDING_DIMENSIONS` | `1024` | Số chiều vector (khớp `vector(1024)` trong PostgreSQL) |
| `EMBEDDING_BATCH_SIZE` | `32` | Kích thước lô gửi yêu cầu embedding |
| `EMBEDDING_NUM_GPU` | `None` (tự ép `0` với Ollama) | Số lượng GPU cấp cho tiến trình embedding Ollama |

### 1.5. Code Judge Sandbox & Trích xuất PDF / OCR

| Biến | Mặc định | Ràng buộc / Ý nghĩa |
| :--- | :--- | :--- |
| `API_JUDGE_BACKEND` | `"auto"` | `auto` \| `bubblewrap` \| `process` |
| `API_JUDGE_TIME_LIMIT` | `2.0` | Giới hạn CPU time cho mỗi test case (giây) |
| `API_JUDGE_COMPILE_TIME_LIMIT` | `10.0` | Giới hạn thời gian biên dịch `gcc`/`g++` (giây) |
| `API_JUDGE_MEMORY` | `256` | Giới hạn bộ nhớ khi chạy mỗi test case (MB) |
| `API_JUDGE_COMPILE_MEMORY` | `512` | Giới hạn bộ nhớ của trình biên dịch (MB) |
| `API_JUDGE_CPUS` | `1.0` | Định mức lõi CPU |
| `API_JUDGE_PIDS` | `64` | Số tiến trình/luồng tối đa trong sandbox |
| `API_JUDGE_MAX_OUTPUT` | `1024` | Dung lượng stdout/stderr tối đa thu nhận (KB) |
| `API_JUDGE_MAX_SOURCE_BYTES` | `65536` | Độ dài tối đa của mã nguồn nộp lên (64 KB) |
| `API_JUDGE_MAX_TEST_CASES` | `100` | Số lượng test cases tối đa mỗi lần chấm |
| `API_JUDGE_MAX_INPUT_BYTES` | `1048576` | Dung lượng đầu vào tối đa (1 MB) |
| `API_JUDGE_OUTPUT_COMPARISON` | `"tokens"` | Chế độ so khớp kết quả (`tokens` hoặc `exact`) |
| `API_JUDGE_WORKERS` | `4` | Số luồng xử lý chấm bài tối đa |
| `API_OCR_MAX_FILE_MB` | `25` | Kích thước tối đa mỗi tệp PDF tải lên (MB) |
| `API_OCR_MAX_PAGES` | `500` | Số trang tối đa mỗi tệp PDF |
| `API_OCR_MIN_TEXT_CHARS` | `40` | Ngưỡng ký tự tối thiểu trên trang trước khi kích hoạt OCR |
| `API_OCR_LANGUAGE` | `"eng"` | Mã ngôn ngữ Tesseract OCR |
| `API_OCR_RENDER_SCALE` | `2.0` | Hệ số phóng trang khi dựng ảnh raster cho OCR |

---

## 2. Biến môi trường Frontend (`frontend/.env.local`)

Lưu ý: Các biến mang tiền tố `NEXT_PUBLIC_*` được Next.js nhúng tĩnh vào gói bundle tại thời điểm chạy `next build`.

| Biến | Mặc định | Ý nghĩa |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:8000` | Base URL của dịch vụ FastAPI |
| `NEXT_PUBLIC_USE_MOCK_DATA` | `false` | `false` để gọi API thật; `true` chỉ dùng dữ liệu tĩnh trong `frontend/mocks/` |
| `NEXT_PUBLIC_SUPABASE_URL` | `""` | URL dự án Supabase |
| `NEXT_PUBLIC_SUPABASE_KEY` | `""` | Khóa `anon` / `publishable` của Supabase |
| `NEXT_PUBLIC_FEEDBACK_URL` | Google Form mặc định | Ghi đè liên kết mở từ nút **Send Feedback** trên thanh Header |

---

## 3. Bản đồ Cấu trúc Gói Mã nguồn

```text
AI_CS_Tutor/
├── backend/
│   ├── main.py                          # Điểm vào Uvicorn xuất đối tượng FastAPI app
│   ├── modules/
│   │   ├── api/__main__.py              # Khởi tạo FastAPI, lifespan hooks, CORS, đăng ký routers
│   │   ├── authenticate/                # login, signup, logout, otp_store, admin_sync, security, deps
│   │   ├── common/                      # config (Settings), error, request, response, telemetry
│   │   ├── exercise/                    # evaluate, sandbox (bubblewrap/process), complexity (Big-O)
│   │   ├── gamification/                # GET /api/achievements
│   │   ├── judge/                       # Tuyến chấm mô phỏng tương thích ngược
│   │   ├── lecture/                     # groups, roadmap, roadmap_generator, ocr, tutor
│   │   ├── visualizer/                  # POST /api/visualizer/trace
│   │   ├── admin.py                     # API quản trị RBAC (/api/admin/*)
│   │   └── tutor.py                     # OffByOne AI Socratic Tutor (SSE + Hint Tokens)
│   ├── services/
│   │   ├── ai/                          # llm_client (Strong/Fast/Ollama), language_policy, client
│   │   ├── database/                    # DatabaseService facade & các mixin truy cập bảng
│   │   ├── document/                    # Trích xuất PDF PyMuPDF & Selective Tesseract OCR
│   │   ├── email/                       # Gửi thư OTP & Welcome qua Gmail REST API OAuth 2.0
│   │   ├── exercise/                    # Kiểm tra ràng buộc cú pháp/thư viện C++17
│   │   ├── gamification/                # Bảng XP theo độ khó (175/250/350) & 12 achievements
│   │   ├── rag/                         # document_gatekeeper (3 lớp), ingestion, roadmap_pipeline
│   │   └── visualizer/                  # Điều khiển container Docker GDB cpp_gdb_runner
│   ├── sandbox/cpp_tracer/              # Dockerfile, gdb_tracer.py, alloc_hook.c (LD_PRELOAD)
│   └── tests/                           # Unit tests, API tests & tests/manual/
├── frontend/
│   ├── app/                             # Next.js 16 App Router (/, /roadmap, /workspace, /profile, /admin)
│   ├── components/                      # Giao diện DAG, Workspace, OnboardingTour, PageSkeletons, Gamification
│   ├── services/                        # Lớp gọi HTTP/SSE thật tới Backend
│   ├── mocks/                           # Dữ liệu mẫu tách biệt hoàn toàn khỏi services/
│   └── middleware.ts                    # Bảo vệ tuyến /admin phía máy chủ Next.js
├── scripts/                             # Trình khởi chạy đa nền tảng & giao diện TUI (run.py, dev.py)
├── supabase/
│   ├── schema.sql                       # DDL hợp nhất 9 bảng + triggers + RPCs + RLS
│   └── migrations/                      # Các bản vá cột tăng thêm (003, 004)
├── docker-compose.yml                   # Điều phối cpp-tracer-builder, api, và web
└── .env.example                         # Mẫu biến môi trường Docker Compose cấp gốc
```
