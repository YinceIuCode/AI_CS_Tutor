import json
import os
import re
import threading
import time
from collections.abc import Callable
from typing import Any

import httpx

from modules.common.config import (
    EXTERNAL_LLM_API_KEY,
    EXTERNAL_LLM_BASE_URL,
    EXTERNAL_LLM_FALLBACK_TO_OLLAMA,
    EXTERNAL_LLM_MODEL,
    EXTERNAL_LLM_TIMEOUT,
    LLM_BASE_URL,
    LLM_MODEL,
    USE_EXTERNAL_LLM,
)

_LLM_LOCK = threading.Lock()
LLM_NUM_CTX = 4096


def _parse_bool_env(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    val = raw.strip().lower()
    if val in ("1", "true", "yes", "on"):
        return True
    if val in ("0", "false", "no", "off"):
        return False
    return default


def normalize_chat_completions_url(base_url: str) -> str:
    cleaned = (base_url or "").strip().rstrip("/")
    if not cleaned:
        return ""
    if cleaned.lower().endswith("/chat/completions"):
        return cleaned
    return f"{cleaned}/chat/completions"


def resolve_ollama_base_url() -> str:
    base = (os.getenv("LLM_BASE_URL") or LLM_BASE_URL or "http://localhost:11434/v1").strip().rstrip("/")
    if base.endswith("/v1"):
        return base[:-3]
    return base


def strip_thinking_and_fences(raw: str) -> str:
    text = re.sub(r"<think>[\s\S]*?</think>", "", raw or "", flags=re.IGNORECASE).strip()
    if "<think>" in text.lower():
        text = re.split(r"<think>", text, maxsplit=1, flags=re.IGNORECASE)[0].strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return text


def parse_llm_json(raw: str) -> dict[str, Any]:
    text = strip_thinking_and_fences(raw)
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        try:
            parsed = json.loads(text[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass

    raise ValueError("LLM did not return valid JSON object.")


def _parse_float_env(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return max(10.0, float(raw.strip()))
    except ValueError:
        return default


def _get_runtime_settings() -> dict[str, Any]:
    return {
        "use_external": _parse_bool_env("USE_EXTERNAL_LLM", USE_EXTERNAL_LLM),
        "external_base_url": (os.getenv("EXTERNAL_LLM_BASE_URL") or EXTERNAL_LLM_BASE_URL or "").strip(),
        "external_api_key": (os.getenv("EXTERNAL_LLM_API_KEY") or EXTERNAL_LLM_API_KEY or "").strip(),
        "external_model": (os.getenv("EXTERNAL_LLM_MODEL") or EXTERNAL_LLM_MODEL or "").strip(),
        "external_timeout": _parse_float_env("EXTERNAL_LLM_TIMEOUT", EXTERNAL_LLM_TIMEOUT),
        "fallback_to_ollama": _parse_bool_env(
            "EXTERNAL_LLM_FALLBACK_TO_OLLAMA", EXTERNAL_LLM_FALLBACK_TO_OLLAMA
        ),
        "ollama_model": (os.getenv("LLM_MODEL") or LLM_MODEL or "qwen2.5-coder:7b").strip(),
    }


def _call_external_chat(
    endpoint: str,
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float,
    timeout: float,
    on_progress: Callable[[int], None] | None,
) -> str:
    print(f"[LLM] provider=external model={model}", flush=True)
    use_stream = on_progress is not None
    payload: dict[str, Any] = {
        "model": model,
        "stream": use_stream,
        "temperature": temperature,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    http_timeout = httpx.Timeout(
        connect=15.0,
        read=timeout,
        write=30.0,
        pool=15.0,
    )

    with httpx.Client(timeout=http_timeout) as client:
        if not use_stream:
            resp = client.post(endpoint, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            choices = data.get("choices") or []
            if not choices:
                raise ValueError("External LLM returned empty choices.")
            return str((choices[0].get("message") or {}).get("content") or "")

        parts: list[str] = []
        total_chars = 0
        last_emit = 0.0
        with client.stream("POST", endpoint, json=payload, headers=headers) as resp:
            resp.raise_for_status()
            for raw_line in resp.iter_lines():
                line = (raw_line or "").strip()
                if not line or not line.startswith("data:"):
                    continue
                data_str = line[5:].strip()
                if data_str == "[DONE]":
                    break
                try:
                    chunk_obj = json.loads(data_str)
                except json.JSONDecodeError:
                    continue
                choices = chunk_obj.get("choices") or []
                if not choices:
                    continue
                piece = str((choices[0].get("delta") or {}).get("content") or "")
                if piece:
                    parts.append(piece)
                    total_chars += len(piece)
                    now = time.monotonic()
                    if now - last_emit >= 0.8:
                        last_emit = now
                        if on_progress:
                            on_progress(total_chars)

        if on_progress and total_chars > 0:
            on_progress(total_chars)
        return "".join(parts)


def _call_ollama_chat(
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float,
    timeout: float,
    response_format_json: bool,
    on_progress: Callable[[int], None] | None,
) -> str:
    print(f"[LLM] provider=ollama model={model}", flush=True)
    ollama_base = resolve_ollama_base_url()
    use_stream = on_progress is not None
    payload: dict[str, Any] = {
        "model": model,
        "stream": use_stream,
        "options": {
            "num_ctx": LLM_NUM_CTX,
            "temperature": temperature,
        },
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    if response_format_json:
        payload["format"] = "json"

    with _LLM_LOCK:
        http_timeout = httpx.Timeout(
        connect=15.0,
        read=timeout,
        write=30.0,
        pool=15.0,
    )

    with httpx.Client(timeout=http_timeout) as client:
            if not use_stream:
                resp = client.post(f"{ollama_base}/api/chat", json=payload)
                resp.raise_for_status()
                data = resp.json()
                return str((data.get("message") or {}).get("content") or "")

            parts: list[str] = []
            total_chars = 0
            last_emit = 0.0
            with client.stream("POST", f"{ollama_base}/api/chat", json=payload) as resp:
                resp.raise_for_status()
                for line in resp.iter_lines():
                    if not line:
                        continue
                    try:
                        chunk_obj = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    piece = str((chunk_obj.get("message") or {}).get("content") or "")
                    if piece:
                        parts.append(piece)
                        total_chars += len(piece)
                        now = time.monotonic()
                        if now - last_emit >= 0.8:
                            last_emit = now
                            if on_progress:
                                on_progress(total_chars)
                    if chunk_obj.get("done"):
                        break

            if on_progress and total_chars > 0:
                on_progress(total_chars)
            return "".join(parts)


def call_llm_text(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.25,
    timeout: float | None = None,
    on_progress: Callable[[int], None] | None = None,
    response_format_json: bool = False,
) -> tuple[str, str]:
    cfg = _get_runtime_settings()
    external_timeout = max(timeout or 0.0, cfg["external_timeout"])
    external_ready = (
        cfg["use_external"]
        and bool(cfg["external_base_url"])
        and bool(cfg["external_api_key"])
        and bool(cfg["external_model"])
    )

    if external_ready:
        endpoint = normalize_chat_completions_url(cfg["external_base_url"])
        try:
            raw = _call_external_chat(
                endpoint=endpoint,
                api_key=cfg["external_api_key"],
                model=cfg["external_model"],
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=temperature,
                timeout=external_timeout,
                on_progress=on_progress,
            )
            return strip_thinking_and_fences(raw), "external"
        except Exception as exc:
            if not cfg["fallback_to_ollama"]:
                raise
            print(
                f"[LLM] WARNING: external API failed ({exc}), falling back to Ollama ({cfg['ollama_model']})",
                flush=True,
            )

    raw = _call_ollama_chat(
        model=cfg["ollama_model"],
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        timeout=max(timeout or 0.0, 180.0),
        response_format_json=response_format_json,
        on_progress=on_progress,
    )
    return strip_thinking_and_fences(raw), "ollama"


def call_llm_json(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.25,
    timeout: float | None = None,
    on_progress: Callable[[int], None] | None = None,
) -> dict[str, Any]:
    cfg = _get_runtime_settings()
    text, provider = call_llm_text(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        timeout=timeout,
        on_progress=on_progress,
        response_format_json=True,
    )
    try:
        return parse_llm_json(text)
    except ValueError as exc:
        if provider == "external" and cfg["fallback_to_ollama"]:
            print(
                f"[LLM] WARNING: external API returned invalid JSON ({exc}), falling back to Ollama ({cfg['ollama_model']})",
                flush=True,
            )
            fallback_raw = _call_ollama_chat(
                model=cfg["ollama_model"],
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=temperature,
                timeout=max(timeout or 0.0, 180.0),
                response_format_json=True,
                on_progress=on_progress,
            )
            return parse_llm_json(fallback_raw)
        raise
