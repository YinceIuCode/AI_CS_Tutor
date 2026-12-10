# Local Setup Guide — OffByOne (`AI_CS_Tutor`)

## 1. Yêu cầu môi trường

- **Python:** `>= 3.12` (Backend FastAPI + Uvicorn, luôn chạy qua `api/.venv`).
- **Node.js:** `>= 20` và `npm` (Frontend Next.js 16 / React 19).
- **Tài khoản Supabase (miễn phí):** Dùng để tạo database PostgreSQL + `pgvector`.
- **Nguồn AI (chọn 1 trong 2):**
  - **Cloud (nhẹ máy):** API Key miễn phí từ [NVIDIA NIM](https://build.nvidia.com/) hoặc một endpoint OpenAI-compatible.
  - **Local (cần GPU ~6 GB VRAM):** [Ollama](https://ollama.com/) với model `qwen2.5-coder:7b` (GPU) và `bge-m3` (CPU).
- **Docker Desktop (tùy chọn, cần cho nút Visualize):** Build & chạy container `offbyone-cpp-tracer` (GDB memory tracer cho C++).
- **Tùy chọn trên Linux/WSL cho Judge & OCR:** `bubblewrap`, `util-linux` (`taskset`), `gcc`/`g++`, `tesseract-ocr` (`tesseract-ocr-eng`). *(Trên Windows local có thể dùng `API_JUDGE_BACKEND=process` để dev/test).*

---

## 2. Tạo Database trên Supabase (Chỉ cần 1 file SQL)

1. Đăng nhập [Supabase](https://supabase.com) → chọn **New project**.
2. Vào mục **SQL Editor** ở thanh bên trái → bấm **New query**.
3. Mở file [`supabase/schema.sql`](../supabase/schema.sql), copy toàn bộ nội dung dán vào SQL Editor rồi bấm **Run**.
   - Script này tự động bật `pgcrypto` + `vector`, tạo đủ **9 bảng** theo đúng thứ tự khóa ngoại, thêm trigger `updated_at`, tạo 2 hàm RPC vector search (`match_group_chunks`, `match_reusable_syllabus_group`) và cấu hình RLS bảo mật.
4. Vào **Project Settings → API** (hoặc **API Keys**) để lấy 3 giá trị:
   - **Project URL** (`https://<project-ref>.supabase.co`) → dùng cho `SUPABASE_URL` và `NEXT_PUBLIC_SUPABASE_URL`.
   - **anon / publishable key** → dùng cho `SUPABASE_KEY` và `NEXT_PUBLIC_SUPABASE_KEY`.
   - **service_role / secret key** → chỉ dùng cho `SUPABASE_SERVICE_ROLE_KEY` ở backend `api/.env` (**tuyệt đối không** đưa vào `web/`).

---

## 3. Cấu hình biến môi trường

### 3.1. Tạo khóa `API_JWT_KEY` (tự sinh tại máy)

`API_JWT_KEY` **không phải** key lấy từ trang web nào bên ngoài — đây chỉ là một chuỗi bí mật ngẫu nhiên (tối thiểu 32 ký tự) dùng để backend tự ký JWT đăng nhập. Chạy lệnh Python sau để sinh nhanh một chuỗi hợp lệ trên mọi hệ điều hành:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

*(Trên Linux/macOS có thể dùng `openssl rand -hex 32`.)*

### 3.2. Backend (`api/.env`)

Sao chép `api/.env.example` sang `api/.env` (**không** ghi đè key đang có):

| Nhóm | Biến môi trường | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| **Supabase** | `SUPABASE_URL`, `SUPABASE_KEY` | Có | Project URL và anon/publishable key từ bước 2 |
| **Supabase** | `SUPABASE_SERVICE_ROLE_KEY` | Khuyến nghị | Secret key cho backend vượt qua RLS và bảo vệ cột `password_hash` |
| **Auth** | `API_JWT_KEY` | Có | Chuỗi bí mật `>= 32` ký tự tự tạo bằng Python ở mục 3.1 |
| **CORS** | `ALLOWED_ORIGINS` | Không | Mặc định `http://localhost:3000,http://127.0.0.1:3000` |
| **Fast LLM** | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Có (AI) | NVIDIA NIM (`https://integrate.api.nvidia.com/v1`) hoặc Ollama local (`http://localhost:11434/v1`, `LLM_API_KEY=ollama`, `LLM_MODEL=qwen2.5-coder:7b`) |
| **Embedding** | `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS` | Có (RAG) | Vector `1024` chiều (NVIDIA NIM `nvidia/nemotron-3.5-embed-1b` hoặc Ollama `bge-m3`) |
| **Strong LLM** | `USE_EXTERNAL_LLM`, `EXTERNAL_LLM_BASE_URL`, `EXTERNAL_LLM_API_KEY`, `EXTERNAL_LLM_MODEL`, `TUTOR_LLM_TARGET` | Không | Model mạnh cho Roadmap DAG, Coding & OffByOne AI; bật `EXTERNAL_LLM_FALLBACK_TO_OLLAMA=true` để tự fallback |
| **Judge** | `API_JUDGE_BACKEND` | Không | `process` (nên đặt khi chạy dev trên Windows local) \| `bubblewrap` (Linux/Docker production) \| `auto` |
| **OCR** | `API_OCR_MAX_FILE_MB`, `API_OCR_MIN_TEXT_CHARS`, `API_OCR_LANGUAGE` | Không | Mặc định `25` MB, ngưỡng OCR `40` ký tự, ngôn ngữ `eng` |

### 3.3. Frontend (`web/.env.local`)

Sao chép `web/.env.example` sang `web/.env.local`:

| Biến môi trường | Bắt buộc | Giá trị mẫu | Mô tả |
| :--- | :---: | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | Có | `http://127.0.0.1:8000` | Địa chỉ Backend FastAPI |
| `NEXT_PUBLIC_USE_MOCK_DATA` | Không | `false` | `false` để kết nối API & Supabase thật |
| `NEXT_PUBLIC_SUPABASE_URL` | Có | `https://<ref>.supabase.co` | Project URL (cùng giá trị `SUPABASE_URL`) |
| `NEXT_PUBLIC_SUPABASE_KEY` | Có | `<anon_or_publishable_key>` | Anon/publishable key (tuyệt đối không dùng `service_role`) |

---

## 4. Cài đặt Dependencies & Build phụ trợ

### 4.1. Backend (`api/`)

**Windows PowerShell:**
```powershell
cd api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install -e ".[dev]"
Copy-Item .env.example .env
```

**Linux / macOS:**
```bash
cd api
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
pip install -e ".[dev]"
cp .env.example .env
```

### 4.2. Frontend (`web/`)

**Windows PowerShell:**
```powershell
cd web
npm install
Copy-Item .env.example .env.local
```

**Linux / macOS:**
```bash
cd web
npm install
cp .env.example .env.local
```

### 4.3. Docker GDB Visualizer (`offbyone-cpp-tracer`, tùy chọn)

Cần thiết nếu dùng nút **Visualize** trong màn hình Coding (yêu cầu Docker Desktop đang chạy):

```powershell
docker build -t offbyone-cpp-tracer api/sandbox/cpp_tracer
```

Backend sẽ tự gọi container này với cấu hình cô lập (`--network none --memory=256m --cpus=1 --cap-drop=ALL`, timeout `12s`).

---

## 5. Khởi chạy hệ thống Local

Mở **2 terminal** tại thư mục gốc `AI_CS_Tutor/`:

**Terminal 1 — Backend FastAPI (cổng `8000`):**

```powershell
npm run api
# Hoặc từ api/: .\.venv\Scripts\python.exe -m uvicorn modules.api.__main__:app --reload --host 127.0.0.1 --port 8000
```

Kiểm tra nhanh: `http://127.0.0.1:8000/health` và Swagger UI tại `http://127.0.0.1:8000/docs`.

**Terminal 2 — Frontend Next.js (cổng `3000`):**

```powershell
npm run web
# Hoặc từ web/: npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.

---

## 6. Kiểm thử & Linting

```powershell
# Backend tests (từ api/ với .venv)
cd api
.\.venv\Scripts\python.exe -m pytest -q
# Trên Windows local (bỏ qua các file cần Linux bwrap/g++ hoặc Docker GDB):
.\.venv\Scripts\python.exe -m pytest -q --ignore=tests/manual --ignore=tests/module/evaluate_test.py --ignore=tests/api/evaluate_api_test.py --ignore=tests/visualizer_test.py
ruff check .

# Frontend TypeScript check
cd web
npx tsc --noEmit
```

---

## 7. Xử lý nhanh các lỗi thường gặp

- **`API_JWT_KEY is not configured`:** Bạn chưa điền `API_JWT_KEY` trong `api/.env`. Chạy `python -c "import secrets; print(secrets.token_hex(32))"` và dán vào `api/.env`.
- **`503 Database service is currently unavailable`:** Kiểm tra lại `SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` và đảm bảo đã chạy [`supabase/schema.sql`](../supabase/schema.sql) trên Supabase SQL Editor.
- **Xung đột cổng `8000`:** Chạy `netstat -ano | findstr :8000`, sau đó `taskkill /PID <PID> /F` và khởi chạy lại `npm run api`.
- **`ChunkLoadError` / cache `.next`:** Nhấn `Ctrl + Shift + R`; nếu vẫn lỗi, chạy `Remove-Item -Recurse -Force web\.next` rồi `npm install` và `npm run web`.
- **Monaco Editor offline (`web/public/monaco/vs`):** Nếu thiếu sau khi clone/cài mới, đồng bộ bằng:
  ```powershell
  Copy-Item -Recurse -Force web\node_modules\monaco-editor\min\vs web\public\monaco\vs
  ```
- **Judge trả `503` trên Windows:** Đặt `API_JUDGE_BACKEND=process` trong `api/.env` (chỉ dùng cho dev/test local).
- **PDF upload trả `422`:** File là PDF scan nhưng máy chưa cài `tesseract-ocr` / `tesseract-ocr-eng`.
