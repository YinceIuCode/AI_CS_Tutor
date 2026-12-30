import json
import pytest
from fastapi.testclient import TestClient

from modules.api.__main__ import app
from modules.authenticate import security
from modules.authenticate.security import create_access_token
from modules import tutor as tutor_module
from services.database import DatabaseService


@pytest.fixture(autouse=True)
def _reset_state(monkeypatch):
    DatabaseService.reset_default_instance()
    tutor_module._CHALLENGE_HINT_USAGE.clear()
    monkeypatch.setattr(security, "JWT_SECRET_KEY", "test-secret-key-for-tutor-chat-32b")
    monkeypatch.setattr(security, "JWT_ALGORITHM", "HS256")
    hints_used: dict[tuple[str, str, str], int] = {}
    monkeypatch.setattr(
        DatabaseService,
        "get_task_hints_used",
        staticmethod(lambda uid, nid, tt: hints_used.get((uid, nid, tt), 0)),
    )

    def _inc_used(uid, nid, tt):
        key = (uid, nid, tt)
        hints_used[key] = hints_used.get(key, 0) + 1
        return hints_used[key]

    monkeypatch.setattr(DatabaseService, "increment_task_hints_used", staticmethod(_inc_used))
    monkeypatch.setattr(DatabaseService, "get_user_hint_tokens", staticmethod(lambda uid, **_kw: 5))
    monkeypatch.setattr(DatabaseService, "spend_user_hint_token", staticmethod(lambda uid, **_kw: (True, 4)))
    yield
    tutor_module._CHALLENGE_HINT_USAGE.clear()
    DatabaseService.reset_default_instance()


@pytest.fixture
def client():
    return TestClient(app)


def _student_headers(monkeypatch) -> dict[str, str]:
    user_record = {
        "id": "student-zero-1",
        "email": "student@example.com",
        "full_name": "Test Student",
        "role": "student",
        "account_type": "registered",
        "is_active": True,
    }
    monkeypatch.setattr(
        DatabaseService,
        "get_user_by_id",
        staticmethod(lambda uid: user_record if uid == "student-zero-1" else None),
    )
    token = create_access_token("student-zero-1", "student@example.com", "student")
    return {"Authorization": f"Bearer {token}"}


def test_tutor_chat_requires_authentication(client):
    resp = client.post(
        "/api/tutor/chat",
        json={
            "node_id": "avl-tree",
            "task_type": "coding",
            "mode": "hint",
            "tier": 1,
        },
    )
    assert resp.status_code == 401


@pytest.mark.parametrize("tier", [None, 1, 2, 3])
def test_tutor_chat_streams_natural_progressive_hint_with_live_coding_context(
    client, monkeypatch, tier
):
    headers = _student_headers(monkeypatch)
    captured_messages: list[dict[str, str]] = []

    monkeypatch.setattr(
        tutor_module,
        "_fetch_node_and_rag_chunks_sync",
        lambda node_id, query: (
            {
                "id": node_id,
                "label": "AVL Tree",
                "description": "Self-balancing binary search tree",
                "target_complexity": "O(log N)",
            },
            [{"content": "Balance Factor = height(left) - height(right)", "page_number": 14}],
        ),
    )

    async def _fake_stream(messages):
        captured_messages.extend(messages)
        yield "Think about "
        yield "`balanceFactor`."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_stream)

    history = [
        {"role": "user" if i % 2 == 0 else "assistant", "content": f"Turn {i}"}
        for i in range(12)
    ]
    monkeypatch.setattr(
        DatabaseService,
        "get_tutor_history",
        staticmethod(lambda uid, nid, tt: {"messages": history, "unlocked_tier": 1}),
    )

    payload = {
        "node_id": "avl-tree",
        "task_type": "coding",
        "mode": "hint",
        "history": history,
        "user_code": "Node* rotateRight(Node* y) { return y->left; }",
        "stderr": "Segmentation fault (core dumped) at line 1",
        "test_results": [{"index": 1, "passed": False, "expected": "20", "actual": ""}],
    }
    if tier is not None:
        payload["tier"] = tier

    resp = client.post(
        "/api/tutor/chat",
        headers=headers,
        json=payload,
    )

    assert resp.status_code == 200
    assert "text/event-stream" in resp.headers.get("content-type", "")

    body_text = resp.text
    assert '"type": "token"' in body_text
    assert "Think about " in body_text
    assert "`balanceFactor`." in body_text
    assert "event: done" in body_text

    assert len(captured_messages) == 10  # 1 system + 8 capped history + 1 user
    system_prompt = captured_messages[0]["content"]
    assert "STRICT ZERO-SPOILER" in system_prompt
    assert "ANTI-PARROTING" in system_prompt
    assert "ANTI-SYCOPHANCY" in system_prompt
    assert "LANGUAGE SYNC" in system_prompt
    assert "Natural Progressive Hinting" in system_prompt
    assert "Node* rotateRight(Node* y)" in system_prompt
    assert "Segmentation fault (core dumped)" in system_prompt
    assert "Balance Factor = height(left) - height(right)" in system_prompt


def test_tutor_chat_differentiates_theory_and_quiz_policies(client, monkeypatch):
    headers = _student_headers(monkeypatch)
    captured_prompts: dict[str, str] = {}

    monkeypatch.setattr(
        tutor_module,
        "_fetch_node_and_rag_chunks_sync",
        lambda node_id, query: (
            {"id": node_id, "label": "Kiến trúc Bo mạch chủ", "description": "Bus dữ liệu và Chipset"},
            [{"content": "Bus dữ liệu truyền tín hiệu giữa CPU, RAM và chipset.", "page_number": 5}],
        ),
    )

    for task_type in ("theory", "quiz"):
        async def _fake_stream(messages, _t=task_type):
            captured_prompts[_t] = messages[0]["content"]
            yield "ok"

        monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_stream)
        resp = client.post(
            "/api/tutor/chat",
            headers=headers,
            json={
                "node_id": "motherboard",
                "task_type": task_type,
                "mode": "chat",
                "message": "Mình chưa rõ bus dữ liệu hoạt động thế nào",
            },
        )
        assert resp.status_code == 200

    assert "TASK POLICY (THEORY)" in captured_prompts["theory"]
    assert "NEVER bounce X back" in captured_prompts["theory"]
    assert "TASK POLICY (QUIZ — STRICT ZERO-SPOILER)" in captured_prompts["quiz"]
    assert "Never reveal, confirm, or hint directly at the correct option" in captured_prompts["quiz"]


def test_tutor_history_persists_caps_at_24_and_resets_single_key(client, monkeypatch):
    headers = _student_headers(monkeypatch)
    progress_row: dict = {
        "user_id": "student-zero-1",
        "completed_tasks": {"avl-tree-task-1": True},
        "quiz_answers": {"q1": "A"},
        "code_drafts": {"avl-tree-task-3": "int main() {}"},
        "hints_remaining": {"default": 3},
        "tutor_state": {
            "avl-tree:theory": {
                "unlocked_tier": 1,
                "messages": [{"id": "t1", "role": "assistant", "tier": 1, "content": "Theory hint"}],
            },
            "avl-tree:coding": {
                "unlocked_tier": 1,
                "messages": [
                    {"id": f"m{i}", "role": "user" if i % 2 == 0 else "assistant", "content": f"old {i}"}
                    for i in range(23)
                ],
            },
        },
    }

    db = DatabaseService._get_default_instance()
    monkeypatch.setattr(db, "get_user_progress", lambda uid: progress_row if uid == "student-zero-1" else None)

    def _fake_update_one(op_name, query_fn):
        class _FakeTable:
            def update(self, patch):
                progress_row.update(patch)
                return self

            def eq(self, col, val):
                return self

        class _FakeClient:
            def table(self, name):
                assert name == "user_progress"
                return _FakeTable()

        query_fn(_FakeClient())
        return True

    monkeypatch.setattr(db, "_update_one", _fake_update_one)
    monkeypatch.setattr(
        tutor_module,
        "_fetch_node_and_rag_chunks_sync",
        lambda node_id, query: ({"id": node_id, "label": "AVL Tree"}, []),
    )

    async def _fake_stream(messages):
        yield "Check left child pointer."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_stream)

    resp_hint = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "avl-tree",
            "task_type": "coding",
            "mode": "hint",
            "tier": 2,
        },
    )
    assert resp_hint.status_code == 200

    resp_chat = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "avl-tree",
            "task_type": "coding",
            "mode": "chat",
            "message": "Why does rotateRight crash?",
        },
    )
    assert resp_chat.status_code == 200

    get_resp = client.get(
        "/api/tutor/history",
        params={"node_id": "avl-tree", "task_type": "coding"},
        headers=headers,
    )
    assert get_resp.status_code == 200
    body = get_resp.json()
    assert body["unlocked_tier"] == 2
    assert len(body["messages"]) == 24
    assert body["messages"][-2]["role"] == "user"
    assert body["messages"][-2]["content"] == "Why does rotateRight crash?"
    assert body["messages"][-1]["role"] == "assistant"
    assert body["messages"][-1]["content"] == "Check left child pointer."

    assert progress_row["completed_tasks"] == {"avl-tree-task-1": True}
    assert progress_row["code_drafts"] == {"avl-tree-task-3": "int main() {}"}

    del_resp = client.delete(
        "/api/tutor/history",
        params={"node_id": "avl-tree", "task_type": "coding"},
        headers=headers,
    )
    assert del_resp.status_code == 200
    assert del_resp.json()["cleared"] is True

    after_del = client.get(
        "/api/tutor/history",
        params={"node_id": "avl-tree", "task_type": "coding"},
        headers=headers,
    )
    assert after_del.json()["unlocked_tier"] == 0
    assert after_del.json()["messages"] == []

    other_key = client.get(
        "/api/tutor/history",
        params={"node_id": "avl-tree", "task_type": "theory"},
        headers=headers,
    )
    assert other_key.json()["unlocked_tier"] == 1
    assert len(other_key.json()["messages"]) == 1


def test_tutor_chat_defaults_to_strong_llm_model(client, monkeypatch, capsys):
    headers = _student_headers(monkeypatch)
    monkeypatch.delenv("TUTOR_LLM_TARGET", raising=False)
    monkeypatch.setattr(
        tutor_module,
        "_fetch_node_and_rag_chunks_sync",
        lambda node_id, query: ({"id": node_id, "label": "AVL Tree"}, []),
    )

    called = {"strong": 0, "fast": 0}

    async def _fake_strong(messages):
        called["strong"] += 1
        yield "Strong 27B response."

    async def _fake_fast(messages):
        called["fast"] += 1
        yield "Fast 7B response."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_strong)
    monkeypatch.setattr(tutor_module, "stream_fast_llm_tokens", _fake_fast)

    resp = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "avl-tree",
            "task_type": "theory",
            "mode": "chat",
            "message": "Explain AVL balance factor",
        },
    )
    assert resp.status_code == 200
    assert "Strong 27B response." in resp.text
    assert called["strong"] == 1
    assert called["fast"] == 0
    stdout = capsys.readouterr().out
    assert "[Tutor] model=" in stdout
    assert "node=avl-tree mode=chat" in stdout


def test_tutor_chat_falls_back_to_fast_model_on_strong_error(client, monkeypatch, capsys):
    headers = _student_headers(monkeypatch)
    monkeypatch.delenv("TUTOR_LLM_TARGET", raising=False)
    monkeypatch.setattr(
        tutor_module,
        "_fetch_node_and_rag_chunks_sync",
        lambda node_id, query: ({"id": node_id, "label": "AVL Tree"}, []),
    )

    called = {"strong": 0, "fast": 0}

    async def _failing_strong(messages):
        called["strong"] += 1
        raise RuntimeError("429 Too Many Requests")
        yield ""

    async def _fake_fast(messages):
        called["fast"] += 1
        yield "Fallback 7B guidance."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _failing_strong)
    monkeypatch.setattr(tutor_module, "stream_fast_llm_tokens", _fake_fast)

    resp = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "avl-tree",
            "task_type": "coding",
            "mode": "hint",
            "tier": 1,
        },
    )
    assert resp.status_code == 200
    assert "Fallback 7B guidance." in resp.text
    assert "event: done" in resp.text
    assert called["strong"] == 1
    assert called["fast"] == 1
    stdout = capsys.readouterr().out
    assert "[Tutor] Fallback to FAST_LLM_MODEL: 429 Too Many Requests" in stdout


def test_tutor_chat_injects_sibling_nodes_and_scope_guardrail(client, monkeypatch):
    headers = _student_headers(monkeypatch)
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_nodes",
        staticmethod(
            lambda: [
                {"id": "n-01", "group_id": "grp-cs", "short_code": "01", "label": "Tổng quan Hệ thống Máy tính", "sequence_order": 1},
                {"id": "n-05", "group_id": "grp-cs", "short_code": "05", "label": "Kiến trúc LEGv8", "sequence_order": 5},
                {"id": "n-06", "group_id": "grp-cs", "short_code": "06", "label": "Thiết kế CPU LEGv8", "sequence_order": 6},
                {"id": "other-01", "group_id": "grp-dsa", "short_code": "01", "label": "AVL Tree", "sequence_order": 1},
            ]
        ),
    )
    monkeypatch.setattr(
        tutor_module,
        "embed_text_cpu",
        lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("skip embed")),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda gid: {"id": gid, "user_id": "student-zero-1"} if gid == "grp-cs" else None),
    )
    monkeypatch.setattr(DatabaseService, "get_documents_by_group", staticmethod(lambda gid: []))

    captured_system: list[str] = []

    async def _fake_strong(messages):
        captured_system.append(messages[0]["content"])
        yield "LEGv8 sẽ được học ở node 05."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_strong)

    resp = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "n-01",
            "task_type": "theory",
            "mode": "chat",
            "message": "LEGv8 là gì?",
        },
    )
    assert resp.status_code == 200
    assert len(captured_system) == 1
    prompt = captured_system[0]

    assert "OTHER NODES IN THIS ROADMAP:" in prompt
    assert "- 05: Kiến trúc LEGv8" in prompt
    assert "- 06: Thiết kế CPU LEGv8" in prompt
    assert "- 01: Tổng quan Hệ thống Máy tính" not in prompt
    assert "AVL Tree" not in prompt
    assert "SCOPE GUARDRAIL" in prompt
    assert "Level 1" in prompt
    assert "Level 2" in prompt
    assert "Level 3" in prompt


def test_tutor_chat_handles_node_without_group_id_gracefully(client, monkeypatch):
    headers = _student_headers(monkeypatch)
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_nodes",
        staticmethod(
            lambda: [
                {"id": "legacy-avl", "group_id": None, "short_code": "08", "label": "AVL Tree"},
            ]
        ),
    )

    captured_system: list[str] = []

    async def _fake_strong(messages):
        captured_system.append(messages[0]["content"])
        yield "Balance factor explanation."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_strong)

    resp = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "legacy-avl",
            "task_type": "theory",
            "mode": "chat",
            "message": "What is AVL balance factor?",
        },
    )
    assert resp.status_code == 200
    assert len(captured_system) == 1
    prompt = captured_system[0]
    assert "OTHER NODES IN THIS ROADMAP:" not in prompt
    assert "SCOPE GUARDRAIL" in prompt


def test_tutor_chat_switches_to_post_answer_explanation_when_quiz_correct_or_completed(client, monkeypatch):
    headers = _student_headers(monkeypatch)
    monkeypatch.setattr(DatabaseService, "get_roadmap_nodes", staticmethod(lambda: []))
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(lambda uid: {"completed_tasks": {"stack-node-task-2": True}}),
    )

    captured_prompts: list[str] = []

    async def _fake_strong(messages):
        captured_prompts.append(messages[0]["content"])
        yield "Option B is correct because..."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_strong)

    for ctx in (
        {
            "questionIndex": 1,
            "questionText": "Which operation has O(1) time complexity on a stack?",
            "options": [{"id": "A", "text": "Search"}, {"id": "B", "text": "Push"}],
            "selectedOption": "B",
            "isAnswered": True,
            "isCorrect": True,
            "quizCompleted": False,
        },
        {
            "questionIndex": 1,
            "questionText": "Which operation has O(1) time complexity on a stack?",
            "options": [{"id": "A", "text": "Search"}, {"id": "B", "text": "Push"}],
            "selectedOption": "B",
            "isAnswered": True,
            "isCorrect": False,
            "quizCompleted": True,
        },
    ):
        resp = client.post(
            "/api/tutor/chat",
            headers=headers,
            json={
                "node_id": "stack-node",
                "task_type": "quiz",
                "mode": "chat",
                "message": "Tại sao câu 2 chọn B vậy?",
                "quizContext": ctx,
            },
        )
        assert resp.status_code == 200

    assert len(captured_prompts) == 2
    for prompt in captured_prompts:
        assert "POST-ANSWER EXPLANATION" in prompt
        assert "Zero-Spoiler mode is OFF" in prompt
        assert "TASK POLICY (QUIZ — STRICT ZERO-SPOILER)" not in prompt
        assert "DO NOT reveal the correct option" not in prompt


def test_tutor_chat_quiz_without_quiz_context_stays_backwards_compatible(client, monkeypatch):
    headers = _student_headers(monkeypatch)
    monkeypatch.setattr(DatabaseService, "get_roadmap_nodes", staticmethod(lambda: []))

    captured_prompts: list[str] = []

    async def _fake_strong(messages):
        captured_prompts.append(messages[0]["content"])
        yield "Think about LIFO order."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_strong)

    resp = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "stack-node",
            "task_type": "quiz",
            "mode": "chat",
            "message": "Cho mình gợi ý câu này với",
            "quiz_question": {"prompt": "Stack order?", "options": [{"id": "A", "text": "LIFO"}]},
        },
    )
    assert resp.status_code == 200
    assert len(captured_prompts) == 1
    assert "STRICT ZERO-SPOILER" in captured_prompts[0]
    assert "DO NOT reveal the correct option" in captured_prompts[0]
    assert "NEVER falsely claim they answered wrong" in captured_prompts[0]


def test_tutor_chat_quiz_strips_answer_spoilers_and_enforces_anti_guessing_probe(client, monkeypatch):
    headers = _student_headers(monkeypatch)
    monkeypatch.setattr(DatabaseService, "get_roadmap_nodes", staticmethod(lambda: []))

    captured_prompts: list[str] = []

    async def _fake_strong(messages):
        captured_prompts.append(messages[0]["content"])
        yield "Hãy kiểm tra lại công thức trong slide và thử chọn trực tiếp trên giao diện Quiz nhé."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_strong)

    resp_ctx = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "stack-node",
            "task_type": "quiz",
            "mode": "chat",
            "message": "Đáp án C đúng không?",
            "quizContext": {
                "questionIndex": 2,
                "questionText": "What is the time complexity of stack push?",
                "options": [
                    {"id": "A", "text": "O(n)", "isCorrect": False, "explanation": "SECRET_EXPL_A"},
                    {"id": "B", "text": "O(log n)", "is_correct": False},
                    {"id": "C", "text": "O(1)", "isCorrect": True, "explanation": "SECRET_EXPL_C"},
                ],
                "selectedOption": None,
                "isAnswered": False,
                "isCorrect": False,
                "quizCompleted": False,
            },
        },
    )
    assert resp_ctx.status_code == 200

    resp_legacy = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "stack-node",
            "task_type": "quiz",
            "mode": "chat",
            "message": "A hay B đúng?",
            "quiz_question": {
                "prompt": "Which data structure is LIFO?",
                "options": [
                    {"id": "A", "text": "Queue", "isCorrect": False},
                    {"id": "B", "text": "Stack", "isCorrect": True},
                ],
                "correctAnswer": "B",
                "correctIndex": 1,
                "correctOption": "B",
                "explanation": "SECRET_LEGACY_EXPLANATION",
            },
        },
    )
    assert resp_legacy.status_code == 200

    assert len(captured_prompts) == 2

    ctx_prompt = captured_prompts[0]
    assert "STRICT ZERO-SPOILER" in ctx_prompt
    assert "ANTI-GUESSING PROBE" in ctx_prompt
    assert "NEVER confirm OR deny any option letter" in ctx_prompt
    assert "What is the time complexity of stack push?" in ctx_prompt
    assert "O(1)" in ctx_prompt
    assert "SECRET_EXPL_A" not in ctx_prompt
    assert "SECRET_EXPL_C" not in ctx_prompt
    assert '"isCorrect": true' not in ctx_prompt.lower()
    assert '"is_correct"' not in ctx_prompt.lower()

    legacy_prompt = captured_prompts[1]
    assert "ANTI-GUESSING PROBE" in legacy_prompt
    assert "Which data structure is LIFO?" in legacy_prompt
    assert "Stack" in legacy_prompt
    assert "correctAnswer" not in legacy_prompt
    assert "correctIndex" not in legacy_prompt
    assert "correctOption" not in legacy_prompt
    assert "SECRET_LEGACY_EXPLANATION" not in legacy_prompt
    assert '"isCorrect"' not in legacy_prompt


def test_tutor_chat_coding_post_ac_review_and_zero_spoiler_modes(client, monkeypatch):
    headers = _student_headers(monkeypatch)
    monkeypatch.setattr(DatabaseService, "get_roadmap_nodes", staticmethod(lambda: []))
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(lambda uid: {"completed_tasks": {"arrays-node-task-3": True}}),
    )

    captured_prompts: list[str] = []

    async def _fake_strong(messages):
        captured_prompts.append(messages[0]["content"])
        yield "Great job! Time complexity is O(N)."

    monkeypatch.setattr(tutor_module, "stream_strong_llm_tokens", _fake_strong)

    ac_resp = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "arrays-node",
            "task_type": "coding",
            "mode": "chat",
            "message": "Code mình có tối ưu hơn được không?",
            "user_code": "#include <iostream>\nint main(){return 0;}",
            "codingContext": {
                "verdict": "AC",
                "status": "success",
                "passedAll": True,
                "passedCount": 4,
                "totalCount": 4,
                "runtimeMs": 12,
                "memoryMb": "3.4 MB",
            },
        },
    )
    assert ac_resp.status_code == 200

    wa_resp = client.post(
        "/api/tutor/chat",
        headers=headers,
        json={
            "node_id": "arrays-node",
            "task_type": "coding",
            "mode": "chat",
            "message": "Sao bài mình bị WA vậy?",
            "user_code": "#include <iostream>\nint main(){std::cout << 0;}",
            "codingContext": {
                "verdict": "WA",
                "status": "failed",
                "passedAll": False,
                "passedCount": 1,
                "totalCount": 3,
                "stderr": "runtime warning: off-by-one",
                "testResults": [
                    {"index": 1, "label": "Sample 1", "passed": False, "input": "5", "expected": "10", "actual": "0"},
                    {"index": 2, "label": "Hidden 1", "passed": False, "hidden": True, "input": "SECRET_HIDDEN", "expected": "SECRET_EXP"},
                ],
            },
        },
    )
    assert wa_resp.status_code == 200

    assert len(captured_prompts) == 2

    ac_prompt = captured_prompts[0]
    assert "POST-AC CODE REVIEW" in ac_prompt
    assert "Zero-Spoiler mode is OFF" in ac_prompt
    assert "Big-O" in ac_prompt
    assert "TASK POLICY (CODING — STRICT ZERO-SPOILER)" not in ac_prompt

    wa_prompt = captured_prompts[1]
    assert "CODING — STRICT ZERO-SPOILER" in wa_prompt
    assert "POST-AC CODE REVIEW" not in wa_prompt
    assert "runtime warning: off-by-one" in wa_prompt
    assert "Sample 1" in wa_prompt
    assert "SECRET_HIDDEN" not in wa_prompt
    assert "SECRET_EXP" not in wa_prompt






