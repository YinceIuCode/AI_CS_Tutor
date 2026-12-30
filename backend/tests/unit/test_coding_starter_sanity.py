from __future__ import annotations

from modules.lecture.roadmap import _sanitize_coding_content
from services.database import DatabaseService
from services.rag import roadmap_pipeline


def test_sanitize_starter_code_strips_presolved_if_else_and_transform_helper():
    leaked = (
        "#include <iostream>\n"
        "#include <string>\n"
        "#include <algorithm>\n"
        "using namespace std;\n\n"
        "string classify(string s) {\n"
        "    // TODO: implement\n"
        "    std::transform(s.begin(), s.end(), s.begin(), ::tolower);\n"
        '    if (s == "direct") return "Direct";\n'
        '    else if (s == "indirect") return "Indirect";\n'
        '    return "Unknown";\n'
        "}\n\n"
        "int main() {\n"
        "    string s;\n"
        "    getline(cin, s);\n"
        "    cout << classify(s) << endl;\n"
        "    return 0;\n"
        "}\n"
    )

    cleaned = roadmap_pipeline.sanitize_starter_code(leaked)

    assert "std::transform" not in cleaned
    assert 'if (s == "direct")' not in cleaned
    assert "// TODO: Your code here" in cleaned
    assert 'return "";' in cleaned
    assert "getline(cin, s);" in cleaned
    assert "cout << classify(s) << endl;" in cleaned


def test_sanitize_starter_code_strips_presolved_recursive_function():
    leaked = (
        "#include <iostream>\n"
        "long long factorial(int n) {\n"
        "    // TODO: Your code here\n"
        "    if (n <= 1) return 1;\n"
        "    return n * factorial(n - 1);\n"
        "}\n"
        "int main() {\n"
        "    int n;\n"
        "    std::cin >> n;\n"
        "    std::cout << factorial(n) << '\\n';\n"
        "    return 0;\n"
        "}\n"
    )

    cleaned = roadmap_pipeline.sanitize_starter_code(leaked)

    assert "if (n <= 1)" not in cleaned
    assert "n * factorial(n - 1)" not in cleaned
    assert "// TODO: Your code here" in cleaned
    assert "return 0;" in cleaned
    assert "std::cin >> n;" in cleaned


def test_sanitize_starter_code_strips_presolved_loop_inside_main_after_todo():
    leaked = (
        "#include <iostream>\n"
        "int main() {\n"
        "    int n;\n"
        "    std::cin >> n;\n"
        "    // TODO: compute sum\n"
        "    long long sum = 0;\n"
        "    for (int i = 1; i <= n; ++i) sum += i;\n"
        "    std::cout << sum << '\\n';\n"
        "    return 0;\n"
        "}\n"
    )

    cleaned = roadmap_pipeline.sanitize_starter_code(leaked)

    assert "std::cin >> n;" in cleaned
    assert "for (int i = 1;" not in cleaned
    assert "// TODO: Your code here" in cleaned


def test_sanitize_starter_code_keeps_clean_empty_skeleton_intact():
    clean = (
        "#include <iostream>\n"
        "#include <vector>\n\n"
        "std::vector<int> twoSum(const std::vector<int>& nums, int target) {\n"
        "    // TODO: Your code here\n"
        "    return {};\n"
        "}\n\n"
        "int main() {\n"
        "    int n, target;\n"
        "    std::cin >> n >> target;\n"
        "    return 0;\n"
        "}\n"
    )

    assert roadmap_pipeline.sanitize_starter_code(clean) == clean


def test_generate_coding_task_enforces_prompt_rules_sanitizes_starter_and_hides_solution(monkeypatch):
    group_id = "dddddddd-1111-2222-3333-444444444444"
    node_id = "dddddddd_recursion"
    node = {
        "id": node_id,
        "group_id": group_id,
        "label": "Recursion",
        "description": "Recursive algorithms and call stack",
        "socratic_profile": {"has_coding": True, "expected_task_types": ["coding"]},
    }
    saved_tasks: list[dict] = []
    captured_coding_prompts: list[tuple[str, str]] = []

    monkeypatch.setattr(DatabaseService, "get_group_by_id", staticmethod(lambda gid: {"id": gid, "name": "CS101"}))
    monkeypatch.setattr(DatabaseService, "get_roadmap_node_by_id", staticmethod(lambda nid: node))
    monkeypatch.setattr(
        DatabaseService,
        "get_tasks_by_node_id",
        staticmethod(
            lambda nid: [
                {"id": f"{node_id}-task-1", "task_type": "theory", "content": {"markdownContent": "T"}},
                {"id": f"{node_id}-task-2", "task_type": "quiz", "content": {"questions": []}},
            ]
        ),
    )
    monkeypatch.setattr(DatabaseService, "get_documents_by_group", staticmethod(lambda gid: []))
    monkeypatch.setattr(DatabaseService, "match_group_chunks", staticmethod(lambda *a, **k: []))
    monkeypatch.setattr(roadmap_pipeline, "embed_batch", lambda texts: [[0.1] * 4 for _ in texts])
    monkeypatch.setattr(
        DatabaseService,
        "create_tasks",
        staticmethod(lambda rows: saved_tasks.extend(rows) or True),
    )

    async def _fake_acall_json(sys_prompt, user_prompt, **_kwargs):
        captured_coding_prompts.append((sys_prompt, user_prompt))
        return {
            "title": "Recursive Power",
            "language": "C++",
            "problemStatement": "Compute a^n recursively.",
            "constraints": ["0 <= n <= 20"],
            "starterCode": (
                "#include <iostream>\n"
                "long long fastPow(long long a, int n) {\n"
                "    // TODO: Your code here\n"
                "    if (n == 0) return 1;\n"
                "    return a * fastPow(a, n - 1);\n"
                "}\n"
                "int main() {\n"
                "    long long a; int n;\n"
                "    std::cin >> a >> n;\n"
                "    std::cout << fastPow(a, n) << '\\n';\n"
                "    return 0;\n"
                "}\n"
            ),
            "reference_solution": (
                "#include <iostream>\n"
                "long long fastPow(long long a, int n) { return n ? a * fastPow(a, n - 1) : 1; }\n"
                "int main() {\n"
                "    long long a; int n;\n"
                "    std::cin >> a >> n;\n"
                "    std::cout << fastPow(a, n) << '\\n';\n"
                "    return 0;\n"
                "}\n"
            ),
            "testCases": [
                {"label": "Sample 1", "input": "2 3", "expectedOutput": "WRONG", "isPublic": True},
                {"label": "Hidden 1", "input": "3 4", "expectedOutput": "WRONG", "isPublic": False},
            ],
        }

    monkeypatch.setattr(roadmap_pipeline, "acall_llm_json", _fake_acall_json)

    roadmap_pipeline.generate_node_tasks(group_id, node_id, force=False)

    assert len(captured_coding_prompts) == 1
    sys_p, _ = captured_coding_prompts[0]
    assert "FORBID trivial definition-lookup" in sys_p
    assert "ABSOLUTELY NO solution logic inside starterCode" in sys_p

    coding_task = next(t for t in saved_tasks if t["task_type"] == "coding")
    content = dict(coding_task["content"])
    assert "if (n == 0)" not in content["starterCode"]
    assert "a * fastPow(a, n - 1)" not in content["starterCode"]
    assert "// TODO: Your code here" in content["starterCode"]
    assert "referenceSolution" not in content
    assert "reference_solution" not in content
    assert [tc["expectedOutput"] for tc in content["testCases"]] == ["8", "81"]

    _sanitize_coding_content(content)
    assert "referenceSolution" not in content
    assert "reference_solution" not in content
    assert len(content["testCases"]) == 1
