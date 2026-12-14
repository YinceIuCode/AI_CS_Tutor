# Tutorial: Chạy thử OffByOne lần đầu và tạo lộ trình học đầu tiên

> **Diátaxis Quadrant:** `Tutorial` *(Learning-oriented · Thực hành từng bước cho người mới bắt đầu)*

Trong bài hướng dẫn này, bạn sẽ tự tay khởi chạy toàn bộ hệ thống **OffByOne (`AI_CS_Tutor`)** trên máy cá nhân, đăng ký tài khoản đầu tiên, tải lên một file PDF đề cương/bài giảng mẫu và mở khóa bài học đầu tiên trên cây kỹ năng (**Skill Tree**).

Để bài thực hành đi thẳng tới kết quả chắc chắn, chúng ta sẽ đi theo **một lộ trình duy nhất**: sử dụng **Supabase** miễn phí cho cơ sở dữ liệu, **NVIDIA NIM** (Cloud API miễn phí, không cần GPU rời) cho AI, và tắt xác thực OTP email ở môi trường local.

---

## Những gì bạn cần chuẩn bị trước khi bắt đầu

Hãy kiểm tra máy của bạn đã cài sẵn 3 công cụ sau:

1. **Python `3.12+`:** Kiểm tra bằng `python --version` (hoặc `python3 --version`).
2. **Node.js `20+` & `npm`:** Kiểm tra bằng `node --version`.
3. **Git:** Kiểm tra bằng `git --version`.
4. Một tài khoản miễn phí trên **[Supabase](https://supabase.com)** và một API Key miễn phí trên **[NVIDIA NIM](https://build.nvidia.com/)**.

---

## Bước 1 — Tải mã nguồn về máy

Mở terminal tại thư mục làm việc của bạn và chạy:

```bash
git clone https://github.com/YinceIuCode/AI_CS_Tutor.git
cd AI_CS_Tutor
```

---

## Bước 2 — Khởi tạo cơ sở dữ liệu trên Supabase

1. Đăng nhập vào [Supabase Dashboard](https://supabase.com/dashboard) và bấm **New project** để tạo một project mới.
2. Sau khi project khởi tạo xong, mở mục **SQL Editor** ở thanh menu bên trái → bấm **New query**.
3. Mở file [`supabase/schema.sql`](../../supabase/schema.sql) trong mã nguồn vừa tải, copy **toàn bộ nội dung**, dán vào ô truy vấn trên Supabase rồi bấm **Run**.
4. Chạy tiếp nội dung của các file trong [`supabase/migrations/`](../../supabase/migrations/) (`003_add_user_hint_tokens.sql` và `004_add_user_onboarding_columns.sql`) trong **SQL Editor** để bổ sung cột ví `hint_tokens` và cờ hướng dẫn người mới.
5. Chuyển sang **Project Settings → API** và giữ tab này mở để copy 3 thông số ở bước tiếp theo:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **anon / publishable key**
   - **service_role / secret key**

> **Điểm kiểm tra:** Trong mục **Table Editor** trên Supabase, bạn sẽ thấy đủ **9 bảng** (`users`, `course_groups`, `knowledge_documents`, `document_chunks`, `roadmap_nodes`, `tasks`, `user_progress`, `code_submissions`, `user_achievements`).

---

## Bước 3 — Cài đặt và cấu hình Backend (`backend/`)

### 3.1. Tạo môi trường ảo Python và cài thư viện

*Trên Windows PowerShell:*
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

*Trên Linux / macOS:*
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
cp .env.example .env
```

### 3.2. Sinh khóa bí mật `API_JWT_KEY`

Chạy lệnh sau ngay trong terminal để tự sinh một chuỗi khóa ký phiên đăng nhập (dài 64 ký tự hex):

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

Copy chuỗi vừa in ra màn hình.

### 3.3. Điền cấu hình tối thiểu vào `backend/.env`

Mở file `backend/.env` bằng trình soạn thảo và cập nhật đúng các khóa sau:

```env
SUPABASE_URL=https://<project-ref-cua-ban>.supabase.co
SUPABASE_KEY=<anon_key_cua_ban>
SUPABASE_SERVICE_ROLE_KEY=<service_role_key_cua_ban>

API_JWT_KEY=<chuoi_64_ky_tu_vua_sinh>

LLM_BASE_URL=https://integrate.api.nvidia.com/v1
LLM_API_KEY=<nvidia_nim_api_key_cua_ban>
LLM_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b

EMBEDDING_BASE_URL=https://integrate.api.nvidia.com/v1
EMBEDDING_API_KEY=<nvidia_nim_api_key_cua_ban>
EMBEDDING_MODEL=nvidia/nemotron-3.5-embed-1b

API_JUDGE_BACKEND=process
ENABLE_EMAIL_OTP=false
```

---

## Bước 4 — Cài đặt và cấu hình Frontend (`frontend/`)

Mở sang thư mục `frontend/` từ thư mục gốc dự án:

*Trên Windows PowerShell:*
```powershell
cd ..\frontend
npm install
Copy-Item .env.example .env.local
```

*Trên Linux / macOS:*
```bash
cd ../frontend
npm install
cp .env.example .env.local
```

Mở file `frontend/.env.local` và điền **Project URL** cùng **anon key** của Supabase (lưu ý **không** dùng `service_role` ở Frontend):

```env
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
NEXT_PUBLIC_USE_MOCK_DATA=false
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref-cua-ban>.supabase.co
NEXT_PUBLIC_SUPABASE_KEY=<anon_key_cua_ban>
```

---

## Bước 5 — Khởi chạy hai dịch vụ

Mở **2 cửa sổ terminal** đặt tại thư mục gốc `AI_CS_Tutor/`:

**Terminal 1 — Chạy Backend API (cổng `8000`):**
```bash
npm run backend
```

> **Điểm kiểm tra:** Mở <http://127.0.0.1:8000/health> trên trình duyệt. Bạn sẽ nhận được phản hồi JSON báo `"status": "healthy"` và `"databaseConfigured": true`.

**Terminal 2 — Chạy Web Client (cổng `3000`):**
```bash
npm run frontend
```

> **Điểm kiểm tra:** Mở <http://localhost:3000> trên trình duyệt để thấy trang chủ **OffByOne**.

---

## Bước 6 — Tạo Course Group và sinh bài học đầu tiên

1. Tại <http://localhost:3000>, bấm **Get Started** → chọn tab **Sign Up** → nhập họ tên, email, mật khẩu, tích đồng ý điều khoản và bấm tạo tài khoản (bạn sẽ nhận ngay **5 Hint Tokens** khởi đầu trên thanh Header).
2. Khi được chuyển vào trang `/roadmap`, làm theo thanh hướng dẫn **OFFBYONE GUIDE** ở cuối màn hình:
   - Bấm **`+ New Course`** ở giữa thanh Header → đặt tên môn học (ví dụ: `DSA 101`) → bấm **Add**.
   - Chọn một file PDF slide bài giảng hoặc đề cương môn học có chữ đọc được (không dùng ảnh trắng, CV hay bảng điểm) để tải lên.
   - Sau khi hệ thống kiểm duyệt và lập chỉ mục chunk xong, bấm **Generate Learning Roadmap**.
3. Sau khoảng **2–3 phút**, hệ thống sẽ mở khóa ngay **Node 01** trên cây kỹ năng trong khi các node còn lại tiếp tục được sinh ngầm.
4. Bấm vào **Node 01** trên đồ thị → chọn **Go to Lesson** ở thanh bên phải để bước vào **Workspace** gồm 3 chặng: **01 Theory**, **02 Quiz**, và **03 Coding** cùng trợ lý **OffByOne AI**.

---

## Bước tiếp theo

Chúc mừng bạn đã vận hành thành công toàn bộ chu trình học trên OffByOne! Từ đây, tùy mục tiêu thực tế, bạn có thể xem tiếp:

- **Muốn chuyển sang chạy AI nội bộ bằng Ollama hoặc bật gửi OTP qua Gmail?** Xem [How-to: Cấu hình AI Providers, Gmail OAuth 2.0 OTP & Admin](../how-to/configure-ai-and-email.md).
- **Muốn đóng gói chạy bằng Docker Compose và bật tính năng Visualize C++ GDB?** Xem [How-to: Triển khai bằng Docker Compose & GDB Tracer](../how-to/deploy-with-docker.md).
- **Muốn tra cứu toàn bộ biến môi trường và API endpoints?** Xem [Reference: Cấu hình hệ thống](../reference/configuration.md) và [Reference: API Contract](../reference/api-contract.md).
- **Muốn hiểu vì sao hệ thống chia 2 tầng sinh lộ trình và cô lập RAG theo nhóm?** Xem [Explanation: Kiến trúc tổng thể](../explanation/system-architecture.md).
