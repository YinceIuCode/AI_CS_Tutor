import json
import re
from typing import Any, Dict, List, Optional, Tuple

from core.llm_client import generate_json
from services.ai.language_policy import LANGUAGE_POLICY_CONTENT

VLA_PATTERN = re.compile(
    r"\b(?:(?:unsigned|signed|long|short)\s+)*"
    r"(?:int|long|short|char|float|double|bool|size_t)\s+"
    r"[A-Za-z_]\w*\s*\[\s*[A-Za-z_]\w*\s*\]"
)

SKELETON_SYSTEM_PROMPT = f"""You are a Computer Science curriculum architect for OffByOne.
Return ONLY a single valid JSON object (do not wrap in markdown ```json).
NEVER generate a `tasks` field at this stage — only generate the roadmap skeleton.
{LANGUAGE_POLICY_CONTENT}

Required JSON schema:
{{
  "courseTitle": "string",
  "language": "C++",
  "modules": [
    {{
      "id": "slug-id",
      "shortCode": "01",
      "label": "Module title",
      "difficulty": "Easy | Medium | Hard",
      "target_complexity": "O(N)",
      "prerequisites": [],
      "description": "Concise 1-2 sentence module objective",
      "socratic_profile": {{
        "primarySlideReference": "Short slide reference",
        "keyInvariants": ["Core invariant 1", "Core invariant 2"]
      }}
    }}
  ]
}}"""

MODULE_DETAIL_SYSTEM_PROMPT = f"""You are a Computer Science & C++17 instructor for OffByOne.
Return ONLY a single valid JSON object containing the `"tasks"` key (do not wrap in markdown ```json).
{LANGUAGE_POLICY_CONTENT}

MANDATORY RULES:
1. If `label` spans two topics (e.g. `Arrays & Strings`, `Stacks & Queues`), both `theory` (`cards`) and `quiz` (`questions`) MUST cover both topics thoroughly.
2. Every `quiz` question must be self-contained inside `questionPrompt` (never ask vague questions or reference code not shown in the prompt). Each question has 4 options A, B, C, D with EXACTLY 1 `isCorrect: true`, and distinct distractors (no synonyms like LIFO vs FILO).
3. C++17 `starterCode` MUST include all required headers (`<iostream>`, `<vector>`, `<string>`, ...), NEVER use VLAs (`int arr[n];` — always use `std::vector`), use `std::getline` for inputs with spaces, and ONLY provide empty target function signature(s) with `// TODO: Your code here` + 1 default `return` (if non-`void`) plus I/O in `main()` — NEVER pre-solve with solution `if`/`else`, loops, or recursive calls. FORBID trivial string-classification or echo-input problems; require a real algorithmic/data-structure problem matching the module topic.
4. All `examples` and `testCases` must be self-contained and match `inputFormat`, `outputFormat`, and `starterCode` 100%.
5. `difficulty` in `coding.problem` MUST be a standard English value (`Easy`, `Medium`, or `Hard`) matching actual problem difficulty.
6. Wrap EVERY mathematical formula or LaTeX expression in questions, options, and explanations inside `$ ... $` (inline) or `$$ ... $$` (block) — NEVER output bare LaTeX without `$` delimiters; inside JSON strings, ALWAYS escape backslashes as `\\\\`.

Required JSON schema:
{{
  "tasks": {{
    "theory": {{
      "id": "<module-id>-task-1",
      "type": "theory",
      "title": "Theory lesson title",
      "summaryLead": "Core summary paragraph",
      "cards": [
        {{
          "badge": "01",
          "title": "Key concept",
          "detail": "Clear explanation covering memory behavior and complexity",
          "tag": "Short tag"
        }}
      ],
      "socraticCheck": "Thought-provoking Socratic check question"
    }},
    "quiz": {{
      "id": "<module-id>-task-2",
      "type": "quiz",
      "title": "Quiz title",
      "questions": [
        {{
          "questionPrompt": "Self-contained question prompt",
          "options": [
            {{ "id": "A", "text": "Option A", "isCorrect": true }},
            {{ "id": "B", "text": "Option B", "isCorrect": false }},
            {{ "id": "C", "text": "Option C", "isCorrect": false }},
            {{ "id": "D", "text": "Option D", "isCorrect": false }}
          ],
          "explanation": "Concise explanation of why the correct option is right"
        }}
      ]
    }},
    "coding": {{
      "id": "<module-id>-task-3",
      "type": "coding",
      "title": "C++ coding challenge title",
      "language": "C++",
      "fileName": "solution.cpp",
      "problem": {{
        "title": "Problem title",
        "difficulty": "Easy | Medium | Hard",
        "description": "Detailed problem statement",
        "inputFormat": "Input format specification",
        "outputFormat": "Output format specification",
        "examples": [
          {{
            "input": "Sample input 1",
            "output": "Sample output 1",
            "explanation": "Brief explanation"
          }}
        ],
        "constraints": ["Constraint 1", "Constraint 2"]
      }},
      "starterCode": "#include <iostream>\\n#include <vector>\\nusing namespace std;\\n\\nint main() {{\\n    // TODO: Write your solution here\\n    return 0;\\n}}",
      "testCases": [
        {{
          "label": "Test Case #1",
          "input": "Sample input",
          "expectedOutput": "Expected output",
          "isPublic": true
        }}
      ]
    }}
  }}
}}"""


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
            f"Generate a Roadmap skeleton for the course '{topic}' using {language} with exactly "
            f"{len(target_modules)} modules in order: {modules_spec}. "
            "Set logical sequential `prerequisites`, `shortCode` as '01', '02', ... "
            "Do NOT generate a `tasks` field."
        )
    else:
        user_prompt = (
            f"Generate a Roadmap skeleton for the course '{topic}' using {language} with exactly "
            f"{module_count} modules progressing from beginner to advanced. "
            "Set logical `prerequisites`, `shortCode` as '01', '02', ... "
            "Do NOT generate a `tasks` field."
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
