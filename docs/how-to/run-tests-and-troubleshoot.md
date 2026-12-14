# How-to: Chạy bộ Kiểm thử (Test/Lint) & Xử lý lỗi vận hành thường gặp

> **Diátaxis Quadrant:** `How-to Guide` *(Task-oriented · Công thức kiểm tra chất lượng mã nguồn & gỡ lỗi nhanh)*

---

## 1. Kiểm thử & Linting cho Backend (`backend/`)

Luôn kích hoạt môi trường ảo `backend/.venv` trước khi chạy.

### Trên Linux / WSL / Docker (đầy đủ `bubblewrap`, `g++`, Docker GDB)

```bash
cd backend
source .venv/bin/activate
pytest
ruff check .
ruff format --check .
```

### Trên Windows PowerShell (bỏ qua các test đòi hỏi Linux `bubblewrap` hoặc Docker GDB)

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q `
  --ignore=tests/manual `
  --ignore=tests/module/evaluate_test.py `
  --ignore=tests/api/evaluate_api_test.py `
  --ignore=tests/visualizer_test.py
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m ruff format --check .
```

> **Quy ước script thử nghiệm thủ công:** Đặt mọi script benchmark/thử nghiệm rời tại `backend/tests/manual/` (kết quả xuất vào `backend/tests/manual/.outputs/`).

---

## 2. Kiểm tra TypeScript, Lint & Build cho Frontend (`frontend/`)

```bash
cd frontend
npm run typecheck
npm run lint
npm run build
```

---

## 3. Xử lý nhanh các lỗi vận hành thường gặp

### Lỗi `API_JWT_KEY is not configured` khi đăng nhập / đăng ký
- **Nguyên nhân:** `API_JWT_KEY` trong `backend/.env` đang để trống hoặc ngắn hơn 32 ký tự.
- **Cách xử lý:** Sinh khóa mới bằng `python -c "import secrets; print(secrets.token_hex(32))"`, dán vào `API_JWT_KEY=` trong `backend/.env` và khởi động lại Backend.

### Lỗi `503 Database service is currently unavailable`
- **Nguyên nhân:** Thiếu `SUPABASE_URL` / `SUPABASE_KEY` / `SUPABASE_SERVICE_ROLE_KEY` hoặc chưa khởi tạo bảng trên Supabase.
- **Cách xử lý:** Kiểm tra lại 3 khóa trong `backend/.env` và chạy [`supabase/schema.sql`](../../supabase/schema.sql) kèm các file trong [`supabase/migrations/`](../../supabase/migrations/) trên Supabase SQL Editor.

### Nút `Run` / `Submit` trong bài Coding trả về `503` trên Windows
- **Nguyên nhân:** `API_JUDGE_BACKEND` đang để `bubblewrap` hoặc `auto` (chế độ `auto` tự đóng fail-closed khi máy không có `bwrap` của Linux).
- **Cách xử lý:** Đổi `API_JUDGE_BACKEND=process` trong `backend/.env` khi phát triển trên Windows (và đảm bảo `g++` đã có trong `PATH`), hoặc chạy Backend bên trong Docker.

### Tải file PDF lên nhận lỗi `422 Unprocessable Entity`
- **Nguyên nhân 1 (Academic Gatekeeper từ chối):** File tải lên là giấy tờ cá nhân/hành chính (CV, bảng điểm, chứng chỉ, hóa đơn), không phải tài liệu học tập, hoặc có dưới 300 ký tự chữ sạch.
- **Nguyên nhân 2 (File scan ảnh thiếu OCR):** PDF chỉ chứa ảnh chụp trang sách nhưng hệ thống chưa cài `tesseract-ocr` (`tesseract-ocr-eng`).
- **Cách xử lý:** Tải lên slide bài giảng / đề cương môn học có nội dung học thuật rõ ràng; cài thêm `tesseract-ocr` nếu dùng tài liệu scan.

### Lỗi xung đột cổng `8000` khi chạy lại Backend trên Windows
- **Cách xử lý:**
  ```powershell
  netstat -ano | findstr :8000
  taskkill /PID <PID_DANG_CHIEM_CONG> /F
  npm run backend
  ```

### Giao diện dính `ChunkLoadError` hoặc thiếu tài nguyên Monaco Editor offline
- **Xóa cache `.next` bị cũ:**
  ```powershell
  Remove-Item -Recurse -Force frontend\.next
  npm run frontend
  ```
- **Đồng bộ lại thư mục Monaco tĩnh (nếu chạy mạng nội bộ hạn chế CDN):**
  ```powershell
  Copy-Item -Recurse -Force frontend\node_modules\monaco-editor\min\vs frontend\public\monaco\vs
  ```
