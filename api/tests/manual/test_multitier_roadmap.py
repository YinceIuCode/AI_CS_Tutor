import json
import os
import re
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

from openai import OpenAI

API_DIR = Path(__file__).resolve().parent.parent.parent
ENV_PATH = API_DIR / ".env"
OUT_DIR = Path(__file__).resolve().parent / ".outputs"

VLA_REGEX = re.compile(r"\b(?:int|long|double|float|char)\s+\w+\s*\[\s*[a-zA-Z_]\w*\s*\]")


def load_env(path: Path) -> None:
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip("'\""))


def create_client() -> Tuple[OpenAI, str]:
    load_env(ENV_PATH)
    base_url = os.getenv("LLM_BASE_URL", "http://localhost:11434/v1").strip()
    api_key = os.getenv("LLM_API_KEY", "ollama").strip()
    model = os.getenv("LLM_MODEL", "qwen2.5-coder:7b").strip()
    return OpenAI(base_url=base_url, api_key=api_key), model


def call_llm_json(
    client: OpenAI,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.25,
) -> Dict[str, Any]:
    response = client.chat.completions.create(
        model=model,
        temperature=temperature,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    )
    raw = (response.choices[0].message.content or "").strip()
    if raw.startswith("```"):
        lines = raw.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        raw = "\n".join(lines).strip()
    return json.loads(raw)


def generate_skeleton(client: OpenAI, model: str) -> Dict[str, Any]:
    system_prompt = """Bạn là kiến trúc sư giáo trình Khoa học Máy tính cho nền tảng OffByOne.
Chỉ trả về duy nhất một JSON object hợp lệ bằng tiếng Việt (không bọc markdown ```json).
TUYỆT ĐỐI KHÔNG sinh trường `tasks`.

Cấu trúc JSON bắt buộc:
{
  "courseTitle": "string",
  "language": "C++",
  "modules": [
    {
      "id": "slug-id",
      "shortCode": "01",
      "label": "Tên module",
      "difficulty": "Easy | Medium | Hard",
      "target_complexity": "O(N)",
      "prerequisites": [],
      "description": "Mô tả súc tích 1-2 câu",
      "socratic_profile": {
        "primarySlideReference": "Slide tham chiếu",
        "keyInvariants": ["Bất biến 1", "Bất biến 2"]
      }
    }
  ]
}"""
    user_prompt = (
        "Tạo khung Roadmap học Cấu trúc dữ liệu & Giải thuật bằng C++ gồm đúng 3 module theo thứ tự: "
        "1) Arrays & Strings (id: 'arrays-strings', shortCode: '01', prerequisites: []), "
        "2) Linked Lists (id: 'linked-lists', shortCode: '02', prerequisites: ['arrays-strings']), "
        "3) Stacks & Queues (id: 'stacks-queues', shortCode: '03', prerequisites: ['linked-lists'])."
    )
    return call_llm_json(client, model, system_prompt, user_prompt, temperature=0.25)


def generate_theory(client: OpenAI, model: str, module_meta: Dict[str, Any]) -> Dict[str, Any]:
    system_prompt = """Bạn là giảng viên Cấu trúc dữ liệu & Giải thuật C++17 của OffByOne.
Chỉ trả về duy nhất một JSON object hợp lệ bằng tiếng Việt (không bọc markdown ```json) cho tab `01 Theory`.
Bắt buộc đề cập đầy đủ CẢ HAI chủ đề trong `label` (ví dụ Arrays và Strings), giải thích súc tích về cơ chế bộ nhớ, độ phức tạp Big-O và kèm ví dụ minh họa C++17 chuẩn (`std::vector`, `std::string`, không dùng VLA).

Cấu trúc JSON bắt buộc:
{
  "id": "<module-id>-task-1",
  "type": "theory",
  "title": "Tiêu đề bài lý thuyết",
  "summaryLead": "Đoạn tóm tắt cốt lõi bao phủ cả 2 chủ đề",
  "cards": [
    {
      "badge": "01",
      "title": "Khái niệm chính",
      "detail": "Giải thích súc tích, chính xác",
      "codeExample": "Đoạn code minh họa C++17 ngắn gọn",
      "tag": "Nhãn ngắn"
    }
  ],
  "socraticCheck": "Câu hỏi gợi mở tư duy"
}"""
    user_prompt = (
        f"Sinh nội dung tab `01 Theory` cho module sau:\n"
        f"{json.dumps(module_meta, ensure_ascii=False, indent=2)}\n\n"
        "Tạo đúng 4 cards (2 card cho Arrays và 2 card cho Strings), mỗi card có ví dụ C++17 chuẩn."
    )
    return call_llm_json(client, model, system_prompt, user_prompt, temperature=0.25)


def validate_quiz(quiz_data: Dict[str, Any], expected_count: int = 8) -> List[str]:
    errors: List[str] = []
    if not isinstance(quiz_data, dict):
        return ["`quiz_data` phải là JSON object."]

    questions = quiz_data.get("questions")
    if not isinstance(questions, list):
        return ["Thiếu mảng `questions`."]

    if len(questions) != expected_count:
        errors.append(f"Cần đúng {expected_count} câu hỏi, hiện nhận được {len(questions)} câu.")

    for idx, q in enumerate(questions, start=1):
        if not isinstance(q, dict):
            errors.append(f"Câu #{idx} không phải object hợp lệ.")
            continue
        prompt = str(q.get("questionPrompt") or "").strip()
        if not prompt:
            errors.append(f"Câu #{idx} có `questionPrompt` rỗng.")
        options = q.get("options")
        if not isinstance(options, list) or len(options) != 4:
            errors.append(f"Câu #{idx} phải có đúng 4 phương án A/B/C/D.")
            continue
        correct_count = 0
        for opt_idx, opt in enumerate(options, start=1):
            if not isinstance(opt, dict) or not str(opt.get("text") or "").strip():
                errors.append(f"Câu #{idx} phương án #{opt_idx} bị rỗng.")
                continue
            if opt.get("isCorrect") is True:
                correct_count += 1
        if correct_count != 1:
            errors.append(f"Câu #{idx} phải có đúng 1 đáp án `isCorrect: true` (hiện có {correct_count}).")

    return errors


def generate_quiz(
    client: OpenAI,
    model: str,
    module_meta: Dict[str, Any],
    theory_data: Dict[str, Any],
    num_questions: int = 8,
    max_retries: int = 1,
) -> Tuple[Dict[str, Any], int, List[str]]:
    system_prompt = f"""Bạn là giảng viên Cấu trúc dữ liệu & Giải thuật C++17 của OffByOne.
Chỉ trả về duy nhất một JSON object hợp lệ bằng tiếng Việt (không bọc markdown ```json) cho tab `02 Quiz`.

QUY TẮC BẮT BUỘC:
1. Sinh ĐÚNG {num_questions} câu hỏi trắc nghiệm bám sát nội dung `theory_data` đã cung cấp, chia đều phủ cả `Arrays` (4 câu) và `Strings` (4 câu).
2. Mọi câu hỏi phải tự đủ dữ kiện ngay trong `questionPrompt` (cấm hỏi mơ hồ thiếu đầu vào hoặc nhắc tới đoạn code không nằm trong câu hỏi).
3. Mỗi câu có ĐÚNG 4 phương án `id`: "A", "B", "C", "D" và ĐÚNG 1 phương án `isCorrect: true`. Các phương án nhiễu phải khác nghĩa nhau rõ rệt (cấm trùng nghĩa kiểu LIFO/FILO).
4. Có `explanation` ngắn gọn giải thích vì sao đáp án đúng.

Cấu trúc JSON bắt buộc:
{{
  "id": "<module-id>-task-2",
  "type": "quiz",
  "title": "Tiêu đề bài trắc nghiệm",
  "questions": [
    {{
      "questionPrompt": "Câu hỏi tự đủ dữ kiện",
      "options": [
        {{ "id": "A", "text": "Phương án A", "isCorrect": true }},
        {{ "id": "B", "text": "Phương án B", "isCorrect": false }},
        {{ "id": "C", "text": "Phương án C", "isCorrect": false }},
        {{ "id": "D", "text": "Phương án D", "isCorrect": false }}
      ],
      "explanation": "Giải thích ngắn gọn"
    }}
  ]
}}"""

    base_user_prompt = (
        f"Metadata module:\n{json.dumps(module_meta, ensure_ascii=False, indent=2)}\n\n"
        f"Nội dung lý thuyết Tầng 2A:\n{json.dumps(theory_data, ensure_ascii=False, indent=2)}\n\n"
        f"Hãy sinh đúng {num_questions} câu hỏi trắc nghiệm chất lượng cao bám sát lý thuyết trên."
    )

    quiz_data = call_llm_json(client, model, system_prompt, base_user_prompt, temperature=0.25)
    errors = validate_quiz(quiz_data, expected_count=num_questions)

    retries = 0
    while errors and retries < max_retries:
        retries += 1
        retry_prompt = (
            f"{base_user_prompt}\n\n"
            "JSON lần trước bị các lỗi validation sau:\n"
            + "\n".join(f"- {e}" for e in errors)
            + f"\n\nJSON cũ:\n{json.dumps(quiz_data, ensure_ascii=False)}\n\n"
            f"Hãy sửa toàn bộ lỗi và trả về JSON hợp lệ với đúng {num_questions} câu hỏi."
        )
        quiz_data = call_llm_json(client, model, system_prompt, retry_prompt, temperature=0.2)
        errors = validate_quiz(quiz_data, expected_count=num_questions)

    return quiz_data, retries, errors


def validate_coding(coding_data: Dict[str, Any]) -> List[str]:
    errors: List[str] = []
    if not isinstance(coding_data, dict):
        return ["`coding_data` phải là JSON object."]

    starter_code = str(coding_data.get("starterCode") or "")
    if "TODO" not in starter_code.upper():
        errors.append("`starterCode` phải chứa `// TODO` và không được viết sẵn lời giải.")
    if VLA_REGEX.search(starter_code):
        errors.append("`starterCode` chứa VLA kiểu `int arr[n]`; bắt buộc thay bằng `std::vector`.")

    examples = coding_data.get("examples")
    if not isinstance(examples, list) or len(examples) == 0:
        errors.append("`examples` không được rỗng.")

    test_cases = coding_data.get("testCases")
    if not isinstance(test_cases, list) or len(test_cases) == 0:
        errors.append("`testCases` không được rỗng.")

    return errors


def generate_coding(
    client: OpenAI,
    model: str,
    module_meta: Dict[str, Any],
    theory_data: Dict[str, Any],
    max_retries: int = 1,
) -> Tuple[Dict[str, Any], int, List[str]]:
    system_prompt = """Bạn là giảng viên Cấu trúc dữ liệu & Giải thuật C++17 của OffByOne.
Chỉ trả về duy nhất một JSON object hợp lệ bằng tiếng Việt (không bọc markdown ```json) cho tab `03 Coding`.

QUY TẮC BẮT BUỘC:
1. `starterCode` C++17 phải `#include` đủ mọi thư viện cần dùng (`<iostream>`, `<vector>`, `<string>`, ...).
2. CẤM TUYỆT ĐỐI mảng độ dài biến VLA (`int arr[n];`, `char s[n];` — bắt buộc dùng `std::vector` hoặc `std::string`).
3. `starterCode` CHỈ cung cấp khung đọc input/gọi hàm kèm `// TODO: ...`, tuyệt đối không viết sẵn lời giải.
4. `examples` (tối thiểu 2 ví dụ) và `testCases` (tối thiểu 3 test case) phải hoàn toàn độc lập nhau và khớp 100% với `inputFormat`, `outputFormat` và `starterCode`.

Cấu trúc JSON bắt buộc:
{
  "id": "<module-id>-task-3",
  "type": "coding",
  "title": "Tiêu đề bài tập lập trình C++",
  "language": "C++",
  "fileName": "solution.cpp",
  "difficulty": "Easy | Medium | Hard",
  "problemStatement": "Mô tả đầy đủ đề bài",
  "inputFormat": "Định dạng dữ liệu vào",
  "outputFormat": "Định dạng dữ liệu ra",
  "constraints": ["Ràng buộc 1", "Ràng buộc 2"],
  "starterCode": "#include <iostream>\\n#include <vector>\\nusing namespace std;\\n\\nint main() {\\n    // TODO: Viết lời giải tại đây\\n    return 0;\\n}",
  "examples": [
    {
      "input": "Input ví dụ",
      "output": "Output ví dụ",
      "explanation": "Giải thích ngắn"
    }
  ],
  "testCases": [
    {
      "label": "Test Case #1",
      "input": "Input độc lập",
      "expectedOutput": "Output tương ứng",
      "isPublic": true
    }
  ]
}"""

    base_user_prompt = (
        f"Metadata module:\n{json.dumps(module_meta, ensure_ascii=False, indent=2)}\n\n"
        f"Tóm tắt lý thuyết Tầng 2A:\n{theory_data.get('summaryLead', '')}\n\n"
        "Hãy sinh 1 bài tập lập trình C++17 bám sát module này, tuân thủ chặt mọi quy tắc trên."
    )

    coding_data = call_llm_json(client, model, system_prompt, base_user_prompt, temperature=0.25)
    errors = validate_coding(coding_data)

    retries = 0
    while errors and retries < max_retries:
        retries += 1
        retry_prompt = (
            f"{base_user_prompt}\n\n"
            "JSON lần trước bị các lỗi validation sau:\n"
            + "\n".join(f"- {e}" for e in errors)
            + f"\n\nJSON cũ:\n{json.dumps(coding_data, ensure_ascii=False)}\n\n"
            "Hãy sửa triệt để toàn bộ lỗi trên và trả về JSON object hợp lệ."
        )
        coding_data = call_llm_json(client, model, system_prompt, retry_prompt, temperature=0.2)
        errors = validate_coding(coding_data)

    return coding_data, retries, errors


def write_json(path: Path, payload: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")


def main() -> None:
    client, model = create_client()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    total_start = time.perf_counter()

    t1_start = time.perf_counter()
    skeleton = generate_skeleton(client, model)
    t1_elapsed = time.perf_counter() - t1_start
    write_json(OUT_DIR / "01_skeleton.json", skeleton)

    modules = skeleton.get("modules", [])
    if not modules:
        raise RuntimeError("Tier 1 không sinh được module nào.")
    module_01 = modules[0]

    t2a_start = time.perf_counter()
    theory_data = generate_theory(client, model, module_01)
    t2a_elapsed = time.perf_counter() - t2a_start
    write_json(OUT_DIR / "02_module01_theory.json", theory_data)

    t2b_start = time.perf_counter()
    quiz_data, quiz_retries, quiz_errors = generate_quiz(client, model, module_01, theory_data, num_questions=8)
    t2b_elapsed = time.perf_counter() - t2b_start
    write_json(OUT_DIR / "03_module01_quiz.json", quiz_data)

    t2c_start = time.perf_counter()
    coding_data, coding_retries, coding_errors = generate_coding(client, model, module_01, theory_data)
    t2c_elapsed = time.perf_counter() - t2c_start
    write_json(OUT_DIR / "04_module01_coding.json", coding_data)

    total_elapsed = time.perf_counter() - total_start
    actual_quiz_count = len(quiz_data.get("questions", [])) if isinstance(quiz_data.get("questions"), list) else 0
    cards_count = len(theory_data.get("cards", [])) if isinstance(theory_data.get("cards"), list) else 0

    print("\n" + "=" * 72)
    print(f"  MULTI-TIER ROADMAP BENCHMARK SUMMARY ({model})")
    print("=" * 72)
    print(f"| {'Tier':<28} | {'Elapsed':>10} | {'Retries':>7} | {'Status / Notes':<16} |")
    print("-" * 72)
    print(f"| {'Tier 1: Skeleton (3 mods)':<28} | {t1_elapsed:>9.2f}s | {0:>7} | {f'{len(modules)} modules':<16} |")
    print(f"| {'Tier 2A: Theory (Mod 01)':<28} | {t2a_elapsed:>9.2f}s | {0:>7} | {f'{cards_count} cards':<16} |")
    print(f"| {'Tier 2B: Quiz (Mod 01)':<28} | {t2b_elapsed:>9.2f}s | {quiz_retries:>7} | {f'{actual_quiz_count}/8 Qs ({len(quiz_errors)} err)':<16} |")
    print(f"| {'Tier 2C: Coding (Mod 01)':<28} | {t2c_elapsed:>9.2f}s | {coding_retries:>7} | {f'{len(coding_errors)} err':<16} |")
    print("-" * 72)
    print(f"| {'TOTAL SEQUENTIAL TIME':<28} | {total_elapsed:>9.2f}s | {quiz_retries + coding_retries:>7} | {'4 JSON files':<16} |")
    print("=" * 72)
    if quiz_errors:
        print("Quiz validation warnings  :", quiz_errors)
    if coding_errors:
        print("Coding validation warnings:", coding_errors)
    print(f"Output directory          : {OUT_DIR}")


if __name__ == "__main__":
    main()
