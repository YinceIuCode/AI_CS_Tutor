# Explanation: Kiến trúc Sandbox Thực thi Kép & Ước lượng Độ phức tạp Tĩnh

> **Diátaxis Quadrant:** `Explanation` *(Understanding-oriented · Lý giải thiết kế hai tầng cô lập chạy mã C++17, phân tích Big-O và lưu trữ phiên bản bài nộp)*

![Sequence chấm code C++17 và GDB Visualizer](../diagrams/03-sandbox-visualizer.png)

Chạy mã nguồn C++17 chưa qua kiểm chứng từ người dùng trên máy chủ là một trong những bài toán rủi ro nhất của hệ thống EdTech (vòng lặp vô hạn, fork bomb, cấp phát tràn RAM, đọc trộm biến môi trường `.env` hoặc mở kết nối mạng trái phép). Tài liệu này giải thích vì sao OffByOne không dùng một cơ chế duy nhất cho mọi thao tác chạy code, mà tách thành **hai mô hình sandbox chuyên biệt** kết hợp bộ ước lượng độ phức tạp tĩnh.

---

## 1. Vì sao tách riêng Batch Process Judge và Ephemeral Docker GDB?

Trong Workspace `03 Coding`, người học thực hiện hai thao tác có bản chất hoàn toàn khác nhau:

### 1.1. Chấm điểm nhiều Test Case (`Run` / `Submit`) — Ưu tiên độ trễ thấp
Khi nộp bài, chương trình C++ phải chạy qua hàng chục test cases (cả sample lẫn hidden tests). Nếu khởi tạo mới một Docker container đầy đủ cho từng test case, chi phí khởi động container (vài trăm mili-giây đến hơn một giây mỗi lượt) sẽ cộng dồn thành độ trễ lớn và làm nghẽn Docker daemon khi cả lớp cùng nộp bài.

Do đó, luồng Judge biên dịch mã nguồn **đúng một lần** (`g++ -std=c++17 -O2`) sau khi kiểm tra ràng buộc cú pháp (như cấm mảng kích thước động VLA phi chuẩn), rồi thực thi từng test case bên trong hộp cát tiến trình hạng nhẹ **`bubblewrap` (`bwrap`)** trên Linux kết hợp giới hạn tài nguyên hạt nhân (`RLIMIT` cho CPU time `2.0s`, RAM `256 MB`, tối đa `64 PIDs`, kích thước output `1 MB`, bỏ toàn bộ Linux capabilities `--cap-drop ALL` và cô lập user/network namespace).

Ở chế độ mặc định `auto`, nếu máy chủ thiếu `bubblewrap`, hệ thống **đóng an toàn (`503`)** thay vì âm thầm chạy trần không có lớp cách ly; chế độ `process` chỉ tồn tại như một lựa chọn tường minh phục vụ lập trình viên phát triển giao diện trên Windows.

### 1.2. Minh họa Bộ nhớ từng dòng (`Step-by-step Visualizer`) — Ưu tiên cô lập sâu
Ngược lại, tính năng **Visualize** yêu cầu biên dịch mã với thông tin gỡ lỗi (`-g -O0`), nạp thư viện chặn cấp phát bộ nhớ động qua `LD_PRELOAD` (`alloc_hook.c`) và điều khiển chương trình từng dòng lệnh bằng trình gỡ lỗi **`GDB` (Machine Interface)**. Vì `GDB` sử dụng cơ chế `ptrace` và tương tác trực tiếp với không gian địa chỉ tiến trình, chạy `GDB` ngay trong cùng container với FastAPI sẽ mở ra bề mặt tấn công rộng hơn nhiều so với một tệp nhị phân thông thường.

Vì chỉ chạy trên **một bộ đầu vào duy nhất** mỗi khi sinh viên bấm xem minh họa, OffByOne chấp nhận chi phí khởi tạo một container dùng một lần **`offbyone-cpp-tracer:latest`** hoàn toàn tách rời với các khóa cứng:
- `--rm` (hủy tức thì ngay sau khi thu xong JSON trace, tối đa `12s`),
- `--network none` (cắt đứt 100% giao tiếp mạng),
- `--read-only` (hệ thống tệp gốc chỉ đọc),
- `--cap-drop ALL` & `--security-opt no-new-privileges`,
- `--pids-limit 64`, `--memory=256m`, `--cpus=1`.

Sự phân tách này mang lại tốc độ phản hồi tức thì khi chấm bài thường xuyên, đồng thời giữ ranh giới bảo mật cấp container cho tác vụ gỡ lỗi bộ nhớ Stack/Heap.

---

## 2. Ước lượng Độ phức tạp Thuật toán (Time & Space Big-O) Không Cần Đợi TLE

Với người mới học lập trình và cấu trúc dữ liệu, một lời giải $O(N^2)$ vẫn có thể vượt qua các sample tests nhỏ trong vài mili-giây khiến người học lầm tưởng thuật toán đã tối ưu, hoặc ngược lại bị `Time Limit Exceeded` ở hidden test mà không rõ nút thắt nằm ở đâu.

Bộ ước lượng độ phức tạp tĩnh (`backend/modules/exercise/complexity.py`) phân tích trực tiếp cấu trúc mã nguồn C++ sau khi chuẩn hóa (loại bỏ chuỗi ký tự và chú thích để không nhận diện nhầm từ khóa bên trong comment):
- Đo độ sâu lồng nhau thực tế của các vòng lặp (`for`, `while`, `do`), nhận diện bước nhảy nhân/chia logarit (`i *= 2`, `mid = (l + r) / 2` → $O(\log N)$ hay $O(N \log N)$).
- Phát hiện các lời gọi hàm đệ quy đơn nhánh hay phân nhánh đa lời gọi (như đệ quy cây/quy hoạch động chưa nhớ), cùng chi phí tiềm ẩn của các thao tác thư viện chuẩn STL (`std::sort`, cấu trúc cây cân bằng `std::map`/`std::set`, bảng băm `std::unordered_map`).
- Đánh giá độ phức tạp không gian dựa trên cấp phát mảng/vector 1 chiều, ma trận 2 chiều và chiều sâu ngăn xếp đệ quy.

Nhờ kết hợp phân tích cấu trúc tĩnh thay vì chỉ đo thời gian chạy thực nghiệm vốn biến động theo tải CPU của máy chủ, khung **Console & Results** có thể phản hồi ước lượng Big-O ổn định ngay cả trên các bộ test kích thước nhỏ.

---

## 3. Bảo toàn Lịch sử Phiên bản Đề trong Practice Mode (`problemSnapshot`)

Khi sinh viên đã hoàn thành một node (`3/3 tasks`) và bấm **`New Problem`** ở chế độ luyện tập thêm (**Practice Mode**), nội dung bài tập Coding hiện hành trong `tasks.content` sẽ được thay thế bằng một đề bài C++17 mới hoàn toàn để tránh học vẹt.

Nếu bảng `code_submissions` chỉ lưu khóa ngoại `task_id`, mọi bài code sinh viên từng nộp ở đề cũ sẽ bị ghép nhầm vào mô tả của đề mới khi mở lại tab lịch sử. Để giải quyết vấn đề này mà **không làm phình hay phá vỡ lược đồ cơ sở dữ liệu 9 bảng hiện hữu**, OffByOne áp dụng cơ chế lưu ảnh chụp phiên bản kép:
1. Trước khi ghi đè đề mới, đề bài cũ được đẩy vào mảng lưu trữ `problemHistory` bên trong JSONB `tasks.content` kèm định danh `problemId` riêng biệt.
2. Mỗi bản ghi nộp bài trong `code_submissions` chụp kèm `problemId`, `problemTitle` và `problemSnapshot` vào cột `error_details`.
3. Đồng thời, cờ `was_already_completed` đảm bảo chỉ lần hoàn thành đầu tiên mới mở modal chúc mừng và cộng XP/Token, giúp sinh viên thoải mái luyện thêm hàng chục biến thể bài tập mà không làm sai lệch bảng xếp hạng tiến độ.
