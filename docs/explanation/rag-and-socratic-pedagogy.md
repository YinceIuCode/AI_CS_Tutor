# Explanation: Multi-Group RAG, Cổng Kiểm duyệt 3 Lớp & Sư phạm Socratic

> **Diátaxis Quadrant:** `Explanation` *(Understanding-oriented · Lý giải cơ chế chống ảo giác RAG, sinh lộ trình lười 2 tầng và thiết kế trợ lý Socratic)*

![Luồng RAG Gatekeeper và Lazy Roadmap Pipeline](../diagrams/02-rag-lazy-pipeline.png)

Tài liệu này lý giải cách OffByOne biến các tệp PDF thô của sinh viên thành lộ trình học tập có kiểm chứng nguồn gốc, đồng thời giữ cho trợ lý **OffByOne AI** đóng vai người hướng dẫn gợi mở thay vì máy giải bài hộ.

---

## 1. Cô lập Ngữ cảnh theo Course Group (`1 Group = 1 Course = 1 DAG`)

Trong thực tế học đại học, một sinh viên có thể học song song nhiều học phần khác nhau (ví dụ: *Cấu trúc dữ liệu & Giải thuật*, *Giải tích*, *Kiến trúc máy tính*). Nếu toàn bộ PDF của một người dùng bị đổ chung vào một kho vector duy nhất, truy vấn về từ khóa `"tree"` hay `"graph"` ở môn Toán rời rạc sẽ kéo nhầm các đoạn mã cài đặt con trỏ C++ từ môn Cấu trúc dữ liệu.

Vì vậy, OffByOne áp đặt ranh giới cứng ở tầng truy hồi `match_group_chunks`:
- Mỗi tài khoản quản lý tối đa **5 Course Groups** độc lập.
- Trong khi bảng `document_chunks` vẫn khử trùng lặp vật lý trên toàn hệ thống thông qua cặp khóa `(file_hash, chunk_index)` và `content_hash` (**Delta Embedding** — nếu 30 sinh viên cùng lớp tải lên chung một bộ slide của giảng viên, hệ thống không tốn công tính lại vector nhúng), hàm RPC truy vấn luôn lọc chặt theo `group_id` và danh sách `pinned_node_ids`. Nhờ đó, hệ thống đạt được cả hai mục tiêu: **tiết kiệm lưu trữ/tính toán toàn cục** nhưng **cô lập ngữ nghĩa tuyệt đối cho từng môn học**.

---

## 2. Vì sao cần Cổng Kiểm duyệt Tài liệu 3 Lớp Fail-Closed?

Một rủi ro phổ biến của các hệ thống "Chat với PDF" là chấp nhận mọi tệp có đuôi `.pdf`: ảnh chụp trống, hóa đơn mua hàng, CV xin việc, hoặc bảng điểm cá nhân. Nếu đưa các tệp này vào pipeline sinh khóa học, LLM buộc phải tự bịa ra một lộ trình vô nghĩa hoặc lưu thông tin nhạy cảm cá nhân vào cơ sở dữ liệu vector.

Module `document_gatekeeper.py` áp dụng triết lý **Fail-Closed theo chi phí tăng dần**:
1. **Lớp 1 — Kiểm tra Cấu trúc & Dung lượng chữ (`0 ms` AI cost):** Sau khi ưu tiên bóc văn bản gốc bằng `PyMuPDF` (và chỉ gọi `Tesseract OCR` cho những trang có dưới `40` ký tự để tránh tốn CPU vô ích), nếu tổng văn bản sạch dưới `300` ký tự hoặc `0 chunks`, hệ thống từ chối ngay với mã `422`.
2. **Lớp 2 — Mẫu Nhận diện Hành chính & Cá nhân (`< 5 ms` Regex/Heuristic):** Phát hiện sớm bảng điểm, chứng chỉ, sơ yếu lý lịch (CV/Resume), biên lai/hóa đơn mà không tốn bất kỳ lượt gọi LLM nào.
3. **Lớp 3 — Bộ phân loại Học thuật bằng Fast LLM:** Chỉ khi vượt qua 2 lớp đầu, một trích đoạn đại diện mới được gửi tới tuyến `fast` để xác nhận đây là tài liệu giảng dạy/đề cương hợp lệ. Nếu bị từ chối ở bất kỳ lớp nào, không một chunk nào được ghi xuống DB và mọi Course Group rỗng vừa tự tạo tạm đều được hoàn tác sạch sẽ.

---

## 3. Sinh Lộ trình Lười 2 Tầng (Two-Tier Lazy Generation) & Ngưỡng Grounding `0.35`

Nếu yêu cầu LLM sinh toàn bộ cây kỹ năng 10 chương kèm lý thuyết, 60+ câu trắc nghiệm và 10 bài lập trình C++ trong một lần gọi duy nhất, hệ thống sẽ gặp ba thất bại nghiêm trọng: vượt trần `max_tokens` làm gãy JSON, thời gian chờ lên tới 10–15 phút gây bỏ cuộc, và chất lượng nội dung suy giảm mạnh ở các chương cuối.

OffByOne chia nhỏ quá trình này thành hai tầng phối hợp với luồng SSE:
- **Tier 1 (Skeleton & Capstone):** Mô hình `strong` đọc dàn ý `syllabus` để dựng đồ thị cây tiên quyết (DAG 1..4 tầng) và tự động tổng hợp thêm một **Capstone Node** ở cuối khóa nhận tất cả các nhánh lá làm điều kiện mở khóa.
- **Tier 2 (`Node 01` Fast-Track + Background Pool):** Thay vì đợi xong cả khóa, hằng số `_INITIAL_READY_NODE_COUNT = 1` chỉ giữ yêu cầu chờ hoàn tất **Node 01** (trong đó nhánh `01 Theory → 02 Quiz` chạy song song với nhánh `03 Coding`), trả quyền truy cập cho người học chỉ sau khoảng **2–3 phút**. Toàn bộ các node từ `02` trở đi được đẩy xuống worker nền có giới hạn `Semaphore` và khóa theo từng node (`per-node lock`), cập nhật trực tiếp lên màn hình cây kỹ năng qua SSE. Riêng bài kiểm tra tổng kết của Capstone Node được tách thành **2 lô song song (`8 + 7 = 15 câu`)** để đảm bảo độ bao phủ toàn khóa mà không bao giờ bị cắt cụt chuỗi JSON.
- **Trung thực học thuật (`Strict Grounding`):** Khi các đoạn văn truy hồi từ slide có độ tương đồng cosine thấp hơn `0.35`, node được gắn cờ `ungrounded` trên giao diện để báo rõ tài liệu hiện tại chưa đề cập sâu tới chủ đề đó, thay vì âm thầm suy diễn ngoài giáo trình.

---

## 4. Triết lý Sư phạm Socratic & Kinh tế học Hint Tokens

Mục tiêu cốt lõi của **OffByOne** (*"Almost Right. Think Again."*) là rèn luyện tư duy tự sửa lỗi thay vì cung cấp lời giải chép sẵn:

- **Lọc cứng đáp án ở tầng Backend (Zero-Spoiler Context Stripping):** Khi sinh viên đang làm dở bài Quiz (`isCorrect != True` và `quizCompleted != True`), Backend chủ động cắt bỏ hoàn toàn các trường `correctAnswer`, `explanation`, và cờ `isCorrect` khỏi payload ngữ cảnh trước khi gửi sang LLM, đồng thời đồng bộ lại đúng thứ tự phương án `A/B/C/D` đã xáo trộn trên màn hình của sinh viên. Ngay cả khi sinh viên gặng hỏi *"Đáp án là B đúng không?"*, trợ lý chỉ phân tích khái niệm liên quan chứ không xác nhận hay loại trừ phương án. Chỉ sau khi sinh viên tự nộp đúng hoặc hoàn thành bài, chế độ giải thích hậu kiểm mới được mở khóa.
- **Cân bằng giữa Hỗ trợ và Tự lực qua `Hint Tokens`:** Ở tab `01 Theory`, sinh viên được trao đổi tự do không giới hạn để hiểu sâu bài giảng. Ở tab thực hành `02 Quiz` và `03 Coding`, mỗi nhiệm vụ cấp **3 lượt gợi ý miễn phí (Free Hints)**; từ lượt thứ 4 trở đi sẽ tiêu tốn **1 Hint Token** từ ví tích lũy (nhận `+5` khi đăng ký tài khoản và `+3` mỗi khi hoàn thành bài học để tăng Level). Cơ chế gamification này biến việc tự suy nghĩ trước khi hỏi AI thành một động lực tự nhiên và công bằng.
