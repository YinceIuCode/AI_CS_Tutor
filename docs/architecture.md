# Kiến trúc Hệ thống — OffByOne (`AI_CS_Tutor`)

> **Ngày cập nhật:** 2026-11-25 | **Nhánh Git:** `feat/full-stack-test`

---

## 1. Cấu trúc thư mục thực tế (cấp 2–3)

```text
AI_CS_Tutor/
├── api/                          # Backend FastAPI Gateway (Python, cổng 8000)
│   ├── main.py                   # Entrypoint FastAPI, CORS & đăng ký 8 routers
│   ├── requirements.txt          # Danh sách thư viện Python
│   ├── modules/
│   │   ├── admin.py              # Router /api/admin/* (RBAC admin/tutor) & /api/documents
│   │   ├── tutor.py              # Router /api/tutor/chat & /api/progress/draft
│   │   ├── authenticate/         # login.py, signup.py, logout.py, security.py, dependencies.py
│   │   ├── common/               # config.py, request.py, response.py (DTO), error.py
│   │   ├── judge/                # evaluate.py (/api/code/run, /api/code/submit, /api/evaluate)
│   │   └── lecture/              # roadmap.py (/api/roadmap, /api/tasks/*, /api/progress/*), ocr.py
│   ├── services/
│   │   ├── ai/                   # ai.py (Gemini 1.5 Flash REST + Socratic rule-based fallback)
│   │   └── database/             # database.py (Unified PostgREST client, explicit columns, URL encoding)
│   └── scripts/                  # migrate_demo_hashes.py, compile.sh, environment.sh, patch.sh
├── web/                          # Frontend Next.js App Router (TypeScript/React, cổng 3000)
│   ├── middleware.ts             # Server-side RBAC Guard cho /admin/:path* (@supabase/ssr + cookie)
│   ├── next.config.ts            # Security Headers (CSP, HSTS, X-Frame-Options) & redirects (/login, /auth)
│   ├── package.json              # Dependencies & scripts (dev, build, typecheck, db:inspect)
│   ├── app/                      # App Router pages: /, /landing, /roadmap, /workspace, /admin, /sandbox, /skill-tree
│   ├── components/               # admin/, roadmap/, workspace/, ui/ (SystemErrorView, shadcn), auth-modal.tsx
│   ├── contexts/                 # AuthContext.jsx
│   ├── hooks/                    # useAdminTable.ts, useCodeRunner.ts, useDocuments.ts, useRoadmap.js, useUserProgress.js
│   ├── lib/                      # apiClient.ts, storage.ts, utils.ts
│   ├── mocks/                    # mockUsers.js, roadmapData.js, workspaceTasks.js (offline fallback)
│   ├── services/                 # authService.js, adminService.js, roadmapService.js, progressService.js, executionService.ts
│   └── scripts/                  # inspect-supabase.mjs (CLI kiểm tra & xuất snapshot ẩn password_hash)
├── scripts/                      # Trình khởi chạy đa nền tảng (run.bat, run.ps1, run.py, run)
├── tests/                        # api_test.py
├── docs/                         # Tài liệu kỹ thuật hệ thống
└── package.json                  # Root npm scripts (npm run web, npm run api)
```

> **Trạng thái `viz_sandbox/` & Docker/OPT:** Trên nhánh `feat/full-stack-test` hiện **chưa tồn tại** thư mục `viz_sandbox/`, `Dockerfile`, `docker-compose.yml` hay `opt_engine/`. Toàn bộ việc chấm code hiện chạy qua engine giả lập phân tích cú pháp/test-case trong `api/modules/judge/evaluate.py` (có fallback mô phỏng cục bộ ở `web/services/executionService.ts`). Các file `api/scripts/compile.sh`, `environment.sh`, `patch.sh` hiện đang là file trống (0 byte).

---

## 2. Phiên bản công nghệ thực tế

### Frontend (`web/package.json`)
| Công nghệ / Thư viện | Phiên bản | Vai trò |
| :--- | :--- | :--- |
| **Next.js** | `16.4.6` | App Router, Server Middleware, Security Headers |
| **React / React DOM** | `19.3.0` | UI Library |
| **TypeScript** | `^5` | Kiểm tra kiểu tĩnh (`npx tsc --noEmit`) |
| **Tailwind CSS** | `^4` (`@tailwindcss/postcss`) | Hệ thống styling (Dual Theme Tokyo Night & Linear Cool Slate) |
| **TanStack React Query** | `^5.105.0` | Quản lý server state, caching, Optimistic UI |
| **React Flow (`@xyflow/react`)** + **Dagre (`@dagrejs/dagre`)** | `^12.12.0` / `^3.1.3` | Biểu đồ DAG lộ trình học tập (Skill Tree) |
| **Monaco Editor (`@monaco-editor/react`)** | `^4.7.0` | IDE soạn thảo C++ trong Workspace (nạp cục bộ từ `web/public/monaco/vs` qua `loader.config({ paths: { vs: '/monaco/vs' } })`, không phụ thuộc CDN ngoài) |
| **Supabase SSR / JS** | `^0.12.7` / `^2.119.0` | Đọc session cookie trong `web/middleware.ts` |
| **Lucide React** / **next-themes** / **shadcn** | `^1.58.0` / `^0.4.6` / `^4.22.0` | Icon, Dark/Light Mode, UI primitives |

### Backend (`api/requirements.txt`)
| Công nghệ / Thư viện | Vai trò |
| :--- | :--- |
| **FastAPI** + **Uvicorn (`uvicorn[standard]`)** | API Gateway & ASGI server (`127.0.0.1:8000`) |
| **Pydantic** | Validation request (`request.py`) và DTO response (`response.py`) |
| **bcrypt** | Băm mật khẩu chuẩn cost=12 (tự fallback sang `hashlib.pbkdf2_hmac` 600.000 vòng nếu thiếu gói `bcrypt` trong venv) |
| **PyJWT** | Tạo/xác thực JWT HS256 (có fallback thuần Python RFC7519) |
| **supabase** | Khai báo trong `requirements.txt`; tầng `DatabaseService` hiện dùng chuẩn hóa **PostgREST qua `urllib.request`** có timeout và URL-encoding |
| **python-multipart** | Nhận file upload PDF (`/api/documents/upload`) |
| **pytest** / **ruff** | Kiểm thử và lint Python |

---

## 3. Sơ đồ luồng dữ liệu

```mermaid
flowchart LR
    subgraph Browser["Frontend - Next.js (localhost:3000)"]
        MW["web/middleware.ts<br/>(RBAC /admin Guard)"]
        UI["App Router Pages<br/>(/, /roadmap, /workspace, /admin)"]
        SVC["web/services/*<br/>(auth, admin, roadmap, progress, execution)"]
        MOCK["Offline Fallback<br/>(web/mocks/* & localStorage)"]
    end

    subgraph Backend["Backend - FastAPI (localhost:8000)"]
        AUTH["Auth & RBAC<br/>(/api/auth/*, JWT HttpOnly Cookie)"]
        ADMIN["Admin & Docs API<br/>(/api/admin/*, /api/documents)"]
        LEARN["Roadmap & Progress<br/>(/api/roadmap, /api/tasks/*, /api/progress/*)"]
        JUDGE["Code Judge (Simulated)<br/>(/api/code/run, /api/code/submit)"]
        TUTOR["Socratic Tutor<br/>(/api/tutor/chat)"]
        DBSVC["DatabaseService<br/>(PostgREST + URL Encoding + Explicit Columns)"]
    end

    subgraph External["External Services"]
        SUPA["Supabase PostgreSQL<br/>(PostgREST /rest/v1/*)"]
        GEMINI["Google Gemini 1.5 Flash<br/>(Optional via GEMINI_API_KEY)"]
    end

    MW --> UI
    UI --> SVC
    SVC -- "HTTP + Cookie / Bearer JWT" --> AUTH
    SVC -- "HTTP + Cookie / Bearer JWT" --> ADMIN
    SVC -- "HTTP + Cookie / Bearer JWT" --> LEARN
    SVC -- "HTTP + Cookie / Bearer JWT" --> JUDGE
    SVC -- "HTTP" --> TUTOR
    SVC -. "Fallback khi Backend offline" .-> MOCK

    AUTH --> DBSVC
    ADMIN --> DBSVC
    LEARN --> DBSVC
    JUDGE --> DBSVC
    TUTOR --> DBSVC
    TUTOR -. "Nếu có GEMINI_API_KEY" .-> GEMINI
    DBSVC -- "HTTPS + SUPABASE_SERVICE_ROLE_KEY" --> SUPA
```

---

## 4. Ghi chú trạng thái tích hợp & Fallback thực tế

| Luồng chức năng | Trạng thái hiện tại | Ghi chú thực tế từ mã nguồn |
| :--- | :--- | :--- |
| **Frontend → Supabase trực tiếp** | **Đã loại bỏ ở runtime** | Toàn bộ `web/services/adminService.js` và `web/services/authService.js` đã chuyển sang gọi FastAPI. Chỉ còn CLI tool nội bộ `web/scripts/inspect-supabase.mjs` gọi thẳng Supabase khi chạy tay trên máy dev. |
| **Auth Offline Fallback** | **Có fallback Mock** | Khi FastAPI offline, `web/services/authService.js` đối chiếu cục bộ với `web/mocks/mockUsers.js` (không gọi Supabase từ trình duyệt). |
| **Admin Cache Fallback** | **Có fallback localStorage** | Nếu FastAPI offline, `web/services/adminService.js` trả dữ liệu cache trong `localStorage` (`offbyone_admin_db_v3_*`). |
| **Code Execution (C++ Judge)** | **Giả lập (Simulated)** | `api/modules/judge/evaluate.py` chỉ kiểm tra cú pháp cơ bản (`#include`, cân bằng dấu `{}`) và mô phỏng kết quả test case, chưa chạy compiler `g++` / container Docker thật. Nếu Backend offline, `web/services/executionService.ts` fallback sang bộ giả lập client. |
| **PDF Syllabus OCR** | **Stub / Mock response** | `POST /api/documents/upload` (`api/modules/lecture/ocr.py`) chỉ đọc kích thước file PDF và trả về metadata mẫu 10 chủ đề DSA, chưa gọi OCR/RAG thật. |
| **Socratic AI Tutor (`Zero`)** | **Live + Rule-based Fallback** | `api/services/ai/ai.py` gọi `gemini-1.5-flash` nếu `GEMINI_API_KEY` được cấu hình; nếu bỏ trống hoặc lỗi mạng thì fallback về câu hỏi gợi mở theo `socratic_profile.keyInvariants`. |
