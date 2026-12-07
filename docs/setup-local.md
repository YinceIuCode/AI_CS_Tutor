# Local Setup Guide — OffByOne (`AI_CS_Tutor`)

> Hướng dẫn cài đặt và vận hành môi trường local cho Backend (`api/`), Frontend (`web/`), Supabase và Docker GDB Visualizer.

---

## 1. Yêu cầu môi trường

- **Python:** `>= 3.12` (Backend FastAPI + Uvicorn, luôn chạy qua `api/.venv`).
- **Node.js:** `>= 20` và `npm` (Frontend Next.js 16 / React 19).
- **Supabase:** Dự án PostgreSQL + `pgvector` (khởi tạo từ [database-schema.md](database-schema.md)).
- **Docker Desktop (tùy chọn, bắt buộc cho GDB Visualizer):** Dùng để build & chạy container `offbyone-cpp-tracer` (C++ step-by-step memory tracer).
- **Tùy chọn trên Linux/WSL cho Judge & OCR:** `bubblewrap`, `util-linux` (`taskset`), `gcc`/`g++`, `tesseract-ocr` (`tesseract-ocr-eng`).
- **Tùy chọn chạy AI Local:** Ollama (`qwen2.5-coder:7b` trên GPU, `bge-m3` trên CPU) nếu không dùng NVIDIA NIM / External OpenAI-compatible LLM.

---

## 2. Cấu hình biến môi trường

### 2.1. Backend (`api/.env`)

Sao chép `api/.env.example` sang `api/.env` (không ghi đè key đang có):

| Nhóm | Biến môi trường | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| **Supabase** | `SUPABASE_URL`, `SUPABASE_KEY` | Có | URL và API key dự án Supabase |
| **Supabase** | `SUPABASE_SERVICE_ROLE_KEY` | Khuyến nghị | Key server-side cho auth & admin khi bật RLS / revoke `password_hash` |
| **Auth** | `API_JWT_KEY` (hoặc `JWT_SECRET_KEY`) | Có | Khóa ký JWT HS256 tối thiểu 32 ký tự (`openssl rand -hex 32`) |
| **CORS** | `ALLOWED_ORIGINS` | Không | Mặc định `http://localhost:3000,http://127.0.0.1:3000` |
| **Fast LLM** | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Có (AI) | Mặc định NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`) hoặc Ollama local (`qwen2.5-coder:7b`) |
| **Embedding** | `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS` | Có (RAG) | Vector `1024` chiều (`nvidia/nemotron-3.5-embed-1b` hoặc Ollama `bge-m3`) |
| **Strong LLM** | `USE_EXTERNAL_LLM`, `EXTERNAL_LLM_BASE_URL`, `EXTERNAL_LLM_API_KEY`, `EXTERNAL_LLM_MODEL`, `TUTOR_LLM_TARGET` | Không | Model mạnh cho Roadmap DAG, Coding & Zero Chat; bật `EXTERNAL_LLM_FALLBACK_TO_OLLAMA=true` để tự fallback |
| **Judge** | `API_JUDGE_BACKEND` | Không | `auto` \| `bubblewrap` (production) \| `process` (chỉ dùng dev/test local trên Windows) |
| **OCR** | `API_OCR_MAX_FILE_MB`, `API_OCR_MIN_TEXT_CHARS`, `API_OCR_LANGUAGE` | Không | Mặc định `25` MB, ngưỡng OCR `40` ký tự, ngôn ngữ `eng` |

### 2.2. Frontend (`web/.env.local`)

Sao chép `web/.env.example` sang `web/.env.local`:

| Biến môi trường | Bắt buộc | Giá trị mẫu | Mô tả |
| :--- | :---: | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | Có | `http://127.0.0.1:8000` | Địa chỉ Backend FastAPI |
| `NEXT_PUBLIC_USE_MOCK_DATA` | Không | `false` | `false` để gọi API thật |
| `NEXT_PUBLIC_SUPABASE_URL` | Có | `https://<ref>.supabase.co` | Dùng cho `web/middleware.ts` (`@supabase/ssr`) |
| `NEXT_PUBLIC_SUPABASE_KEY` | Có | `<anon_key>` | Dùng cho `web/middleware.ts` (`@supabase/ssr`) |

---

## 3. Cài đặt Dependencies

### 3.1. Backend (`api/`)

```powershell
cd api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
# Hoặc: pip install -r requirements.txt
```

*(Linux/macOS: kích hoạt bằng `source .venv/bin/activate`.)*

### 3.2. Frontend (`web/`)

```powershell
cd web
npm install
```

### 3.3. Supabase Database

- **Database mới (trống):** chạy [api/services/database/schema.sql](../api/services/database/schema.sql) và [supabase/migrations/002_add_user_policy_columns.sql](../supabase/migrations/002_add_user_policy_columns.sql) trên Supabase SQL Editor.
- Xem chi tiết quy trình migration, RLS và bảng dữ liệu tại [database-schema.md](database-schema.md).

### 3.4. Docker GDB Visualizer (`offbyone-cpp-tracer`)

Cần thiết cho nút **Visualize** trong màn hình Coding:

```powershell
docker build -t offbyone-cpp-tracer api/sandbox/cpp_tracer
```

Backend sẽ tự gọi container này với cấu hình cô lập (`--network none --memory=256m --cpus=1 --cap-drop=ALL`, timeout `12s`).

### 3.5. Docker Backend (tùy chọn — Production / Linux Sandbox)

```bash
cd api
docker build -t offbyone-api .
docker run --rm -p 8000:8000 --env-file .env \
  --security-opt seccomp=unconfined \
  offbyone-api
```

---

## 4. Khởi chạy hệ thống Local

Mở **2 terminal** tại thư mục gốc `AI_CS_Tutor/`:

**Terminal 1 — Backend FastAPI (cổng `8000`):**

```powershell
npm run api
# Hoặc: cd api; .\.venv\Scripts\python.exe -m uvicorn modules.api.__main__:app --reload --host 127.0.0.1 --port 8000
```

Kiểm tra nhanh: `http://127.0.0.1:8000/health` và Swagger UI tại `http://127.0.0.1:8000/docs`.

**Terminal 2 — Frontend Next.js (cổng `3000`):**

```powershell
npm run web
# Hoặc: cd web; npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.

---

## 5. Kiểm thử & Linting

```powershell
# Backend tests (từ api/ với .venv)
cd api
.\.venv\Scripts\python.exe -m pytest -q
# Trên Windows local (bỏ qua 3 file cần Linux bwrap/g++ hoặc Docker GDB):
.\.venv\Scripts\python.exe -m pytest -q --ignore=tests/manual --ignore=tests/module/evaluate_test.py --ignore=tests/api/evaluate_api_test.py --ignore=tests/visualizer_test.py
ruff check .

# Frontend TypeScript check
cd web
npx tsc --noEmit
```

---

## 6. Xử lý nhanh các lỗi thường gặp

- **Xung đột cổng `8000`:** Chạy `netstat -ano | findstr :8000`, sau đó `taskkill /PID <PID> /F` và khởi chạy lại `npm run api`.
- **`ChunkLoadError` / cache `.next`:** Nhấn `Ctrl + Shift + R`; nếu vẫn lỗi, chạy `Remove-Item -Recurse -Force web\.next` rồi `npm run web`.
- **Monaco Editor offline (`web/public/monaco/vs`):** Nếu thiếu sau khi clone/cài mới, đồng bộ bằng:
  ```powershell
  Copy-Item -Recurse -Force web\node_modules\monaco-editor\min\vs web\public\monaco\vs
  ```
- **Judge trả `503` trên Windows:** Đặt `API_JUDGE_BACKEND=process` trong `api/.env` (chỉ dùng cho dev/test local).
- **PDF upload trả `422`:** File là PDF scan nhưng máy chưa cài `tesseract-ocr` / `tesseract-ocr-eng`.
