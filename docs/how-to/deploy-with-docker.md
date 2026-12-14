# How-to: Triển khai OffByOne bằng Docker Compose & Build GDB Tracer

> **Diátaxis Quadrant:** `How-to Guide` *(Task-oriented · Hướng dẫn giải quyết tác vụ triển khai cụ thể)*

Tài liệu này hướng dẫn cách đóng gói và khởi chạy toàn bộ ngăn xếp **OffByOne** (`cpp-tracer-builder` + `api` + `web`) bằng Docker Compose trên máy trạm Linux/WSL hoặc VPS production, cũng như cách build lẻ image `offbyone-cpp-tracer:latest` cho tính năng **Step-by-step C++ Memory Visualizer**.

---

## Điều kiện tiên quyết

- Máy chủ đã cài **Docker Engine `24+`** và plugin **Docker Compose v2** (`docker compose version`).
- Đã khởi tạo schema Supabase từ [`supabase/schema.sql`](../../supabase/schema.sql) và các file trong [`supabase/migrations/`](../../supabase/migrations/).
- Đã cấu hình sẵn file `backend/.env` (từ [`backend/.env.example`](../../backend/.env.example)).

---

## 1. Khởi chạy toàn bộ hệ thống bằng Docker Compose

Trong [`docker-compose.yml`](../../docker-compose.yml), hệ thống được định nghĩa theo chuỗi phụ thuộc tự động:
1. `cpp-tracer-builder` build image `offbyone-cpp-tracer:latest` rồi tự thoát gọn (`restart: "no"`), không chiếm RAM nền.
2. `api` chờ `cpp-tracer-builder` hoàn tất (`service_completed_successfully`), chạy với `API_JUDGE_BACKEND=bubblewrap` và mở healthcheck tại `/health`.
3. `web` chờ `api` đạt trạng thái `service_healthy` rồi phục vụ Next.js standalone trên cổng `3000`.

### Các bước thực hiện

1. Tại thư mục gốc dự án, tạo file biến môi trường cho Compose (nếu triển khai trên VPS với tên miền riêng):
   ```bash
   cp .env.example .env
   ```
   Cập nhật `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_KEY`, và `DOCKER_GID` (lấy GID của group `docker` trên máy chủ Linux bằng `stat -c '%g' /var/run/docker.sock`).

2. Trong `backend/.env`, cấu hình các thông số bảo mật cho HTTPS production:
   ```env
   ALLOWED_ORIGINS=https://your-domain.example.com
   API_COOKIE_SECURE=true
   API_COOKIE_SAMESITE=lax
   API_TRUST_PROXY_HEADERS=true
   FRONTEND_URL=https://your-domain.example.com
   ```

3. Build và khởi chạy ở chế độ nền:
   ```bash
   docker compose up -d --build
   ```

4. Kiểm tra trạng thái container và healthcheck:
   ```bash
   docker compose ps
   curl -fsS http://127.0.0.1:8000/health
   ```

> **Lưu ý bảo mật:** Service `api` được gắn `seccomp:unconfined` để cho phép `bubblewrap` tạo user namespace (`CLONE_NEWUSER`) bên trong container trên các bản phân phối Linux chặn mặc định. **Tuyệt đối không** thay bằng cờ `--privileged`.

---

## 2. Chỉ build lẻ image `offbyone-cpp-tracer:latest` (khi chạy dev ngoài Docker)

Nếu bạn chạy `api` và `web` trực tiếp trên máy host (`npm run api` / `npm run web`) nhưng vẫn muốn sử dụng nút **Visualize** trong bài tập C++17:

1. Đảm bảo Docker Desktop / Docker daemon đang hoạt động.
2. Tại thư mục gốc dự án, chạy:
   ```bash
   docker build -t offbyone-cpp-tracer:latest backend/sandbox/cpp_tracer
   ```
3. Kiểm tra image đã sẵn sàng:
   ```bash
   docker image inspect offbyone-cpp-tracer:latest --format '{{.RepoTags}}'
   ```

Khi người dùng gửi yêu cầu tới `POST /api/visualizer/trace`, Backend sẽ tự động gọi container này ở chế độ dùng một lần (`--rm --network none --read-only --cap-drop ALL --pids-limit 64 --memory=256m --cpus=1`).

---

## 3. Cập nhật riêng từng service sau khi sửa code

- **Chỉ rebuild Frontend (`web`)** (cần chạy lại build khi thay đổi code `frontend/` hoặc các biến `NEXT_PUBLIC_*`):
  ```bash
  docker compose up -d --build web
  ```
- **Chỉ rebuild Backend (`api`):**
  ```bash
  docker compose up -d --build api
  ```
