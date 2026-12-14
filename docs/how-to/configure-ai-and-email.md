# How-to: Cấu hình AI Providers, Gmail OAuth 2.0 OTP & Tài khoản Admin

> **Diátaxis Quadrant:** `How-to Guide` *(Task-oriented · Các công thức cấu hình tích hợp bên ngoài)*

Tài liệu này hướng dẫn cách thực hiện 4 tác vụ cấu hình phổ biến trong `backend/.env` và `frontend/` mà không cần sửa logic mã nguồn.

> **Quy tắc an toàn:** Chỉ thêm hoặc cập nhật đúng các khóa cần đổi trong `backend/.env` / `frontend/.env.local`; không xóa các khóa hiện có khác.

---

## 1. Chuyển đổi sang AI nội bộ (Local Ollama — tối ưu cho GPU 6 GB VRAM)

Khi muốn chạy hoàn toàn offline hoặc tiết kiệm quota API đám mây trên máy có GPU ~6 GB VRAM:

1. Cài đặt [Ollama](https://ollama.com/) và tải 2 model chuẩn của dự án:
   ```bash
   ollama pull qwen2.5-coder:7b
   ollama pull bge-m3
   ```
2. Cập nhật nhóm biến LLM & Embedding trong `backend/.env`:
   ```env
   USE_EXTERNAL_LLM=false

   LLM_BASE_URL=http://localhost:11434/v1
   LLM_API_KEY=ollama
   LLM_MODEL=qwen2.5-coder:7b

   EMBEDDING_BASE_URL=http://localhost:11434/v1
   EMBEDDING_API_KEY=ollama
   EMBEDDING_MODEL=bge-m3
   EMBEDDING_DIMENSIONS=1024
   ```
   *(Nếu `api` chạy trong Docker còn Ollama chạy trên máy host, đổi `localhost` thành `host.docker.internal`).*
3. Khởi động lại Backend. Hệ thống sẽ tự động nhận diện host nội bộ, khóa tuần tự các lời gọi LLM trên GPU và ép `bge-m3` chạy trên CPU (`num_gpu: 0`) để không đẩy model sinh văn bản ra khỏi VRAM.

---

## 2. Kết hợp Hybrid Routing (Strong Cloud LLM + Fast/CPU Provider)

Khi muốn dùng một model lớn (OpenRouter, DeepSeek, Groq, hoặc máy chủ 27B/70B) cho các tác vụ suy luận sâu (**Tier-1 DAG**, **Quiz**, **C++17 Coding**, **OffByOne AI**) trong khi giữ model nhẹ cho kiểm duyệt nhanh (Gatekeeper L3) và embedding `1024` chiều:

1. Mở `backend/.env` và bật `USE_EXTERNAL_LLM=true`:
   ```env
   USE_EXTERNAL_LLM=true
   EXTERNAL_LLM_BASE_URL=https://openrouter.ai/api/v1
   EXTERNAL_LLM_API_KEY=<api_key_model_manh>
   EXTERNAL_LLM_MODEL=<ten_model_manh>
   EXTERNAL_LLM_TIMEOUT=180
   EXTERNAL_LLM_FALLBACK_TO_OLLAMA=true
   TUTOR_LLM_TARGET=strong
   ```
2. Giữ nguyên `LLM_*` (cho nhánh `fast`) và `EMBEDDING_*` (bắt buộc giữ nguyên model xuất vector `1024` chiều để khớp cột `vector(1024)` trong Supabase).
3. Khởi động lại Backend và kiểm tra trạng thái nhận diện tại `/api/admin/ai-status` (với tài khoản Admin).

---

## 3. Bật gửi mã OTP 6 số & Welcome Email qua Gmail API (OAuth 2.0 HTTPS)

OffByOne gửi email xác thực đăng ký, khôi phục mật khẩu (OTP 6 số, hiệu lực 10 phút) và thư chào mừng qua **Gmail REST API (`HTTPS :443`)**, không dùng cổng SMTP truyền thống (tránh bị VPS chặn cổng `587`/`465`).

1. Trên [Google Cloud Console](https://console.cloud.google.com/):
   - Bật **Gmail API** cho project của bạn.
   - Tạo **OAuth 2.0 Client ID** (loại *Web application*), thêm `https://developers.google.com/oauthplayground` vào *Authorized redirect URIs*.
2. Mở [OAuth 2.0 Playground](https://developers.google.com/oauthplayground):
   - Bấm biểu tượng bánh răng góc phải → tích *Use your own OAuth credentials* → nhập `Client ID` và `Client Secret`.
   - Chọn scope `https://www.googleapis.com/auth/gmail.send` → bấm **Authorize APIs** bằng tài khoản Gmail gửi thư → bấm **Exchange authorization code for tokens** để lấy `Refresh token`.
3. Điền đủ 6 biến vào `backend/.env`:
   ```env
   ENABLE_EMAIL_OTP=true
   GMAIL_CLIENT_ID=<client_id>.apps.googleusercontent.com
   GMAIL_CLIENT_SECRET=<client_secret>
   GMAIL_REFRESH_TOKEN=<refresh_token>
   GMAIL_SENDER_EMAIL=<dia_chi_gmail_gui_thu>
   MAIL_FROM_NAME=OffByOne AI
   FRONTEND_URL=https://offbyone-tutor.duckdns.org
   ```
4. Khởi động lại Backend. *(Khi cần demo gấp không phụ thuộc mạng ngoài, đặt `ENABLE_EMAIL_OTP=false` để cho phép kích hoạt tài khoản ngay khi đăng ký).*

---

## 4. Đồng bộ tự động tài khoản Admin khi khởi động

Để tạo mới hoặc cập nhật email/mật khẩu tài khoản quản trị (`/admin`) mà không cần sửa tay trong bảng `public.users`:

1. Khai báo trong `backend/.env`:
   ```env
   ADMIN_EMAIL=admin@yourdomain.com
   ADMIN_PASSWORD=<mat_khau_manh>
   ADMIN_FULL_NAME=OffByOne Admin
   ```
2. Khởi động lại Backend. Hàm `sync_admin_account()` trong lifespan của FastAPI sẽ tự động tìm tài khoản Admin hiện có (hoặc tạo mới nếu chưa tồn tại), cập nhật mật khẩu băm `bcrypt` mới, gán `role = "admin"` và kích hoạt sẵn trạng thái xác thực.

---

## 5. Đổi đường dẫn Google Form của nút "Send Feedback"

Mục **Send Feedback** trong menu người dùng đọc URL từ [`frontend/components/user-profile-menu.tsx`](../../frontend/components/user-profile-menu.tsx):

- **Cách 1 (sửa mặc định dùng chung cho cả local và Docker):** Cập nhật hằng số chuỗi dự phòng trong `FEEDBACK_FORM_URL` tại `frontend/components/user-profile-menu.tsx` rồi build/chạy lại `frontend`.
- **Cách 2 (qua biến môi trường local):** Đặt `NEXT_PUBLIC_FEEDBACK_URL=https://docs.google.com/forms/...` trong `frontend/.env.local` và khởi động lại `npm run frontend`.
