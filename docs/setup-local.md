# Hướng dẫn Cài đặt & Chạy Local — OffByOne (`AI_CS_Tutor`)

> **Ngày cập nhật:** 2026-11-25 | **Nhánh Git:** `feat/full-stack-test`

---

## 1. Yêu cầu môi trường

* **Node.js:** v20+ và `npm` (cho `web/` — Next.js 16.4.6 / React 19.3.0).
* **Python:** 3.11+ hoặc 3.12+ (cho `api/` — FastAPI + Uvicorn).
* **Docker / WSL:** *Hiện chưa bắt buộc* trên nhánh `feat/full-stack-test` vì module `viz_sandbox/` / Docker OPT chưa được tích hợp vào nhánh này.

---

## 2. Cấu hình biến môi trường

### 2.1. Backend (`api/.env`)
Sao chép từ `api/.env.example` sang `api/.env` và điền giá trị thực tế:

| Biến môi trường | Bắt buộc | Ví dụ / Placeholder | Mô tả |
| :--- | :---: | :--- | :--- |
| `SUPABASE_URL` | Có | `<YOUR_SUPABASE_URL>` | URL dự án Supabase (`https://<ref>.supabase.co`) |
| `SUPABASE_KEY` | Có* | `<YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY>` | Key công khai Supabase (fallback nếu chưa đặt service role key) |
| `SUPABASE_SERVICE_ROLE_KEY` | Khuyến nghị | `<YOUR_SUPABASE_SERVICE_ROLE_KEY>` | Key đặc quyền server-side; **bắt buộc** sau khi khóa quyền `SELECT(password_hash)` trên Supabase |
| `JWT_SECRET_KEY` | Có | `<YOUR_RANDOM_JWT_SECRET>` | Khóa ký JWT HS256 cho `access_token` & `refresh_token` |
| `JWT_ALGORITHM` | Không | `HS256` | Thuật toán ký JWT (mặc định `HS256`) |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Không | `10080` | Cấu hình thời hạn (hiện `security.py` đặt cứng 15 phút cho access token và 7 ngày cho refresh token) |
| `GEMINI_API_KEY` | Không | `<YOUR_GEMINI_API_KEY>` | API key Google Gemini 1.5 Flash cho Socratic AI Tutor; nếu để trống sẽ tự fallback sang Socratic rule-based engine |
| `ALLOWED_ORIGINS` | Không | `http://localhost:3000,http://127.0.0.1:3000` | Danh sách origin được phép gọi CORS kèm `credentials: true` |

### 2.2. Frontend (`web/.env.local`)

| Biến môi trường | Bắt buộc | Ví dụ / Placeholder | Mô tả |
| :--- | :---: | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | Có | `http://localhost:8000` | Địa chỉ Backend FastAPI Gateway |
| `NEXT_PUBLIC_USE_MOCK_DATA` | Không | `false` | `false` = ưu tiên gọi API Backend |
| `NEXT_PUBLIC_SUPABASE_URL` | Có | `<YOUR_SUPABASE_URL>` | Dùng cho `web/middleware.ts` (`@supabase/ssr`) |
| `NEXT_PUBLIC_SUPABASE_KEY` | Có | `<YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY>` | Dùng cho `web/middleware.ts` (`@supabase/ssr`) |

---

## 3. Cài đặt dependencies

### 3.1. Backend (`api/`)
```powershell
cd api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

> **Lưu ý:** Đảm bảo gói `bcrypt` đã cài trong `api/.venv` (`pip install bcrypt`). Nếu chưa có, hệ thống tự fallback sang `PBKDF2-HMAC-SHA256` (600.000 vòng).

### 3.2. Frontend (`web/`)
```powershell
cd web
npm install
```

---

## 4. Khởi chạy hệ thống local

Mở **2 terminal** tại thư mục gốc `AI_CS_Tutor/`:

**Terminal 1 — Backend FastAPI (cổng `8000`):**
```powershell
npm run api
# Hoặc: python scripts/run.py api
# Hoặc thủ công: cd api && .\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```
Kiểm tra nhanh: mở `http://127.0.0.1:8000/health` hoặc Swagger UI tại `http://127.0.0.1:8000/docs`.

**Terminal 2 — Frontend Next.js (cổng `3000`):**
```powershell
npm run web
# Hoặc: npm run dev:web
# Hoặc: python scripts/run.py web
```
Mở trình duyệt tại `http://localhost:3000`.

### Các lệnh tiện ích khác
```powershell
# Kiểm tra TypeScript toàn bộ web/
cd web && npm run typecheck

# Kiểm tra & xuất snapshot Supabase (ẩn password_hash)
cd web && npm run db:inspect

# Di trú mật khẩu legacy trên Supabase (chạy thử trước với --dry-run)
api\.venv\Scripts\python.exe api/scripts/migrate_demo_hashes.py --dry-run
api\.venv\Scripts\python.exe api/scripts/migrate_demo_hashes.py
```

---

## 5. Xử lý nhanh các lỗi thường gặp

### 5.1. Xung đột cổng `8000` (hoặc gọi `/api/auth/login` bị `404 Not Found`)
Một tiến trình Uvicorn/Python khác có thể đang chiếm cổng `8000`:
```powershell
# Tìm PID đang giữ cổng 8000
netstat -ano | findstr :8000

# Dừng tiến trình chiếm cổng (thay <PID>)
taskkill /PID <PID> /F
```
Sau đó chạy lại `npm run api`.

### 5.2. Lỗi `ChunkLoadError` hoặc lỗi cache Turbopack / `.next`
Xảy ra khi trình duyệt giữ chunk hash cũ sau khi chuyển nhánh hoặc sửa nhiều file:
1. Nhấn **`Ctrl + Shift + R`** (hoặc **`Ctrl + F5`**) trên trình duyệt.
2. Nếu vẫn lỗi, dừng `npm run web`, xóa thư mục `.next` và khởi chạy lại:
```powershell
Remove-Item -Recurse -Force web\.next
npm run web
```

### 5.3. Nạp Monaco Editor cục bộ (offline) & CSP
* `web/app/workspace/page.tsx` đã cấu hình `loader.config({ paths: { vs: "/monaco/vs" } })` để nạp Monaco Editor trực tiếp từ `web/public/monaco/vs` (không cần `cdn.jsdelivr.net`), đồng thời `web/next.config.ts` đã bật `worker-src 'self' blob:`.
* Nếu sau khi clone mới hoặc nâng cấp `monaco-editor` mà thư mục `web/public/monaco/vs` bị thiếu/lệch phiên bản, đồng bộ lại bằng lệnh:
```powershell
Copy-Item -Recurse -Force web\node_modules\monaco-editor\min\vs web\public\monaco\vs
```
