import json
import re
from typing import Any, Dict, List, Optional, Tuple

from core.llm_client import generate_json

VLA_PATTERN = re.compile(
    r"\b(?:(?:unsigned|signed|long|short)\s+)*"
    r"(?:int|long|short|char|float|double|bool|size_t)\s+"
    r"[A-Za-z_]\w*\s*\[\s*[A-Za-z_]\w*\s*\]"
)

SKELETON_SYSTEM_PROMPT = """Bạn là kiến trúc sư giáo trình Khoa học Máy tính cho nền tảng OffByOne.
Chỉ trả về duy nhất một JSON object hợp lệ bằng tiếng Việt (không bọc markdown ```json).
TUYỆT ĐỐI KHÔNG sinh trường `tasks` ở bước này — chỉ sinh khung lộ trình học tập.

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
      "description": "Mô tả ngắn gọn 1-2 câu về mục tiêu module",
      "socratic_profile": {
        "primarySlideReference": "Slide tham chiếu ngắn",
        "keyInvariants": ["Bất biến cốt lõi 1", "Bất biến cốt lõi 2"]
      }
    }
  ]
}"""

MODULE_DETAIL_SYSTEM_PROMPT = """Bạn là giảng viên Cấu trúc dữ liệu & Giải thuật C++17 của nền tảng OffByOne.
Chỉ trả về duy nhất một JSON object hợp lệ chứa khóa `"tasks"` (không bọc markdown ```json), viết nội dung giảng dạy bằng tiếng Việt học thuật rõ ràng, chuẩn xác.

QUY TẮC BẮT BUỘC:
1. Nếu `label` gồm 2 chủ đề (ví dụ `Arrays & Strings`, `Stacks & Queues`), cả `theory` (trong `cards`) lẫn `quiz` (trong `questions`) BẮT BUỘC phải bao phủ đầy đủ cả 2 chủ đề đó.
2. Mọi câu hỏi `quiz` phải tự đủ ngữ cảnh ngay trong `questionPrompt` (cấm hỏi mơ hồ thiếu dữ kiện hoặc tham chiếu đoạn code không xuất hiện trong câu hỏi). Mỗi câu có đúng 4 phương án A, B, C, D với ĐÚNG 1 phương án `isCorrect: true`. Các phương án nhiễu phải khác nghĩa nhau rõ rệt (cấm các phương án đồng nghĩa như LIFO và FILO).
3. `starterCode` C++17 phải `#include` đủ mọi thư viện cần dùng (`<iostream>`, `<vector>`, `<string>`, ...), CẤM TUYỆT ĐỐI mảng độ dài biến VLA (`int arr[n];` — bắt buộc dùng `std::vector`), và CHỈ viết khung hàm/`main` kèm chú thích `// TODO: ...`, tuyệt đối không viết sẵn lời giải hoàn chỉnh.
4. Các `examples` và `testCases` phải hoàn toàn độc lập nhau (chạy từ trạng thái rỗng) và khớp 100% với `inputFormat`, `outputFormat` và `starterCode`.
5. `difficulty` trong `coding.problem` phải tương xứng với mức độ thực tế của bài toán.

Cấu trúc JSON bắt buộc:
{
  "tasks": {
    "theory": {
      "id": "<module-id>-task-1",
      "type": "theory",
      "title": "Tiêu đề bài lý thuyết",
      "summaryLead": "Đoạn tóm tắt cốt lõi",
      "cards": [
        {
          "badge": "01",
          "title": "Khái niệm chính",
          "detail": "Giải thích chi tiết, rõ cơ chế bộ nhớ và độ phức tạp",
          "tag": "Nhãn ngắn"
        }
      ],
      "socraticCheck": "Câu hỏi gợi mở tư duy"
    },
    "quiz": {
      "id": "<module-id>-task-2",
      "type": "quiz",
      "title": "Tiêu đề bài trắc nghiệm",
      "questions": [
        {
          "questionPrompt": "Câu hỏi đầy đủ dữ kiện",
          "options": [
            { "id": "A", "text": "Phương án A", "isCorrect": true },
            { "id": "B", "text": "Phương án B", "isCorrect": false },
            { "id": "C", "text": "Phương án C", "isCorrect": false },
            { "id": "D", "text": "Phương án D", "isCorrect": false }
          ],
          "explanation": "Giải thích ngắn gọn vì sao đáp án đúng"
        }
      ]
    },
    "coding": {
      "id": "<module-id>-task-3",
      "type": "coding",
      "title": "Tiêu đề bài tập lập trình C++",
      "language": "C++",
      "fileName": "solution.cpp",
      "problem": {
        "title": "Tên bài toán",
        "difficulty": "Easy | Medium | Hard",
        "description": "Mô tả chi tiết đề bài",
        "inputFormat": "Định dạng dữ liệu vào",
        "outputFormat": "Định dạng dữ liệu ra",
        "examples": [
          {
            "input": "Input độc lập 1",
            "output": "Output 1",
            "explanation": "Giải thích ngắn"
          }
        ],
        "constraints": ["Ràng buộc 1", "Ràng buộc 2"]
      },
      "starterCode": "#include <iostream>\\n#include <vector>\\nusing namespace std;\\n\\nint main() {\\n    // TODO: Viết lời giải tại đây\\n    return 0;\\n}",
      "testCases": [
        {
          "label": "Test Case #1",
          "input": "Input độc lập",
          "expectedOutput": "Output tương ứng",
          "isPublic": true
        }
      ]
    }
  }
}"""


def generate_roadmap_skeleton(
    topic: str = "Cấu trúc dữ liệu & Giải thuật bằng C++",
    language: str = "C++",
    module_count: int = 3,
    target_modules: Optional[List[str]] = None,
) -> Dict[str, Any]:
    if target_modules:
        modules_spec = ", ".join(
            f"{idx + 1}) {name}" for idx, name in enumerate(target_modules)
        )
        user_prompt = (
            f"Tạo khung Roadmap cho khóa học '{topic}' dùng ngôn ngữ {language} gồm đúng "
            f"{len(target_modules)} module theo thứ tự: {modules_spec}. "
            "Thiết lập `prerequisites` nối tiếp hợp lý, `shortCode` dạng '01', '02', ... "
            "Không sinh trường `tasks`."
        )
    else:
        user_prompt = (
            f"Tạo khung Roadmap cho khóa học '{topic}' dùng ngôn ngữ {language} gồm đúng "
            f"{module_count} module theo trình tự từ cơ bản đến nâng cao. "
            "Thiết lập `prerequisites` hợp lý, `shortCode` dạng '01', '02', ... "
            "Không sinh trường `tasks`."
        )

    data = generate_json(SKELETON_SYSTEM_PROMPT, user_prompt, temperature=0.25)
    raw_modules = data.get("modules", [])
    normalized_modules: List[Dict[str, Any]] = []
    for idx, mod in enumerate(raw_modules):
        if not isinstance(mod, dict):
            continue
        mod.pop("tasks", None)
        mod["shortCode"] = str(mod.get("shortCode") or f"{idx + 1:02d}")
        mod["isGenerated"] = False
        mod["tasks"] = None
        normalized_modules.append(mod)

    return {
        "courseTitle": data.get("courseTitle") or topic,
        "language": data.get("language") or language,
        "modules": normalized_modules,
    }


def validate_module_tasks(tasks: Dict[str, Any]) -> List[str]:
    errors: List[str] = []
    if not isinstance(tasks, dict):
        return ["`tasks` phải là JSON object chứa `theory`, `quiz`, `coding`."]

    theory = tasks.get("theory")
    if not isinstance(theory, dict) or not isinstance(theory.get("cards"), list) or len(theory["cards"]) == 0:
        errors.append("`tasks.theory.cards` phải là danh sách không rỗng.")

    quiz = tasks.get("quiz")
    questions = quiz.get("questions") if isinstance(quiz, dict) else None
    if not isinstance(questions, list) or len(questions) == 0:
        errors.append("`tasks.quiz.questions` phải là danh sách không rỗng.")
    else:
        for idx, q in enumerate(questions, start=1):
            if not isinstance(q, dict):
                errors.append(f"Câu quiz #{idx} không hợp lệ.")
                continue
            options = q.get("options")
            if not isinstance(options, list) or len(options) < 2:
                errors.append(f"Câu quiz #{idx} phải có ít nhất 2 phương án.")
                continue
            correct_count = sum(1 for opt in options if isinstance(opt, dict) and opt.get("isCorrect") is True)
            if correct_count != 1:
                errors.append(f"Câu quiz #{idx} phải có đúng 1 đáp án `isCorrect: true` (hiện có {correct_count}).")

    coding = tasks.get("coding")
    if not isinstance(coding, dict):
        errors.append("Thiếu object `tasks.coding`.")
    else:
        starter_code = str(coding.get("starterCode") or "")
        if "TODO" not in starter_code.upper():
            errors.append("`coding.starterCode` phải chứa `// TODO` và không được viết sẵn lời giải.")
        if VLA_PATTERN.search(starter_code):
            errors.append("`coding.starterCode` chứa VLA kiểu `int arr[n]`; bắt buộc thay bằng `std::vector`.")

        problem = coding.get("problem")
        examples = problem.get("examples") if isinstance(problem, dict) else None
        if not isinstance(examples, list) or len(examples) == 0:
            errors.append("`coding.problem.examples` không được rỗng.")

        test_cases = coding.get("testCases")
        if not isinstance(test_cases, list) or len(test_cases) == 0:
            errors.append("`coding.testCases` không được rỗng.")

    return errors


def generate_module_tasks(
    course_title: str,
    module_meta: Dict[str, Any],
    language: str = "C++",
    max_retries: int = 1,
) -> Tuple[Dict[str, Any], int, List[str]]:
    base_user_prompt = (
        f"Khóa học: {course_title} ({language}).\n"
        f"Metadata module cần sinh chi tiết:\n{json.dumps(module_meta, ensure_ascii=False, indent=2)}\n\n"
        "Hãy sinh trọn bộ `tasks` (`theory` có 2-3 cards, `quiz` có 2-3 questions, `coding` có 2 examples và 2-3 testCases độc lập) "
        "tuân thủ tuyệt đối mọi quy tắc trong system prompt."
    )

    data = generate_json(MODULE_DETAIL_SYSTEM_PROMPT, base_user_prompt, temperature=0.25)
    tasks = data.get("tasks") if isinstance(data.get("tasks"), dict) else data
    errors = validate_module_tasks(tasks)

    retries_used = 0
    while errors and retries_used < max_retries:
        retries_used += 1
        retry_prompt = (
            f"{base_user_prompt}\n\n"
            f"JSON lần trước bị lỗi validation sau:\n"
            + "\n".join(f"- {err}" for err in errors)
            + f"\n\nJSON cũ cần sửa:\n{json.dumps({'tasks': tasks}, ensure_ascii=False)}\n\n"
            "Hãy sửa triệt để toàn bộ các lỗi trên và trả về JSON object hợp lệ chứa khóa `tasks`."
        )
        data = generate_json(MODULE_DETAIL_SYSTEM_PROMPT, retry_prompt, temperature=0.2)
        tasks = data.get("tasks") if isinstance(data.get("tasks"), dict) else data
        errors = validate_module_tasks(tasks)

    return tasks, retries_used, errors
