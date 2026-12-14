import json
from unittest.mock import patch

import httpx
import pytest

from services.ai.llm_client import (
    call_llm_json,
    call_llm_text,
    normalize_chat_completions_url,
    parse_llm_json,
    strip_thinking_and_fences,
)


def test_normalize_chat_completions_url():
    assert (
        normalize_chat_completions_url("https://api.example.com/v1")
        == "https://api.example.com/v1/chat/completions"
    )
    assert (
        normalize_chat_completions_url("https://api.example.com/v1/")
        == "https://api.example.com/v1/chat/completions"
    )
    assert (
        normalize_chat_completions_url("https://api.example.com/v1/chat/completions")
        == "https://api.example.com/v1/chat/completions"
    )
    assert (
        normalize_chat_completions_url("https://api.example.com/v1/chat/completions/")
        == "https://api.example.com/v1/chat/completions"
    )


def test_strip_thinking_and_parse_llm_json():
    raw = (
        "<think>\nLet me reason step by step about this DAG...\n"
        "node 1 -> node 2\n</think>\n"
        "```json\n"
        '{"nodes": [{"slug": "intro", "tier": 1}]}\n'
        "```"
    )
    assert strip_thinking_and_fences(raw) == '{"nodes": [{"slug": "intro", "tier": 1}]}'
    parsed = parse_llm_json(raw)
    assert parsed == {"nodes": [{"slug": "intro", "tier": 1}]}


def test_switch_external_llm_enabled_vs_disabled(monkeypatch):
    monkeypatch.setenv("USE_EXTERNAL_LLM", "true")
    monkeypatch.setenv("EXTERNAL_LLM_BASE_URL", "https://qwen27b.example.com/v1")
    monkeypatch.setenv("EXTERNAL_LLM_API_KEY", "sk-test-27b")
    monkeypatch.setenv("EXTERNAL_LLM_MODEL", "qwen2.5-27b")
    monkeypatch.setenv("EXTERNAL_LLM_FALLBACK_TO_OLLAMA", "true")
    monkeypatch.setenv("LLM_BASE_URL", "http://localhost:11434/v1")

    with (
        patch(
            "services.ai.llm_client._call_external_chat",
            return_value='<think>ok</think>{"ok": true}',
        ) as mock_ext,
        patch("services.ai.llm_client._call_ollama_chat") as mock_ollama,
    ):
        text, provider = call_llm_text("sys", "usr")
        assert provider == "external"
        assert text == '{"ok": true}'
        mock_ext.assert_called_once()
        assert (
            mock_ext.call_args.kwargs["endpoint"]
            == "https://qwen27b.example.com/v1/chat/completions"
        )
        assert mock_ext.call_args.kwargs["api_key"] == "sk-test-27b"
        assert mock_ext.call_args.kwargs["model"] == "qwen2.5-27b"
        mock_ollama.assert_not_called()

    monkeypatch.setenv("USE_EXTERNAL_LLM", "false")
    monkeypatch.setenv("LLM_BASE_URL", "http://localhost:11434/v1")
    with (
        patch("services.ai.llm_client._call_external_chat") as mock_ext,
        patch(
            "services.ai.llm_client._call_ollama_chat",
            return_value='{"from": "ollama"}',
        ) as mock_ollama,
    ):
        data = call_llm_json("sys", "usr")
        assert data == {"from": "ollama"}
        mock_ext.assert_not_called()
        mock_ollama.assert_called_once()


def test_external_llm_failure_falls_back_to_ollama(monkeypatch):
    monkeypatch.setenv("USE_EXTERNAL_LLM", "true")
    monkeypatch.setenv("EXTERNAL_LLM_BASE_URL", "https://qwen27b.example.com/v1/chat/completions")
    monkeypatch.setenv("EXTERNAL_LLM_API_KEY", "sk-test-27b")
    monkeypatch.setenv("EXTERNAL_LLM_MODEL", "qwen2.5-27b")
    monkeypatch.setenv("EXTERNAL_LLM_FALLBACK_TO_OLLAMA", "true")
    monkeypatch.setenv("LLM_BASE_URL", "http://localhost:11434/v1")

    with (
        patch(
            "services.ai.llm_client._call_external_chat",
            side_effect=httpx.ReadTimeout("External API timed out"),
        ) as mock_ext,
        patch(
            "services.ai.llm_client._call_ollama_chat",
            return_value='{"nodes": []}',
        ) as mock_ollama,
    ):
        result = call_llm_json("sys", "usr")
        assert result == {"nodes": []}
        mock_ext.assert_called_once()
        mock_ollama.assert_called_once()


def test_external_llm_failure_raises_when_fallback_disabled(monkeypatch):
    monkeypatch.setenv("USE_EXTERNAL_LLM", "true")
    monkeypatch.setenv("EXTERNAL_LLM_BASE_URL", "https://qwen27b.example.com/v1")
    monkeypatch.setenv("EXTERNAL_LLM_API_KEY", "sk-test-27b")
    monkeypatch.setenv("EXTERNAL_LLM_MODEL", "qwen2.5-27b")
    monkeypatch.setenv("EXTERNAL_LLM_FALLBACK_TO_OLLAMA", "false")

    with (
        patch(
            "services.ai.llm_client._call_external_chat",
            side_effect=httpx.ConnectError("Connection refused"),
        ),
        patch("services.ai.llm_client._call_ollama_chat") as mock_ollama,
    ):
        with pytest.raises(httpx.ConnectError):
            call_llm_json("sys", "usr")
        mock_ollama.assert_not_called()


def test_parse_llm_json_repairs_unescaped_latex_commands():
    raw = (
        '{\n'
        '  "title": "Gradient Descent",\n'
        '  "markdownContent": "Compute $\\partial L / \\partial w$, '
        '\\frac{a}{b}, \\beta \\times \\nabla f(x) and \\[ \\sum_{i=1}^{n} \\alpha_i \\cdot x_i \\].\\n'
        'Also check \\{x \\in \\mathbb{R} : x \\neq 0\\} and \\theta + \\tau + \\rho \\right).",\n'
        '  "keyTakeaways": ["Use \\frac{1}{2} factor", "Avoid \\times overflow"]\n'
        '}'
    )
    parsed = parse_llm_json(raw)
    md = parsed["markdownContent"]
    assert parsed["title"] == "Gradient Descent"
    assert r"\partial L / \partial w" in md
    assert r"\frac{a}{b}" in md
    assert r"\beta \times \nabla f(x)" in md
    assert r"\[ \sum_{i=1}^{n} \alpha_i \cdot x_i \]" in md
    assert r"\{x \in \mathbb{R} : x \neq 0\}" in md
    assert r"\theta + \tau + \rho \right)" in md
    assert "\nAlso check" in md
    assert "\x0c" not in md
    assert "\x08" not in md
    assert parsed["keyTakeaways"] == [r"Use \frac{1}{2} factor", r"Avoid \times overflow"]


def test_parse_llm_json_handles_think_block_fence_trailing_comma_and_raw_newline():
    raw = (
        "<think>Let me draft the JSON with braces {ignored} inside thoughts.</think>\n"
        "Here is the lesson:\n"
        "```json\n"
        "{\n"
        '  "title": "Backpropagation",\n'
        '  "markdownContent": "Line 1 with \\nabla L\nLine 2 raw newline",\n'
        '  "items": ["a", "b",],\n'
        "}\n"
        "```\n"
        "Hope this helps!"
    )
    parsed = parse_llm_json(raw)
    assert parsed["title"] == "Backpropagation"
    assert parsed["markdownContent"] == "Line 1 with \\nabla L\nLine 2 raw newline"
    assert parsed["items"] == ["a", "b"]


def test_parse_llm_json_preserves_valid_json_escapes_and_code_blocks():
    expected = {
        "title": 'Quoted "C++" Lesson',
        "starterCode": '#include <iostream>\nint main() {\n\tstd::cout << "Hi\\n";\n\treturn 0;\n}',
        "pythonSnippet": 'def f(x):\n\treturn "\\\\path\\\\to\\\\file"\n',
        "alreadyEscapedLatex": r"$\frac{a}{b} + \beta \times \nabla f$",
    }
    raw = json.dumps(expected, ensure_ascii=False)
    parsed = parse_llm_json(raw)
    assert parsed == expected


def test_parse_llm_json_logs_diagnostic_head_and_tail_on_failure(caplog):
    import logging

    broken = '{"title": "Truncated response ' + ("x" * 600)
    with caplog.at_level(logging.WARNING, logger="services.ai.llm_client"):
        with pytest.raises(ValueError, match="LLM did not return valid JSON object."):
            parse_llm_json(broken)

    assert any(
        f"len={len(broken)}" in rec.message and "Head=" in rec.message and "Tail=" in rec.message
        for rec in caplog.records
    )


def test_external_chat_disables_thinking_and_caches_400_fallback():
    from services.ai import llm_client

    endpoint = "https://no-thinking-kwarg.example.com/v1/chat/completions"
    llm_client._UNSUPPORTED_THINKING_ENDPOINTS.discard(endpoint)

    seen_payloads: list[dict] = []

    class _FakeResp:
        def __init__(self, status_code: int, body: dict):
            self.status_code = status_code
            self._body = body
            self.request = httpx.Request("POST", endpoint)

        def raise_for_status(self):
            if self.status_code >= 400:
                raise httpx.HTTPStatusError("bad request", request=self.request, response=self)

        def json(self):
            return self._body

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, json=None, headers=None):
            seen_payloads.append(dict(json or {}))
            if "chat_template_kwargs" in (json or {}):
                return _FakeResp(400, {"error": "unknown field chat_template_kwargs"})
            return _FakeResp(200, {"choices": [{"message": {"content": '{"ok": true}'}}]})

    with patch("services.ai.llm_client.httpx.Client", _FakeClient):
        out1 = llm_client._call_external_chat(
            endpoint=endpoint,
            api_key="k",
            model="m",
            system_prompt="s",
            user_prompt="u",
            temperature=0.2,
            timeout=10.0,
            on_progress=None,
            disable_thinking=True,
            max_tokens=2048,
        )
        out2 = llm_client._call_external_chat(
            endpoint=endpoint,
            api_key="k",
            model="m",
            system_prompt="s",
            user_prompt="u",
            temperature=0.2,
            timeout=10.0,
            on_progress=None,
            disable_thinking=True,
            max_tokens=2048,
        )

    assert out1 == '{"ok": true}'
    assert out2 == '{"ok": true}'
    assert len(seen_payloads) == 3
    assert seen_payloads[0]["chat_template_kwargs"] == {"enable_thinking": False}
    assert seen_payloads[0]["max_tokens"] == 2048
    assert "chat_template_kwargs" not in seen_payloads[1]
    assert "chat_template_kwargs" not in seen_payloads[2]
    assert endpoint in llm_client._UNSUPPORTED_THINKING_ENDPOINTS
    llm_client._UNSUPPORTED_THINKING_ENDPOINTS.discard(endpoint)

