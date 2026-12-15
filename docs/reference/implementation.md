# Reference: System Implementation Specification (`backend/` & `frontend/`)

> **Diátaxis Quadrant:** `Reference` *(Information-oriented · Đặc tả chi tiết cài đặt kỹ thuật từ mã nguồn thực tế)*  
> **Phạm vi:** Trích xuất trực tiếp thư viện, hằng số cấu hình, cấu trúc payload, cơ chế đồng bộ và luồng xử lý thật trong `backend/` (FastAPI · Python 3.12) và `frontend/` (Next.js 16 · TypeScript).

---

## 1. AI, Prompting & RAG Pipeline

### 1.1. AI Providers, Models & Runtime Routing (`backend/services/ai/llm_client.py`)

Hệ thống sử dụng bộ định tuyến hai tầng `ModelRoute = Literal["auto", "fast", "strong"]` qua giao thức **OpenAI-compatible REST/SSE** (`httpx`) kết hợp nhánh **Ollama Native API** (`/api/chat`, `/api/embed`) khi chạy nội bộ:

| Tuyến (Route) | Biến cấu hình chính | Provider & Model mặc định (`.env.example`) | Mục đích sử dụng thực tế trong code |
| :--- | :--- | :--- | :--- |
| **`fast`** *(Primary / Local)* | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` *(alias `FAST_LLM_MODEL`)* | **NVIDIA NIM** (`https://integrate.api.nvidia.com/v1`, `nvidia/nemotron-3.5-lightning-30b-a3b`) hoặc **Ollama Local** (`http://localhost:11434/v1`, `qwen2.5-coder:7b`) | Kiểm duyệt PDF Lớp 3 (`document_gatekeeper.py`), sinh bài học `01 Theory`, và fallback cho tuyến `strong`. |
| **`strong`** *(External Hybrid)* | `USE_EXTERNAL_LLM=true`, `EXTERNAL_LLM_BASE_URL`, `EXTERNAL_LLM_API_KEY`, `EXTERNAL_LLM_MODEL` | Endpoint OpenAI-compatible cấu hình ngoài (nếu `USE_EXTERNAL_LLM=false`, tự trỏ về `LLM_MODEL`) | Sinh khung DAG Roadmap (Tier 1), sinh `02 Quiz` (6 câu; Capstone 15 câu chia 2 batch), sinh bài tập `03 C++17 Coding`, và `OffByOne AI` Socratic Chat (`TUTOR_LLM_TARGET=strong`). |
| **`embedding`** *(1024-dim)* | `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS=1024` | **NVIDIA NIM** (`nvidia/nemotron-3.5-embed-1b`) hoặc **Ollama CPU** (`bge-m3`, ép `options: {"num_gpu": 0}`) | Nhúng chunk PDF (`input_type="passage"`) và nhúng truy vấn RAG (`input_type="query"`, `truncate="END"`). |
| **Legacy Fallback** | `GEMINI_KEY`, `API_AI_MODEL=gemini-1.5-flash` | Google Gemini REST (`services/ai/client.py`) | Chỉ dùng cho tuyến `/lecture/tutor` cũ; tự hạ cấp về rule engine tĩnh `_fallback_reply` nếu không đặt key. |

#### Thông số Sampling, Concurrency, Streaming & Retry/Timeout

- **Tham số sinh (`temperature`, `max_tokens`, `top_p`, `num_ctx`, `disable_thinking`):**
  - Code **không** gửi `top_p` (giữ mặc định của provider); `max_tokens` chỉ gắn vào payload khi hàm gọi truyền giá trị `> 0`.
  - Khi chạy Ollama nội bộ (`is_local_ollama(base_url) == True`), payload gửi tới `{ollama_base}/api/chat` kèm `options: {"num_ctx": 4096, "temperature": temperature}` (`LLM_NUM_CTX = 4096`) và `"format": "json"` khi cần JSON.
  - Cấu hình `temperature` theo từng tác vụ:
    - **Gatekeeper Lớp 3 (`document_gatekeeper.py:160`):** `temperature = 0.0`, `route = "fast"`, `disable_thinking = True`.
    - **Socratic Tutor SSE (`modules/tutor.py:620, 667, 709`):** `temperature = 0.2`, `stream = True`.
    - **Roadmap DAG (`roadmap_pipeline.py`):** `temperature = 0.2`, `route = "strong"`.
    - **Theory / Quiz / Coding (`roadmap_pipeline.py:2678+`):** `temperature = 0.25` (khi retry sửa lỗi cú pháp JSON tự hạ xuống `temperature = 0.1`).
  - **Tắt chuỗi suy nghĩ ngầm (`disable_thinking`):** `_build_openai_payload` đính kèm `chat_template_kwargs: {"enable_thinking": False}`. Nếu endpoint trả HTTP `400` hoặc `422`, URL đó được ghi vào tập `_UNSUPPORTED_THINKING_ENDPOINTS` trong bộ nhớ và tự động gọi lại không kèm cờ này.
- **Hậu xử lý JSON & Khôi phục ký hiệu LaTeX (`parse_llm_json`):**
  - `strip_thinking_and_fences` cắt bỏ toàn bộ thẻ `<think>...</think>` của các model suy luận (Nemotron/DeepSeek/Qwen) và khung ```` ```json ````.
  - `_repair_json_text` xóa dấu phẩy thừa trước `}`/`]`, escape xuống dòng thô và đối chiếu bảng `_LATEX_JSON_ESCAPE_COLLISIONS` để bảo toàn các lệnh LaTeX bắt đầu bằng `\b`, `\f`, `\n`, `\r`, `\t` (như `\frac`, `\nabla`, `\beta`, `\theta`, `\rightarrow`) không bị trình parse JSON biến thành ký tự điều khiển ASCII (`\x0c`, `\x08`), kết hợp thư viện `json_repair` (nếu có).
  - Nếu JSON vẫn lỗi ở lần 1: `call_llm_json` / `acall_llm_json` tự retry lần 2 ở `temperature = 0.1` kèm cảnh báo escape; nếu tuyến `fast` lỗi 2 lần liên tiếp và có `USE_EXTERNAL_LLM=true` thì tự leo thang lên tuyến `strong`; ngược lại nếu tuyến `external` lỗi và `EXTERNAL_LLM_FALLBACK_TO_OLLAMA=true` thì tự hạ cấp về Fast LLM / Ollama.
- **Giới hạn đồng thời (VRAM Protection), Timeout & Backoff:**
  - **Ollama Local (`_get_ollama_async_lock`):** Dùng `asyncio.Lock()` khóa tuần tự tuyệt đối (`concurrency = 1`) cho LLM trên GPU, kết hợp `EMBEDDING_NUM_GPU = 0` + `OLLAMA_KEEP_ALIVE = "5s"` + `unload_embedding_model(keep_alive=0)` để quá trình nhúng PDF nền trên CPU không bao giờ đẩy model `qwen2.5-coder:7b` khỏi 6 GB VRAM. Read timeout mặc định: `180.0s`.
  - **Fast OpenAI (`_FAST_SYNC_SEMAPHORE` / `_get_fast_semaphore`):** Giới hạn `Semaphore(3)`, `httpx.Timeout(connect=15.0, read=120.0, write=30.0, pool=15.0)`, tối đa `FAST_LLM_MAX_RETRIES = 3` lần khi gặp HTTP `429`, `>= 500` hoặc `httpx.TransportError` với thời gian chờ `min(2**attempt, 8)` giây (`1s`, `2s`).
  - **Strong External (`_get_strong_semaphore`):** Giới hạn theo `STRONG_LLM_CONCURRENCY` (mặc định `2`), read timeout `EXTERNAL_LLM_TIMEOUT` (`180.0s` cho sinh nội dung; kẹp tối đa `120.0s` trên luồng SSE Tutor).
  - **Streaming SSE:** `POST /api/tutor/chat` trả `StreamingResponse(media_type="text/event-stream")` với header `Cache-Control: no-cache`, `X-Accel-Buffering: no`, phát từng khung `data: {"token": "..."}\n\n` và chốt bằng sự kiện metadata quota/hint rồi `data: [DONE]\n\n`.

---

### 1.2. Lắp ráp System Prompt Động (`backend/modules/tutor.py` & `services/ai/language_policy.py`)

Hàm `build_tutor_messages(request, matched_node, rag_chunks, sibling_nodes)` tạo mảng hội thoại `[system_msg, *history[-8:], user_msg]` cho mỗi lượt chat với `OffByOne AI`:

1. **Khử thông tin lộ đáp án ở tầng Server trước khi ghép Prompt:**
   - **Quiz (`_strip_quiz_spoilers`):** Đệ quy loại bỏ `16` trường khóa đáp án (`correctAnswer`, `correct_option`, `isCorrect`, `is_correct`, `explanation`, `rationale`, `answer_key`, ...) khỏi `quizContext` và `quiz_question` (cắt tối đa `1200` ký tự).
   - **Coding (`_sanitize_coding_test_results`):** Với mọi test case có cờ `hidden: true`, giữ lại duy nhất `label`, `passed`, `hidden: true` và `error` (xóa sạch `input`, `expected`, `actual`). Code hiện tại của sinh viên (`codingContext.code` / `user_code`) được cắt an toàn ở `6000` ký tự kèm `compiler_output` (`2000` ký tự).
   - **Ràng buộc thư viện C++17 (`format_constraints_for_tutor` trong `services/exercise/constraints.py`):** Tự động trích `forbidden_headers`, `forbidden_identifiers`, `required_headers` của bài tập để cấm Tutor gợi ý hàm STL bị khóa (ví dụ cấm gợi ý `std::sort` / `<algorithm>` ở bài tự cài đặt sắp xếp).
2. **Chính sách Zero-Spoiler thích ứng theo trạng thái bài làm (`task_policy`):**
   - Tab `theory`: Giải thích sâu kèm ví dụ và trích dẫn `[File - Page X]`.
   - Tab `quiz`: Khi chưa giải xong, bật **`QUIZ ZERO-SPOILER MODE`** (cấm tiết lộ hay loại trừ `A/B/C/D`, **`NO KEYWORD LEAK`** cấm nhắc cụm từ khóa độc nhất của đáp án đúng, **`ANTI-GUESSING`** buộc hỏi ngược lại lập luận khi sinh viên đoán mò *"Là câu C đúng không?"*). Chỉ khi đã hoàn thành mới chuyển sang `QUIZ POST-COMPLETION REVIEW`.
   - Tab `coding`: Khi chưa `AC`, bật **`CODING ZERO-SPOILER MODE`** (cấm viết full hàm/chương trình hay khung lời giải từng bước, mọi đoạn minh họa cú pháp bắt buộc `<= 3 dòng`, chẩn đoán lỗi gốc từ code + verdict rồi đặt câu hỏi Socratic). Khi đã `AC`, chuyển sang `POST-AC CODE REVIEW` phân tích tối ưu độ phức tạp Thời gian/Bộ nhớ.
3. **Đồng bộ ngôn ngữ, Dịch thuật trung lập & Chống Prompt Injection:**
   - **`LANGUAGE_POLICY_CHAT` (`language_policy.py:21-28`):** Tự động trả lời đúng ngôn ngữ tin nhắn mới nhất của sinh viên (hỏi tiếng Việt → đáp tiếng Việt tự nhiên nhưng giữ nguyên thuật ngữ chuyên ngành tiếng Anh và tên biến/hàm C++; chỉ gửi code/lỗi biên dịch ngắn → fallback theo ngôn ngữ bài giảng). Với sinh nội dung bài học, `detect_source_language` đo mật độ dấu tiếng Việt (`>= 8` ký tự có dấu và tỷ lệ `>= 1.5%`).
   - **`TRANSLATION & VOCABULARY CLARIFICATION` (`tutor.py:563-566`):** Nếu sinh viên chỉ yêu cầu dịch đề/câu hỏi/từ vựng, dịch thẳng và trung lập toàn bộ câu hỏi + các lựa chọn A/B/C/D mà không chèn gợi ý làm lộ đáp án.
   - **`ANTI-PARROTING` & `ANTI-SYCOPHANCY` (`tutor.py:567-568`):** Không nhại lại câu hỏi; bác bỏ lịch sự kèm phản ví dụ nếu giả định hoặc code của sinh viên sai.
   - **`SCOPE GUARDRAIL (3 LEVELS)` (`tutor.py:569-572`):** Cấp 1 (bài hiện tại) bám sát slide RAG; Cấp 2 (chủ đề khác trong cùng môn, đối chiếu danh sách `MAX_SIBLING_NODES = 20` node anh em) trả lời gọn và chỉ rõ node liên quan; Cấp 3 (ngoài môn học, tán gẫu, hoặc câu lệnh prompt injection kiểu `'ignore previous instructions'`) từ chối trong 1–2 câu và lái về bài đang học.

---

### 1.3. Parse PDF, 3-Layer Gatekeeper, Chunking, Vector Search & Lazy Indexing

```
PDF Upload (<= 25 MB)
  ├─► PyMuPDF (fitz) native text extraction  [hoặc pypdf + pypdfium2 2.0x + pytesseract OCR khi trang < 40 ký tự]
  ├─► 3-Layer Fail-Closed Gatekeeper (Volume >= 300 chars ─► Heuristic Admin Filter ─► Fast LLM JSON >= 0.75)
  ├─► SHA-256 Deduplication: file_hash (instant cache hit) & content_hash (delta embedding batch=32, sem=2)
  └─► Two-Tier Lazy Pipeline: Tier 1 DAG Skeleton ─► Tier 2 Fast-Track Node 01 ─► Background ThreadPool (4 workers) + SSE
```

- **Trích xuất văn bản PDF & Selective OCR:**
  - Luồng upload khóa học (`services/rag/ingestion.py:extract_pdf_pages`): Dùng **`PyMuPDF` (`fitz.open(stream=file_bytes, filetype="pdf")`)** đọc trực tiếp từ buffer RAM, lọc bỏ byte NUL (`\x00`) và chuẩn hóa khoảng trắng theo từng trang `(page_number, cleaned_text)`. Giới hạn dung lượng `MAX_PDF_BYTES = 25 MB`.
  - Luồng trích xuất kèm OCR (`services/document/pdf.py:extract_pdf`): Kiểm tra magic header `%PDF-`, giới hạn `API_OCR_MAX_PAGES = 500` trang, đọc text gốc bằng **`pypdf.PdfReader`** trước; chỉ những trang có độ dài chữ sạch `< API_OCR_MIN_TEXT_CHARS` (`40` ký tự) mới được render chọn lọc thành ảnh qua **`pypdfium2`** (`scale = 2.0`) sang `Pillow` và nhận dạng bằng **`pytesseract`** (`API_OCR_LANGUAGE = "eng"`, container cài sẵn cả `tesseract-ocr-eng` và `tesseract-ocr-vie`).
- **Cổng kiểm duyệt tài liệu 3 lớp Fail-Closed (`services/rag/document_gatekeeper.py`):**
  - **Lớp 1 (Structural & Volume):** Chặn ngay (`HTTP 422`) nếu `len(chunks) == 0` hoặc tổng văn bản sạch `< 300` ký tự (`MIN_CLEAN_TEXT_LENGTH = 300`).
  - **Lớp 2 (Administrative Heuristic):** Quét tên file + `1500` ký tự đầu chống bảng điểm, CV, biên lai, giấy chứng nhận (`_ADMIN_PHRASES` + regex `\bgcn\b`) khi không có tín hiệu giáo trình (`_ACADEMIC_OVERRIDE_PHRASES`).
  - **Lớp 3 (LLM Semantic Classifier):** Lấy mẫu `1500` ký tự đầu + `~995` ký tự giữa tài liệu, gọi `call_llm_json(..., temperature=0.0, route="fast", disable_thinking=True)`. Chỉ chấp nhận khi `is_study_material is True`, `doc_type` thuộc `{"lecture_slide", "textbook", "syllabus", "study_notes", "exam_practice"}` và `confidence >= 0.75` (mọi lỗi mạng/parse đều fail-closed trả `422`).
- **Chia Chunk & Khử trùng lặp 2 cấp (`services/rag/ingestion.py`):**
  - Chia trượt theo từng trang PDF với **`CHUNK_TARGET_SIZE = 700` ký tự**, **`CHUNK_OVERLAP = 100` ký tự** (bước nhảy `600` ký tự; cấu hình tuyến OCR độc lập dùng `1000 / 100`).
  - **Cấp file (`file_hash = SHA-256(file_bytes)`):** Nếu `DatabaseService.has_chunks_for_hash(file_hash) > 0`, bỏ qua hoàn toàn bước nhúng và gắn ngay `status = "cached"`.
  - **Cấp đoạn văn (`content_hash = SHA-256(normalize_chunk_text)`):** Truy vấn `get_embeddings_by_content_hashes` để tái sử dụng vector `1024` chiều đã có trong bảng `document_chunks`; chỉ những đoạn văn thực sự mới (delta chunks) mới được gom lô `EMBEDDING_BATCH_SIZE = 32` gửi tới API Embedding (`Semaphore(2)`, retry `3` lần) rồi upsert theo lô `UPSERT_BATCH_SIZE = 20`.
- **Tìm kiếm Vector (`pgvector`) & Cô lập Multi-Group:**
  - Hàm RPC PostgreSQL `match_group_chunks(p_group_id, query_embedding, match_threshold, match_count)` (`supabase/schema.sql`) kết nối `document_chunks.file_hash = knowledge_documents.file_hash`, lọc cứng `kd.group_id = p_group_id` và sắp xếp theo độ tương đồng cosine `1 - (dc.embedding <=> query_embedding)`.
  - **Ngưỡng Grounding thực tế:**
    - Sinh nội dung Node (`roadmap_pipeline.py:37`): **`GROUNDING_THRESHOLD = 0.35`** (hỗ trợ ghim PDF riêng cho từng bài qua mảng `pinned_node_ids`). Nếu dưới ngưỡng và không có tài liệu khớp, node được đánh dấu `grounding_status = "ungrounded"` thay vì bịa đặt trích dẫn trang slide.
    - Trợ lý Socratic (`modules/tutor.py:267-291`): **`threshold = 0.30`**, **`top-k = 4` (`MAX_RAG_CHUNKS = 4`)**; nếu truy vấn vector không có kết quả vượt `0.30`, fallback lấy tối đa `4` chunk đầu tiên từ các file `lecture` của chính group đó.
    - Tái sử dụng đề cương Copy-on-Write (`match_reusable_syllabus_group`): **`COW_SEMANTIC_THRESHOLD = 0.94`** trên cột `course_groups.outline_embedding`.
- **Two-Tier Lazy Roadmap Generation (`services/rag/roadmap_pipeline.py`):**
  - **Tier 1:** Sinh đồ thị kỹ năng DAG (`roadmap_nodes`) kèm 1 node tổng kết **Capstone** cuối khóa từ tài liệu `syllabus` (hoặc mục lục `lecture`).
  - **Tier 2 (`Node 01` Fast-Track + Background Workers):** Chỉ chờ sinh đồng bộ **`_INITIAL_READY_NODE_COUNT = 1`** (duy nhất **Node 01** gồm đủ `01 Theory`, `02 Quiz`, `03 Coding`) rồi trả HTTP `200` (`ready: True, backgroundGenerating: True`) để người học vào học ngay. Toàn bộ các node còn lại được đẩy sang `_run_remaining_nodes_bg` chạy trên `ThreadPoolExecutor` (`_NODE_GENERATION_MAX_WORKERS = 4`), khóa chống trùng theo từng node (`_NODE_GEN_LOCKS`), kiểm soát hủy theo phiên bản khóa học (`_GROUP_GENERATION_EPOCH`), phát tiến độ thời gian thực qua SSE (`GET /api/groups/{group_id}/roadmap/progress/stream`) và hỗ trợ nạp trước theo nhu cầu `schedule_node_prefetch` khi sinh viên mở khóa chặng mới.

---

## 2. Authentication, Login & RBAC

### 2.1. Custom Auth, Bcrypt Hashing, Stateless JWT & Cookie/Bearer Dual Transport

Dự án **không** dùng Supabase GoTrue Auth để quản lý tài khoản ứng dụng mà tự vận hành hệ thống xác thực riêng trên bảng `public.users` kết hợp **stateless HS256 JWT** (`PyJWT`):

- **Băm mật khẩu & Chống dò tài khoản (`backend/modules/authenticate/security.py`):**
  - Dùng thư viện **`bcrypt`** (`bcrypt.gensalt(rounds=12)`), kiểm tra độ dài mật khẩu từ `8` đến tối đa `72` byte UTF-8.
  - Hàm `verify_password_with_timing_mitigation` luôn chạy `bcrypt.checkpw` với hằng số `DUMMY_BCRYPT_HASH` ngay cả khi email không tồn tại trong DB để triệt tiêu chênh lệch thời gian phản hồi (timing enumeration), đồng thời tự động re-hash nâng cấp (`needs_upgrade = True`) nếu phát hiện định dạng mật khẩu cũ lúc đăng nhập thành công.
- **Chống vét cạn mật khẩu (`LoginRateLimiter`):**
  - Bộ đếm thread-safe trong RAM khóa theo cặp `"{ip}:{email_lower}"`: sai `>= 3` lần khóa tạm `30s`; sai `>= API_LOGIN_MAX_FAILURES` (`5` lần) khóa `API_LOGIN_LOCK_SECONDS` (`300s`), trả HTTP `429` kèm `retryAfter`.
  - `get_client_ip` chỉ đọc `X-Forwarded-For` / `X-Real-IP` khi bật tường minh `API_TRUST_PROXY_HEADERS=true` phía sau reverse proxy (Caddy/Nginx).
- **Cấu trúc Access / Refresh Token & Cookie phiên (`security.py`, `service.py`, `login.py`):**
  - **Access Token (`type: "access"`):** Ký bằng `API_JWT_KEY` (`>= 32` ký tự, thuật toán `HS256`), chứa `sub` (User UUID), `email`, `role`, `accountType`, `iat`, `exp` — thời hạn mặc định `API_ACCESS_TOKEN_TTL_SECONDS = 900` (15 phút).
  - **Refresh Token (`type: "refresh"`):** Chứa `sub`, `jti` (`uuid4` duy nhất), `iat`, `exp` — thời hạn mặc định `API_REFRESH_TOKEN_TTL_SECONDS = 604800` (7 ngày).
  - **Cơ chế truyền tải kép (HttpOnly Cookie + Bearer Header):**
    - Backend (`set_auth_cookies` tại `service.py:45-74`) gắn 2 cookie `HttpOnly`: `accessToken` và `refreshToken` (`Path=/`, `SameSite=lax`, `Secure` theo `API_COOKIE_SECURE`), đồng thời trả `accessToken` trong body JSON.
    - Frontend (`frontend/services/apiClient.ts` & `frontend/lib/storage.ts`) lưu `accessToken` vào `sessionStorage["algopath_access_token"]`, gửi kèm cả `Authorization: Bearer <token>` lẫn `credentials: "include"` trong mọi lệnh `fetch`. Dependency `_extract_token` (`deps.py:14-22`) ưu tiên đọc Bearer header rồi fallback xuống cookie `accessToken` / `access_token`.
    - Khi gặp HTTP `401`, `apiClient.ts` dùng cơ chế single-flight (`activeRefreshPromise`) gọi `POST /api/auth/refresh` (cookie `refreshToken`) để lấy `accessToken` mới và tự động gửi lại request bị gián đoạn. Khi đăng xuất (`POST /api/auth/logout`), `clear_auth_cookies` xóa toàn bộ 4 khóa cookie (`accessToken`, `access_token`, `refreshToken`, `refresh_token`) và `storage.auth` dọn sạch `sessionStorage`.
  - **Chặn Guest Login:** `POST /authenticate/guests` bị khóa mặc định bởi `ALLOW_GUEST_LOGIN=false` (`HTTP 403`).

### 2.2. Đồng bộ Admin (`admin_sync`) & Phân quyền RBAC Hai Phía

- **Tự động khởi tạo / đồng bộ Admin khi khởi động (`backend/modules/authenticate/admin_sync.py`):**
  - Trong lifespan khởi động FastAPI (`modules/api/__main__.py:53`), `sync_admin_account()` đọc `ADMIN_EMAIL` và `ADMIN_PASSWORD` từ môi trường.
  - Nếu có cấu hình: ưu tiên tìm user theo `ADMIN_EMAIL`, nếu chưa có thì tìm bản ghi `role == "admin"` đầu tiên (`get_first_admin_user`) để **cập nhật trực tiếp tại chỗ** (giữ nguyên UUID và khóa ngoại), băm mật khẩu mới bằng `bcrypt`, ép `role = "admin"`, `account_type = "registered"` và `mark_user_verified(user_id)`. Nếu DB chưa có admin nào mới tạo tài khoản Admin mới kèm dòng `user_progress`.
- **Ma trận vai trò (`public.users.role`):** Gồm 3 giá trị được ràng buộc `CHECK` trong PostgreSQL: `'student'`, `'tutor'` *(Giảng viên / Trợ giảng)*, và `'admin'`.
  - **Tầng FastAPI Dependencies (`modules/authenticate/deps.py`, `modules/admin.py`, `modules/lecture/groups.py`, `modules/exercise/evaluate.py`):**
    - `get_current_user` / `get_optional_current_user`: Xác thực chữ ký JWT, hạn `exp` và `expected_type == "access"`.
    - `require_role("admin", "tutor")`: Bảo vệ toàn bộ các endpoint quản trị `/api/admin/*`, `/api/documents` và `/lecture/documents` (`ocr.py`). Đặc biệt, trong `modules/admin.py:349, 370`, các thao tác ghi/xóa trên bảng `users` bị khóa chặt chỉ dành riêng cho `role == "admin"`, và hằng số chiếu cột `ADMIN_TABLE_COLUMNS["users"]` (`services/database/base.py:25-36`) luôn loại bỏ cột `password_hash`.
    - `require_self_or_admin` & `_require_owned_group` / `_ensure_node_access`: Đảm bảo `student` chỉ đọc/ghi tiến độ, khóa học, PDF và lịch sử bài nộp thuộc chính `user_id` của mình (`HTTP 403` nếu truy cập chéo).
  - **Tầng Next.js Route Guard (`frontend/middleware.ts` & `frontend/app/admin/page.tsx`):**
    - `storage.auth.setUser` đồng bộ thông tin hồ sơ không nhạy cảm (`id`, `email`, `role`, `accountType`) ra cookie `algopath_auth_session` (`SameSite=Lax`, tự loại bỏ các phiên guest cũ).
    - Server Middleware (`frontend/middleware.ts`, `matcher: ["/admin/:path*"]`) kiểm tra phiên qua `@supabase/ssr` hoặc cookie `algopath_auth_session`: nếu chưa đăng nhập thì redirect `307` về `/?auth=login` (bật `AuthModal`); nếu `role` khác `"admin"` và `"tutor"` thì redirect `307` về `/roadmap`. Khi trang `/admin` mount ở trình duyệt, client tiếp tục xác thực quyền thật với Backend qua `/api/auth/me` và các API `/api/admin/*`.

---

## 3. Email & Notifications

### 3.1. Giao thức Gmail REST API OAuth 2.0 HTTPS (`backend/services/email/gmail_service.py`)

Hệ thống **không dùng giao thức SMTP** (tránh tình trạng các nhà cung cấp VPS chặn cổng `25/465/587`) và không cài Google SDK nặng, mà giao tiếp thuần HTTPS bằng **`httpx.Client`** + thư viện chuẩn `email.mime` của Python:

1. **Đổi Refresh Token lấy Access Token tạm thời:** `_get_gmail_access_token` gửi `POST https://oauth2.googleapis.com/token` với `client_id` (`GMAIL_CLIENT_ID`), `client_secret` (`GMAIL_CLIENT_SECRET`), `refresh_token` (`GMAIL_REFRESH_TOKEN`) và `grant_type="refresh_token"`.
2. **Đóng gói MIME đa định dạng (`_build_mime_email`):** Tạo gói `MIMEMultipart("alternative")` gồm cả bản `text/plain` lẫn bản `text/html` (table-based layout + inline CSS tương thích Gmail trong `services/email/templates.py`, mã OTP hiển thị tách dấu cách kiểu `8 9 7 6 5 7`), gắn tiêu đề `From: formataddr((MAIL_FROM_NAME, GMAIL_SENDER_EMAIL))`, rồi mã hóa `base64.urlsafe_b64encode`.
3. **Gửi thư qua HTTPS:** Gửi `POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send` với `Authorization: Bearer <access_token>`, body `{"raw": raw_encoded}` và timeout `max(5.0, settings.gmail_timeout_seconds)` (mặc định `15.0s`).

### 3.2. Lưu trữ OTP, Các luồng Trigger, BackgroundTasks & Cơ chế Fallback

- **Kho mã OTP an toàn (`modules/authenticate/otp_store.py`):**
  - Sinh mã 6 số bằng CSPRNG `f"{secrets.randbelow(1_000_000):06d}"`, tạo `salt` ngẫu nhiên 8 byte, băm `HMAC-SHA256(key=API_JWT_KEY, msg=f"{purpose}:{email}:{salt}:{code}")` và lưu nguyên tử qua file tạm `.tmp` vào `backend/runtime/otp_store.json`.
  - Xác thực bằng `hmac.compare_digest`, thời hạn `otp_ttl_seconds = 600` (10 phút), thời gian chờ gửi lại `otp_resend_cooldown_seconds = 60` giây, và **tự động hủy mã ngay ở lần nhập sai thứ 5** (`_OTP_MAX_ATTEMPTS = 5`).
- **3 luồng kích hoạt gửi Email (`modules/authenticate/signup.py`):**
  1. **Đăng ký tài khoản mới (`POST /authenticate/users` / `/api/auth/register`):** Tạo user ở trạng thái chưa kích hoạt (`unverified=True`), phát hành OTP `purpose="signup"` và gửi đồng bộ `send_otp_email`. Khi đăng nhập (`login.py:89-98`), tài khoản chưa xác thực bị chặn với `HTTP 403` (`requiresVerification: True`).
  2. **Gửi lại mã & Quên mật khẩu (`POST /authenticate/resend-otp`, `POST /authenticate/forgot-password` → `/reset-password`):** Kiểm tra cooldown `60s` (`HTTP 429`), gửi mã OTP `purpose="signup"` hoặc `purpose="reset"`, và cập nhật `bcrypt` hash mới khi `verify_otp("reset", ...)` hợp lệ.
  3. **Welcome & Quick-Start Guide Email (`POST /authenticate/verify-otp`):** Ngay sau khi người dùng nhập đúng OTP kích hoạt tài khoản (`mark_user_verified`), hệ thống đẩy hàm `_send_welcome_email_safe` vào **`FastAPI BackgroundTasks`** (`signup.py:333`) kèm link CTA `FRONTEND_URL` (mặc định `https://offbyone-tutor.duckdns.org`) để phiên đăng nhập trả về tức thì không phải chờ Gmail API.
- **Xử lý lỗi & Cơ chế dự phòng (Fallback):**
  - **Rollback an toàn khi lỗi gửi OTP đăng ký:** Nếu `send_otp_email` ném `EmailDeliveryError` (sai `invalid_grant`, hết hạn mức `429`, mất mạng), backend xóa ngay OTP (`clear_otp`) và gọi `DatabaseService.delete_user(user_id)` (`signup.py:255-264`) để dọn bản ghi chưa kích hoạt, giúp người dùng bấm đăng ký lại được ngay sau khi khắc phục mạng/cấu hình.
  - **Chống sập luồng chạy ngầm:** `_send_welcome_email_safe` bọc toàn bộ lệnh gọi Gmail trong `try...except Exception` và chỉ ghi `logger.warning`, đảm bảo lỗi thư chào mừng không bao giờ làm hỏng HTTP response xác thực.
  - **Công tắc bypass môi trường Dev/Demo:** Khi đặt `ENABLE_EMAIL_OTP=false` trong `backend/.env`, luồng đăng ký bỏ qua hoàn toàn bước gửi/nhập OTP, kích hoạt tài khoản kèm `+5` Starter Hint Tokens và cấp phiên đăng nhập ngay lập tức.

---

## 4. C++ Sandbox Judge & GDB Visualizer

Hệ thống tách biệt rõ **2 engine thực thi C++17** theo hai mục đích khác nhau: chấm test case tốc độ cao (`bubblewrap`) và gỡ lỗi từng dòng kèm đồ thị bộ nhớ (`offbyone-cpp-tracer` Docker + GDB).

### 4.1. C++17 Batch Code Judge (`backend/modules/exercise/`)

1. **Kiểm tra ràng buộc tĩnh trước biên dịch (`services/exercise/constraints.py`):**
   - Xóa sạch toàn bộ comment (`//...`, `/*...*/`) và nội dung chuỗi/ký tự để chống dương tính giả, sau đó quét regex kiểm tra `forbidden_headers`, `forbidden_identifiers`, `required_headers`. Nếu vi phạm, trả ngay `Verdict.CONSTRAINT_VIOLATION` không cần gọi `g++`.
2. **Biên dịch & Thực thi cô lập (`evaluate.py` & `sandbox.py`):**
   - Lệnh biên dịch: `g++ -x c++ -std=c++17 -O2 -pipe main.cpp -o main` (timeout biên dịch `10.0s`, RAM biên dịch `512 MB`, giới hạn mã nguồn `64 KB`).
   - **Backend `bubblewrap` trên Linux/Docker (`API_JUDGE_BACKEND=bubblewrap` hoặc `auto` — mặc định fail-closed trả `503 NoSandbox` nếu thiếu `bwrap`):**
     - Khởi chạy `bwrap --unshare-all [--unshare-user] --die-with-parent --new-session --clearenv --cap-drop ALL --disable-userns`.
     - Chỉ bind read-only các thư mục thư viện hệ thống (`/usr`, `/bin`, `/lib`, `/lib64`, `/etc/alternatives`), tạo `--tmpfs /tmp` độc lập (thư mục `/app` và biến `.env` của FastAPI bị ẩn hoàn toàn), ghim core bằng `taskset -c`, và bọc lệnh chạy qua `ulimit`:
       - Thời gian CPU: `API_JUDGE_TIME_LIMIT = 2.0s` (`ulimit -t` + đồng hồ canh wall-time `cpu * 2 + 1.0s` gọi `os.killpg(..., SIGKILL)` hủy cả nhóm tiến trình con).
       - Bộ nhớ ảo: `API_JUDGE_MEMORY = 256 MB` (`ulimit -v`).
       - Số tiến trình & File: `API_JUDGE_PIDS = 64` (`ulimit -u/-p`), `ulimit -f` (`16 MB`), `ulimit -n 64` FDs, cắt luồng `stdout`/`stderr` tại `API_JUDGE_MAX_OUTPUT = 1024 KB`.
   - **Backend `process` cho môi trường Dev Windows (`API_JUDGE_BACKEND=process`):** Tự động dò `g++` (MSYS2/MinGW/WinLibs) và lọc sạch biến môi trường nhạy cảm qua `_build_windows_env` trước khi chạy subprocess.
3. **So khớp kết quả & Ước lượng độ phức tạp Big-O tĩnh (`evaluate.py` & `complexity.py`):**
   - `POST /exercise/runs` chỉ chạy các test công khai (`isPublic: true`); `POST /exercise/submissions` chấm toàn bộ test công khai + ẩn (`MAX_TEST_CASES = 100`, `MAX_INPUT_BYTES = 1 MB`), so khớp theo token chuẩn hóa khoảng trắng (`API_JUDGE_OUTPUT_COMPARISON=tokens`) hoặc chính xác từng ký tự (`exact`), và che rỗng `input`/`expected`/`actual` của toàn bộ Hidden Test trước khi trả về client.
   - `estimate_cpp_complexity(code)` phân tích tĩnh độ sâu vòng lặp lồng nhau, bước nhảy nhân/chia đôi (`*= 2`, `/= 2`, `>>= 1` → `O(log n)`), lời gọi đệ quy đơn/đa nhánh và cấp phát mảng/vector/container để ước lượng `timeComplexity` & `spaceComplexity` (`O(1)` → `O(2^n)`).

### 4.2. C++17 Step-by-Step GDB Visualizer (`offbyone-cpp-tracer:latest`)

- **Đóng gói & Gọi Container (`backend/sandbox/cpp_tracer/Dockerfile`, `docker-compose.yml`, `services/visualizer/cpp_gdb_runner.py`):**
  - Image `offbyone-cpp-tracer:latest` (nền `debian:bookworm-slim`) cài `g++`, `gdb`, `python3`, biên dịch sẵn thư viện `/opt/tracer/liballoc_hook.so` (`gcc -shared -fPIC -O2 alloc_hook.c -ldl`), tạo user thường `sandbox` (UID `1000`) và chạy dưới quyền **`USER sandbox`**. Trong `docker-compose.yml`, service `cpp-tracer-builder` tự động build sẵn image này rồi thoát gọn trước khi `api` khởi chạy.
  - Khi nhận request `POST /api/visualizer/trace` (`language="cpp"`), `run_cpp_gdb` truyền JSON `{"code": ..., "stdin": ...}` qua `stdin` của lệnh:
    ```bash
    docker run --rm -i \
      --network none \
      --memory=256m \
      --cpus=1 \
      --cap-drop=ALL \
      --security-opt=no-new-privileges \
      offbyone-cpp-tracer:latest
    ```
    với timeout cứng vòng ngoài **`12s`** (`subprocess.TimeoutExpired`) và giới hạn kích thước mã nguồn `32 KB`.
- **Luồng biên dịch, Hook cấp phát Heap & Parser GDB Python API bên trong Container:**
  1. **`entrypoint.py`:** Ghi `/tmp/main.cpp` và `/tmp/in.txt`, biên dịch bằng **`g++ -std=c++17 -g -O0 -fno-omit-frame-pointer /tmp/main.cpp -o /tmp/a.out`** (timeout `10s`; nếu lỗi cú pháp, regex `_GCC_ERR_RE` trích chính xác dòng lỗi trả về `{"ok": false, "error_type": "compile", "line": ...}`).
  2. **`alloc_hook.c` (`LD_PRELOAD`):** Đánh chặn `malloc`, `calloc`, `realloc`, `free` qua `dlsym(RTLD_NEXT, ...)` (có cờ chống đệ quy `__thread int in_hook` và vùng đệm khởi tạo sớm `early_buf[4096]`), ghi trực tiếp mọi khối nhớ đang sống `(uintptr_t ptr, size_t size)` vào bảng tĩnh `__offbyone_allocs[4096]` và biến đếm `__offbyone_alloc_count` ngay trong không gian địa chỉ của tiến trình học viên.
  3. **`gdb_tracer.py` (Chạy trực tiếp trình thông dịch Python nhúng bên trong GDB: `gdb --batch --nx -x /opt/tracer/gdb_tracer.py /tmp/a.out`, timeout `8s`):**
     - Cấu hình `set disable-randomization on`, `set environment LD_PRELOAD /opt/tracer/liballoc_hook.so`, đặt `break main` và thực thi `run < /tmp/in.txt > /tmp/out.txt 2> /tmp/err.txt`.
     - Lặp tối đa **`MAX_STEPS = 400`** bước trên các frame thuộc `main.cpp` (nếu bước vào hàm thư viện chuẩn STL/libc thì tự gọi `finish` để quay ra; bắt các tín hiệu lỗi `SIGSEGV`, `SIGABRT`, `SIGFPE`, `SIGBUS`, `SIGILL` để ghi nhận bước `"exception"`).
     - Tại mỗi bước dừng:
       - Đọc vùng địa chỉ `[heap]` thật từ `/proc/<pid>/maps` và đọc thẳng vùng nhớ bảng `__offbyone_allocs` qua `gdb.selected_inferior().read_memory(base_addr, count * 16)` (`struct.iter_unpack("<QQ", raw)`), hỗ trợ cả phần bù cookie `8 byte` của `new T[n]` trong C++.
       - Duyệt danh sách stack frames người dùng (định danh từng frame qua cặp `(func_name, rbp)` và chỉ hiển thị biến cục bộ đã khai báo tới dòng lớn nhất `frame_max_line` từng đi qua trong frame đó để tránh rác vùng nhớ chưa khởi tạo).
       - Mã hóa đệ quy kiểu cơ bản, `std::string`, `std::vector`, mảng tĩnh, `struct`/`class`, tham chiếu và con trỏ; đẩy các địa chỉ con trỏ hợp lệ vào hàng đợi **BFS** (`MAX_HEAP_OBJECTS = 64`, `MAX_ARRAY_ELEMENTS = 64`) để dựng đồ thị đối tượng Heap có định danh ổn định (`o1`, `o2`, ...) qua trường `refId`.
     - Xuất mảng JSON `{"ok": true, "trace": {"steps": [...], "totalSteps": N}}` (mỗi phần tử chứa `stepIndex`, `line`, `event` [`call`/`line`/`return`/`exception`], `funcName`, `stack`, `globals`, `heap`, `stdout`, `stderr`) ra `/tmp/trace_output.json` để `entrypoint.py` in ra `stdout` trả thẳng về Frontend (`GridVisualizerCanvas.tsx` & `TraceInspectorPanel.tsx`).

---

## 5. Database & Data Flow

### 5.1. Kết nối Supabase, Connection Pooling & Tự động Retry (`backend/services/database/`)

- **Kiến trúc Singleton Mixin DAL:** Lớp `DatabaseService` (`services/database/client.py`) là singleton khởi tạo lười có khóa `threading.Lock()`, kế thừa 10 mixin nghiệp vụ (`Users`, `GroupsMixin`, `Documents`, `ChunksMixin`, `DocumentChunks`, `Roadmap`, `Progress`, `Submissions`, `CourseGroups`, `Achievements`) trên nền `_BaseDatabase` (`base.py`). Descriptor `_ClassOrInstanceMethod` cho phép gọi trực tiếp `DatabaseService.method(...)` ở mọi module hoặc tiêm mock instance khi chạy unit test.
- **SDK & HTTP Connection Pool:** Khởi tạo qua **`supabase.create_client(SUPABASE_URL, key, options=ClientOptions(httpx_client=httpx.Client(http2=False, timeout=30.0)))`**. Backend ưu tiên dùng **`SUPABASE_SERVICE_ROLE_KEY`** để đi qua RLS một cách có kiểm soát tại tầng API (toàn bộ 9 bảng trên Supabase bật RLS khóa quyền ghi trực tiếp từ `anon` key ở trình duyệt).
- **Cơ chế Retry & Rollback bù trừ:**
  - Mọi truy vấn bảng và `.rpc(...)` đều đi qua `_execute_query`, tự động bắt lỗi mạng tạm thời (`httpx.RemoteProtocolError`, `ConnectError`, `ReadTimeout`) và thử lại tối đa **3 lần** với backoff `(0.5s, 1.0s)`, đồng thời dịch mã lỗi PostgreSQL `23505` sang `DuplicateRecordError` (`HTTP 409`).
  - Khi tạo tài khoản mới, `create_user_with_progress` chèn `public.users` rồi khởi tạo `public.user_progress`; nếu bước tạo `user_progress` thất bại, `_compensate_delete_user` tự động xóa bản ghi `users` vừa tạo để không để lại tài khoản mồ côi.

### 5.2. Lược đồ 9 Bảng Chính & Luồng Dữ liệu Trạng thái Trọng tâm

- **9 bảng PostgreSQL (`supabase/schema.sql` + `supabase/migrations/`):**
  1. `users` (hồ sơ, `password_hash`, `role`, `hint_tokens`, `is_verified`, cờ onboarding)
  2. `course_groups` (tối đa 5 group/user, `source_syllabus_hash`, `outline_embedding vector(1024)`)
  3. `knowledge_documents` (metadata PDF, `role` [`syllabus`/`lecture`], `pinned_node_ids`, `file_hash`, `status`)
  4. `document_chunks` (`file_hash`, `content_hash`, `page_number`, `chunk_index`, `embedding vector(1024)`)
  5. `roadmap_nodes` (ID dạng `{group8}_{slug}`, `prerequisites` JSONB, `grounding_status`, `socratic_profile`)
  6. `tasks` (`node_id`, `task_type` [`theory`/`quiz`/`coding`], `content` JSONB lưu câu hỏi, test cases và `problemHistory`)
  7. `user_progress` (1-1 với `users`: `completed_tasks`, `quiz_answers`, `code_drafts`, `hints_remaining`, `tutor_state`, `roadmap_flow_state`)
  8. `code_submissions` (lịch sử chấm bài, metrics, `error_details`, `test_case_results`)
  9. `user_achievements` (các huy hiệu trong bộ 12 Achievements đã mở khóa theo `(user_id, achievement_id)`).
- **Quản lý ví `Hint Tokens` & Hạn mức `3 Free Hints / task` (`services/database/users.py` & `modules/tutor.py`):**
  - Khi khởi động app, `DatabaseService.ensure_hint_tokens_schema()` tự động chạy `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS hint_tokens INTEGER NOT NULL DEFAULT 0` (qua `psycopg`/`psycopg2` nếu có `DATABASE_URL`/`SUPABASE_DB_URL`) và dò cột `users.hint_tokens`.
  - Mọi thao tác đọc/ghi số dư (`get_user_hint_tokens`, `set_user_hint_tokens`, `add_user_hint_tokens`, `spend_user_hint_token`) đều **đồng bộ kép** giữa cột `public.users.hint_tokens` và khóa dự phòng `user_progress.hints_remaining["__hint_tokens__"]` (tự động backfill `(level - 1) * 3` token cho tài khoản cũ).
  - Chính sách cấp & trừ: Tài khoản đăng ký mới nhận `STARTER_HINT_TOKENS = 5` (Guest = `0`); mỗi lần tăng Level cộng `+3` token. Ở tab `quiz` và `coding`, số lượt gợi ý miễn phí đã dùng được đếm riêng cho từng bài tại khóa `user_progress.hints_remaining["__used__:{node_id}:{task_type}"]` (tối đa `FREE_HINTS_PER_TASK = 3`); từ tin nhắn thứ 4 trở đi sẽ trừ `1` Hint Token sau khi stream hoàn tất (nếu hết cả hai sẽ chặn sớm bằng `HTTP 429 HINT_QUOTA_EXCEEDED`). Tab `theory` miễn phí không giới hạn.
- **Lưu trữ Lịch sử Chat Socratic (`services/database/progress.py:300-405`):**
  - Hội thoại của `OffByOne AI` được lưu trong cột JSONB `public.user_progress.tutor_state` theo khóa `"{node_id}:{task_type}"` gồm `{unlocked_tier, messages, updated_at}`, tự động cắt cửa sổ trượt giữ lại tối đa **`MAX_TUTOR_MESSAGES_PER_KEY = 24`** tin nhắn gần nhất cho mỗi tab bài học (`GET/DELETE /api/tutor/history`).
- **Lưu trữ Tiến độ, Submissions & Phiên bản Đề bài Practice Mode (`evaluate.py`, `problems.py`, `submissions.py`):**
  - Tiến độ hoàn thành từng chặng lưu trong `user_progress.completed_tasks` với định dạng khóa chuẩn `"{group8}_{nodeSlug}-task-{1|2|3}"`, kích hoạt `evaluate_task_completion_rewards` (`services/gamification/service.py`) cộng XP theo độ khó node (`Beginner: 25/50/100 = 175 XP`, `Intermediate: 35/75/140 = 250 XP`, `Advanced: 50/100/200 = 350 XP`) và xét mở khóa 12 Achievements.
  - Mỗi lần bấm **Submit** bài Coding, `_persist_submission` ghi một dòng vào `public.code_submissions` gồm mã nguồn C++, thời gian chạy (`runtime_ms`), đỉnh RAM (`max_rss_mb`), `test_case_results` và chụp lại bản sao đề bài đã lọc đáp án vào `error_details.problemSnapshot`. Khi sinh viên bấm **New Problem** (`POST /api/nodes/{node_id}/coding/regenerate`), đề cũ được đẩy vào `tasks.content.problemHistory` (tối đa `MAX_PROBLEM_HISTORY = 10` phiên bản với mã `prob_<12hex>`), cho phép xem lại hoặc làm lại đề cũ bất cứ lúc nào từ `SubmissionsHistoryPanel.tsx`.

---

## 6. Codebase File Map

| Phân hệ chức năng | Backend (`backend/`) | Frontend (`frontend/`) |
| :--- | :--- | :--- |
| **App Bootstrap & Config** | `main.py`, `modules/api/__main__.py`, `modules/common/config.py`, `modules/common/telemetry.py` | `app/layout.tsx`, `middleware.ts`, `services/apiClient.ts`, `lib/storage.ts` |
| **AI Client, Routing & Language Policy** | `services/ai/llm_client.py`, `services/ai/language_policy.py`, `services/ai/client.py` | `components/admin/AIModule.tsx`, `services/adminService.ts` |
| **Socratic AI Tutor & Hint Economy** | `modules/tutor.py`, `modules/lecture/tutor.py`, `services/database/users.py`, `services/database/progress.py` | `components/workspace/SocraticTutorPanel.tsx`, `services/tutorService.ts`, `components/gamification/HintTokenBadge.tsx` |
| **PDF Parsing, 3-Layer Gatekeeper & RAG Pipeline** | `services/rag/document_gatekeeper.py`, `services/rag/ingestion.py`, `services/rag/roadmap_pipeline.py`, `services/document/pdf.py`, `modules/lecture/groups.py`, `modules/lecture/roadmap.py`, `modules/lecture/ocr.py` | `app/roadmap/page.tsx`, `components/roadmap/CourseGroupSwitcher.tsx`, `components/roadmap/RagSourcesModal.tsx`, `components/roadmap/RoadmapCanvas.jsx`, `components/RoadmapLoadingState.tsx`, `services/groupService.ts`, `services/roadmapService.ts` |
| **Authentication, JWT, Rate Limit & RBAC** | `modules/authenticate/login.py`, `modules/authenticate/signup.py`, `modules/authenticate/logout.py`, `modules/authenticate/security.py`, `modules/authenticate/deps.py`, `modules/authenticate/service.py`, `modules/authenticate/admin_sync.py`, `modules/admin.py` | `components/auth-modal.tsx`, `hooks/useAuth.ts`, `services/authService.ts`, `middleware.ts`, `app/admin/page.tsx`, `app/profile/page.tsx` |
| **Email OAuth 2.0 & 6-Digit OTP** | `services/email/gmail_service.py`, `services/email/templates.py`, `modules/authenticate/otp_store.py`, `modules/authenticate/signup.py` | `components/auth-modal.tsx`, `services/authService.ts` |
| **C++17 Code Judge, Constraints & Big-O Estimator** | `modules/exercise/evaluate.py`, `modules/exercise/sandbox.py`, `modules/exercise/complexity.py`, `services/exercise/constraints.py`, `services/exercise/problems.py` | `components/workspace/WorkspaceView.tsx`, `components/workspace/ProblemDescriptionPanel.tsx`, `components/workspace/CodeAnalysisPanel.tsx`, `components/workspace/SubmissionsHistoryPanel.tsx`, `components/workspace/SubmissionReviewModal.tsx`, `hooks/useCodeRunner.ts`, `services/executionService.ts` |
| **C++17 GDB Docker Visualizer** | `modules/visualizer/trace.py`, `services/visualizer/cpp_gdb_runner.py`, `services/visualizer/adapter.py`, `sandbox/cpp_tracer/Dockerfile`, `sandbox/cpp_tracer/entrypoint.py`, `sandbox/cpp_tracer/alloc_hook.c`, `sandbox/cpp_tracer/gdb_tracer.py` | `components/workspace/GridVisualizerCanvas.tsx`, `components/workspace/TraceInspectorPanel.tsx`, `components/workspace/PlaybackConsolePanel.tsx`, `services/visualizerService.ts`, `lib/visualizerTypes.ts` |
| **Gamification (XP, Levels, 12 Achievements)** | `modules/gamification/__init__.py`, `services/gamification/service.py`, `services/gamification/achievements_catalog.py` | `components/gamification/GamificationProvider.tsx`, `components/gamification/HeaderXpBadge.tsx`, `components/gamification/TrophyDrawer.tsx`, `components/gamification/AchievementToast.tsx`, `components/gamification/NodeClearedModal.tsx`, `services/gamificationService.ts` |
| **Supabase / PostgreSQL DAL & Schema** | `services/database/client.py`, `services/database/base.py`, `services/database/users.py`, `services/database/courses.py`, `services/database/groups.py`, `services/database/documents.py`, `services/database/chunks.py`, `services/database/roadmap.py`, `services/database/progress.py`, `services/database/submissions.py`, `services/database/achievements.py`, `../supabase/schema.sql` | `hooks/useUserProgress.ts`, `services/progressService.ts` |
