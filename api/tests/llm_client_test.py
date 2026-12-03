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
