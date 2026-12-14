# Explanation: Kiến trúc Tổng thể & Cổng Bảo mật Zero-Trust

> **Diátaxis Quadrant:** `Explanation` *(Understanding-oriented · Lý giải các quyết định kiến trúc, ranh giới tin cậy và đánh đổi hệ thống)*

![Kiến trúc hệ thống OffByOne AI](../diagrams/01-system-architecture.png)

Tài liệu này giải thích **vì sao** OffByOne (`AI_CS_Tutor`) được chia thành 4 tầng tách biệt (Web Client, FastAPI Security Gateway, Isolated Code Sandbox, và Data/External Cloud), cũng như các đánh đổi kỹ thuật đằng sau quản lý phiên, phân quyền cơ sở dữ liệu và định tuyến mô hình AI.

---

## 1. Vì sao đặt FastAPI làm Cổng Bảo mật duy nhất trước Supabase?

Nhiều ứng dụng dùng Supabase cho phép trình duyệt (`Next.js`) đọc/ghi trực tiếp vào các bảng PostgreSQL thông qua khóa công khai `anon` kết hợp Row-Level Security (RLS). OffByOne **chủ động từ chối mô hình client-direct write** vì ba lý do đặc thù của nền tảng học tập có chấm điểm:

1. **Bảo vệ tính toàn vẹn của đáp án và test ẩn:** Cột `tasks.content` chứa đáp án đúng của Quiz, lời giải tham khảo (`solution_code`) và bộ test ẩn (`isPublic: false`). Nếu mở quyền đọc bảng `tasks` trực tiếp cho trình duyệt, người học có thể xem toàn bộ đáp án trong tab Network. Việc khóa bảng `tasks` ở mức RLS (không mở policy nào cho `anon`/`authenticated`) buộc mọi dữ liệu bài tập phải đi qua bộ lọc làm sạch (sanitization) của FastAPI trước khi tới giao diện.
2. **Chống gian lận XP, Level và Hint Tokens:** Việc cộng điểm kinh nghiệm theo độ khó (`175 / 250 / 350 XP`), cấp thêm `+3 Hint Tokens` khi lên cấp và mở khóa 12 huy hiệu thành tựu phải được tính toán nguyên tử sau khi trình chấm phía server xác nhận kết quả. Thu hồi toàn bộ quyền `INSERT`, `UPDATE`, `DELETE` khỏi client đảm bảo không ai có thể tự bơm XP hay mở khóa bài học từ DevTools.
3. **Ẩn tuyệt đối cột `password_hash`:** Ngay cả trên bảng `public.users`, quyền `SELECT` ở mức cột chỉ được cấp cho các trường hồ sơ công khai; `password_hash` bị chặn ở cả tầng SQL privilege lẫn tầng DTO của API Admin.

---

## 2. Xác thực Stateless JWT qua `HttpOnly` Cookie & Gmail HTTPS

Hệ thống sử dụng cặp JWT ký bằng `HS256` đặt trong cookie `HttpOnly` (`SameSite=Lax`) thay vì lưu khóa nhạy cảm thuần túy trong `localStorage`:

- **Giảm rủi ro XSS đánh cắp phiên:** Cookie `HttpOnly` không thể bị đọc bởi mã JavaScript bên thứ ba nếu xảy ra lỗi chèn script, đồng thời tự động đính kèm vào cả các kết nối `fetch` thông thường lẫn luồng `EventSource` / SSE streaming.
- **Chống vét cạn mật khẩu & tài khoản rác:** Bộ giới hạn tần suất trong bộ nhớ (`LoginRateLimiter`) khóa luồng thử mật khẩu liên tiếp theo cặp `IP:email`, kết hợp kỹ thuật so khớp `DUMMY_BCRYPT_HASH` để thời gian phản hồi khi email không tồn tại tương đương với khi sai mật khẩu (chống dò tìm danh sách email). Tính năng đăng nhập khách (`Guest Login`) cũng được tắt mặc định để đảm bảo mỗi tiến độ học tập gắn với một danh tính thực đã qua xác thực OTP 6 số.
- **Vì sao gửi OTP qua Gmail REST API (OAuth 2.0 HTTPS) thay vì SMTP?** Nhiều nhà cung cấp VPS đám mây chặn cứng cổng ra `25`, `465`, và `587` để chống spam, khiến kết nối SMTP truyền thống bị treo timeout. Giao tiếp qua OAuth 2.0 trên cổng chuẩn `HTTPS :443` kết hợp `BackgroundTasks` của FastAPI giúp luồng gửi mã OTP và Welcome Email luôn xuyên qua tường lửa ổn định mà không làm chậm phản hồi HTTP của người dùng.

---

## 3. Chiến lược Định tuyến AI Lai (Hybrid Routing) dưới giới hạn 6 GB VRAM

OffByOne cần thực hiện nhiều tác vụ AI có độ phức tạp rất khác nhau: từ phân loại nhanh tài liệu vài trăm token, nhúng hàng trăm đoạn văn bản PDF, đến sinh đồ thị môn học, soạn câu hỏi trắc nghiệm LaTeX và lập trình bài tập C++17 hoàn chỉnh.

Để hệ thống vừa chạy mượt trên đám mây vừa vận hành được trên máy cá nhân chỉ có **GPU 6 GB VRAM** (với Ollama), tầng `llm_client` tách bạch 3 luồng tài nguyên:

- **Tuyến `strong` (Suy luận sâu):** Đảm nhận sinh khung DAG Tier 1, soạn câu hỏi Quiz (tránh gắn nhầm cờ đáp án đúng hoặc nhiễu đồng nghĩa), thiết kế đề & bộ test C++17, và hội thoại Socratic của **OffByOne AI**. Khi bật `USE_EXTERNAL_LLM`, tuyến này trỏ tới mô hình lớn bên ngoài và tự động fallback về mô hình nội bộ nếu đứt kết nối.
- **Tuyến `fast` (Phân loại tốc độ cao):** Đảm nhận bước kiểm duyệt học thuật Lớp 3 của Document Gatekeeper và các tác vụ nhẹ cần độ trễ thấp.
- **Tuyến `embedding` tách rời lên CPU (`num_gpu: 0`):** Khi chạy Ollama nội bộ, nếu cả mô hình sinh ngôn ngữ (`qwen2.5-coder:7b`, chiếm ~4.5–5 GB VRAM) và mô hình nhúng (`bge-m3`) cùng tranh chấp GPU, Ollama sẽ liên tục nạp/xả trọng số (VRAM thrashing) làm treo toàn bộ máy. Việc ép cứng `bge-m3` chạy trên CPU và khóa tuần tự các yêu cầu LLM nội bộ giúp quá trình lập chỉ mục PDF chạy nền êm ái mà không bao giờ đuổi mô hình chính ra khỏi bộ nhớ đồ họa.

---

## Đọc thêm

- [Explanation: Multi-Group RAG, Cổng Kiểm duyệt 3 lớp & Sư phạm Socratic](rag-and-socratic-pedagogy.md)
- [Explanation: Kiến trúc Sandbox Thực thi Kép & Ước lượng Độ phức tạp Tĩnh](execution-sandboxes.md)
- [Reference: Đặc tả API Contract](../reference/api-contract.md)
