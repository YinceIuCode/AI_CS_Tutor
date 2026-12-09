import asyncio
import json
import logging
import os
import re
import threading
import time
import weakref
from collections.abc import Callable
from typing import Any, Literal

import httpx

logger = logging.getLogger(__name__)

from modules.common.config import (
    EXTERNAL_LLM_API_KEY,
    EXTERNAL_LLM_BASE_URL,
    EXTERNAL_LLM_FALLBACK_TO_OLLAMA,
    EXTERNAL_LLM_MODEL,
    EXTERNAL_LLM_TIMEOUT,
    FAST_LLM_MODEL,
    LLM_API_KEY,
    LLM_BASE_URL,
    LLM_MODEL,
    STRONG_LLM_MODEL,
    USE_EXTERNAL_LLM,
    is_local_ollama,
)

ModelRoute = Literal["auto", "fast", "strong"]

_LLM_LOCK = threading.Lock()
_FAST_SYNC_SEMAPHORE = threading.Semaphore(3)
_LOOP_SEMAPHORES: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore]" = (
    weakref.WeakKeyDictionary()
)
_LOOP_FAST_SEMAPHORES: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore]" = (
    weakref.WeakKeyDictionary()
)
_LOOP_OLLAMA_LOCKS: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock]" = (
    weakref.WeakKeyDictionary()
)
LLM_NUM_CTX = 4096
FAST_LLM_MAX_RETRIES = 3
STRONG_API_CONCURRENCY = max(1, int(os.getenv("STRONG_LLM_CONCURRENCY", "2").strip() or "2"))
_UNSUPPORTED_THINKING_ENDPOINTS: set[str] = set()
_UNSUPPORTED_JSON_FORMAT_ENDPOINTS: set[str] = set()


def _build_openai_payload(
    *,
    endpoint: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float,
    use_stream: bool,
    disable_thinking: bool = False,
    max_tokens: int | None = None,
    response_format_json: bool = False,
) -> tuple[dict[str, Any], bool]:
    payload: dict[str, Any] = {
        "model": model,
        "stream": use_stream,
        "temperature": temperature,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    if max_tokens is not None and max_tokens > 0:
        payload["max_tokens"] = int(max_tokens)
    if response_format_json and endpoint not in _UNSUPPORTED_JSON_FORMAT_ENDPOINTS:
        payload["response_format"] = {"type": "json_object"}
    sent_thinking_flag = False
    if disable_thinking and endpoint not in _UNSUPPORTED_THINKING_ENDPOINTS:
        payload["chat_template_kwargs"] = {"enable_thinking": False}
        sent_thinking_flag = True
    return payload, sent_thinking_flag


def _get_strong_semaphore() -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    sem = _LOOP_SEMAPHORES.get(loop)
    if sem is None:
        sem = asyncio.Semaphore(STRONG_API_CONCURRENCY)
        _LOOP_SEMAPHORES[loop] = sem
    return sem


def _get_fast_semaphore() -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    sem = _LOOP_FAST_SEMAPHORES.get(loop)
    if sem is None:
        sem = asyncio.Semaphore(3)
        _LOOP_FAST_SEMAPHORES[loop] = sem
    return sem


def _get_ollama_async_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    lock = _LOOP_OLLAMA_LOCKS.get(loop)
    if lock is None:
        lock = asyncio.Lock()
        _LOOP_OLLAMA_LOCKS[loop] = lock
    return lock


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


_LATEX_JSON_ESCAPE_COLLISIONS: dict[str, tuple[str, ...]] = {
    "b": (
        "backslash",
        "because",
        "begin",
        "beta",
        "between",
        "bigcap",
        "bigcup",
        "bigoplus",
        "bigotimes",
        "bigvee",
        "bigwedge",
        "bigg",
        "big",
        "binom",
        "bmod",
        "boldsymbol",
        "bold",
        "boxed",
        "box",
        "breve",
        "bullet",
        "bar",
        "bot",
    ),
    "f": ("forall", "frac", "flat", "frown"),
    "n": (
        "nabla",
        "nearrow",
        "neq",
        "nexists",
        "ngeq",
        "ngtr",
        "nleq",
        "nless",
        "nmid",
        "notin",
        "nparallel",
        "nvdash",
        "nVdash",
        "nwarrow",
    ),
    "r": (
        "rangle",
        "rceil",
        "rfloor",
        "rightarrow",
        "right",
        "rho",
        "rvert",
        "rVert",
    ),
    "t": (
        "tanh",
        "tau",
        "textbf",
        "textit",
        "textrm",
        "textstyle",
        "texttt",
        "text",
        "tfrac",
        "therefore",
        "theta",
        "tilde",
        "times",
        "triangledown",
        "triangleleft",
        "triangleright",
        "triangle",
    ),
}

_HEX_CHARS = frozenset("0123456789abcdefABCDEF")
_VALID_SIMPLE_ESCAPES = frozenset(('"', "\\", "/"))


def strip_thinking_and_fences(raw: str) -> str:
    text = re.sub(r"<think>[\s\S]*?</think>", "", raw or "", flags=re.IGNORECASE).strip()
    if "<think>" in text.lower():
        text = re.split(r"<think>", text, maxsplit=1, flags=re.IGNORECASE)[0].strip()
    fence_match = re.search(r"```(?:json)?\s*\r?\n([\s\S]*?)\r?\n?```", text, flags=re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return text


def _extract_outermost_json_object(text: str) -> str | None:
    start = -1
    depth = 0
    in_string = False
    escape = False

    for idx, ch in enumerate(text):
        if in_string:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            continue

        if ch == '"':
            in_string = True
        elif ch == "{":
            if depth == 0:
                start = idx
            depth += 1
        elif ch == "}":
            if depth > 0:
                depth -= 1
                if depth == 0 and start != -1:
                    return text[start : idx + 1]

    if start != -1:
        end = text.rfind("}")
        if end > start:
            return text[start : end + 1]
    return None


def _matches_latex_collision(text: str, pos: int) -> bool:
    first = text[pos]
    commands = _LATEX_JSON_ESCAPE_COLLISIONS.get(first)
    if not commands:
        return False
    for cmd in commands:
        end = pos + len(cmd)
        if text.startswith(cmd, pos):
            if end >= len(text) or not text[end].isalpha():
                return True
    return False


def _repair_json_text(text: str) -> str:
    out: list[str] = []
    in_string = False
    i = 0
    n = len(text)

    while i < n:
        ch = text[i]
        if not in_string:
            if ch == '"':
                in_string = True
                out.append(ch)
                i += 1
                continue
            if ch == ",":
                j = i + 1
                while j < n and text[j] in " \t\r\n":
                    j += 1
                if j < n and text[j] in "}]":
                    i += 1
                    continue
            out.append(ch)
            i += 1
            continue

        if ch == '"':
            in_string = False
            out.append(ch)
            i += 1
            continue

        if ch == "\r":
            if i + 1 < n and text[i + 1] == "\n":
                out.append("\\n")
                i += 2
            else:
                out.append("\\r")
                i += 1
            continue

        if ch == "\n":
            out.append("\\n")
            i += 1
            continue

        if ch == "\t":
            out.append("\\t")
            i += 1
            continue

        if ch == "\\":
            if i + 1 >= n:
                out.append("\\\\")
                i += 1
                continue
            nxt = text[i + 1]
            if nxt in _VALID_SIMPLE_ESCAPES:
                out.append("\\")
                out.append(nxt)
                i += 2
                continue
            if nxt == "u":
                hex_part = text[i + 2 : i + 6]
                if len(hex_part) == 4 and all(c in _HEX_CHARS for c in hex_part):
                    out.append(text[i : i + 6])
                    i += 6
                    continue
                out.append("\\\\")
                i += 1
                continue
            if nxt in ("b", "f", "n", "r", "t"):
                if _matches_latex_collision(text, i + 1):
                    out.append("\\\\")
                    i += 1
                    continue
                out.append("\\")
                out.append(nxt)
                i += 2
                continue
            out.append("\\\\")
            i += 1
            continue

        out.append(ch)
        i += 1

    return "".join(out)


def _restore_corrupted_latex_controls(value: Any) -> Any:
    if isinstance(value, str):
        if "\x0c" in value or "\x08" in value:
            return value.replace("\x0c", "\\f").replace("\x08", "\\b")
        return value
    if isinstance(value, list):
        return [_restore_corrupted_latex_controls(item) for item in value]
    if isinstance(value, dict):
        return {k: _restore_corrupted_latex_controls(v) for k, v in value.items()}
    return value


def parse_llm_json(raw: str) -> dict[str, Any]:
    raw_text = raw or ""
    cleaned = strip_thinking_and_fences(raw_text)
    extracted = _extract_outermost_json_object(cleaned)

    candidates: list[str] = []
    for candidate in (extracted, cleaned):
        if candidate and candidate not in candidates:
            candidates.append(candidate)

    last_error: json.JSONDecodeError | None = None
    for candidate in candidates:
        repaired = _repair_json_text(candidate)
        for attempt in (repaired, candidate):
            try:
                parsed = json.loads(attempt, strict=False)
                if isinstance(parsed, dict):
                    return _restore_corrupted_latex_controls(parsed)
            except json.JSONDecodeError as exc:
                last_error = exc

        try:
            import json_repair  # type: ignore

            for attempt in (candidate, repaired):
                repaired_obj = json_repair.loads(attempt)
                if isinstance(repaired_obj, dict) and repaired_obj:
                    return _restore_corrupted_latex_controls(repaired_obj)
        except Exception as exc:
            last_error = exc

    logger.warning(
        "Failed to parse LLM JSON (len=%d, error=%s). Head=%r | Tail=%r",
        len(raw_text),
        last_error,
        raw_text[:250],
        raw_text[-250:],
    )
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
    llm_base_url = (os.getenv("LLM_BASE_URL") or LLM_BASE_URL or "http://localhost:11434/v1").strip()
    llm_api_key = (os.getenv("LLM_API_KEY") or LLM_API_KEY or "ollama").strip()
    ollama_model = (os.getenv("LLM_MODEL") or LLM_MODEL or "qwen2.5-coder:7b").strip()
    fast_model = (os.getenv("FAST_LLM_MODEL") or FAST_LLM_MODEL or ollama_model).strip()
    external_model = (os.getenv("EXTERNAL_LLM_MODEL") or EXTERNAL_LLM_MODEL or "").strip()
    strong_model = (
        os.getenv("STRONG_LLM_MODEL") or STRONG_LLM_MODEL or external_model or ollama_model
    ).strip()
    return {
        "use_external": _parse_bool_env("USE_EXTERNAL_LLM", USE_EXTERNAL_LLM),
        "external_base_url": (os.getenv("EXTERNAL_LLM_BASE_URL") or EXTERNAL_LLM_BASE_URL or "").strip(),
        "external_api_key": (os.getenv("EXTERNAL_LLM_API_KEY") or EXTERNAL_LLM_API_KEY or "").strip(),
        "external_model": external_model,
        "external_timeout": _parse_float_env("EXTERNAL_LLM_TIMEOUT", EXTERNAL_LLM_TIMEOUT),
        "fallback_to_ollama": _parse_bool_env(
            "EXTERNAL_LLM_FALLBACK_TO_OLLAMA", EXTERNAL_LLM_FALLBACK_TO_OLLAMA
        ),
        "llm_base_url": llm_base_url,
        "llm_api_key": llm_api_key,
        "fast_is_local": is_local_ollama(llm_base_url),
        "ollama_model": ollama_model,
        "fast_model": fast_model,
        "strong_model": strong_model,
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
    disable_thinking: bool = False,
    max_tokens: int | None = None,
) -> str:
    print(f"[LLM] provider=external model={model}", flush=True)
    use_stream = on_progress is not None
    payload, sent_thinking = _build_openai_payload(
        endpoint=endpoint,
        model=model,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        use_stream=use_stream,
        disable_thinking=disable_thinking,
        max_tokens=max_tokens,
    )
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    http_timeout = httpx.Timeout(connect=15.0, read=timeout, write=30.0, pool=15.0)

    def _execute(req_payload: dict[str, Any]) -> str:
        with httpx.Client(timeout=http_timeout) as client:
            if not use_stream:
                resp = client.post(endpoint, json=req_payload, headers=headers)
                resp.raise_for_status()
                data = resp.json()
                choices = data.get("choices") or []
                if not choices:
                    raise ValueError("External LLM returned empty choices.")
                return str((choices[0].get("message") or {}).get("content") or "")

            parts: list[str] = []
            total_chars = 0
            last_emit = 0.0
            with client.stream("POST", endpoint, json=req_payload, headers=headers) as resp:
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

    try:
        return _execute(payload)
    except httpx.HTTPStatusError as exc:
        if sent_thinking and exc.response.status_code in (400, 422):
            _UNSUPPORTED_THINKING_ENDPOINTS.add(endpoint)
            payload.pop("chat_template_kwargs", None)
            logger.info(
                "Endpoint %s rejected chat_template_kwargs (HTTP %s); retrying without it.",
                endpoint,
                exc.response.status_code,
            )
            return _execute(payload)
        raise


async def _acall_external_chat(
    endpoint: str,
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float,
    timeout: float,
    on_progress: Callable[[int], None] | None,
    disable_thinking: bool = False,
    max_tokens: int | None = None,
) -> str:
    print(f"[LLM] provider=external model={model}", flush=True)
    use_stream = on_progress is not None
    payload, sent_thinking = _build_openai_payload(
        endpoint=endpoint,
        model=model,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        use_stream=use_stream,
        disable_thinking=disable_thinking,
        max_tokens=max_tokens,
    )
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    http_timeout = httpx.Timeout(connect=15.0, read=timeout, write=30.0, pool=15.0)

    async def _execute(req_payload: dict[str, Any]) -> str:
        async with httpx.AsyncClient(timeout=http_timeout) as client:
            if not use_stream:
                resp = await client.post(endpoint, json=req_payload, headers=headers)
                resp.raise_for_status()
                data = resp.json()
                choices = data.get("choices") or []
                if not choices:
                    raise ValueError("External LLM returned empty choices.")
                return str((choices[0].get("message") or {}).get("content") or "")

            parts: list[str] = []
            total_chars = 0
            last_emit = 0.0
            async with client.stream("POST", endpoint, json=req_payload, headers=headers) as resp:
                resp.raise_for_status()
                async for raw_line in resp.aiter_lines():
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

    async with _get_strong_semaphore():
        try:
            return await _execute(payload)
        except httpx.HTTPStatusError as exc:
            if sent_thinking and exc.response.status_code in (400, 422):
                _UNSUPPORTED_THINKING_ENDPOINTS.add(endpoint)
                payload.pop("chat_template_kwargs", None)
                logger.info(
                    "Endpoint %s rejected chat_template_kwargs (HTTP %s); retrying without it.",
                    endpoint,
                    exc.response.status_code,
                )
                return await _execute(payload)
            raise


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

    http_timeout = httpx.Timeout(connect=15.0, read=timeout, write=30.0, pool=15.0)
    with _LLM_LOCK:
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


async def _acall_ollama_chat(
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

    http_timeout = httpx.Timeout(connect=15.0, read=timeout, write=30.0, pool=15.0)
    async with _get_ollama_async_lock():
        async with httpx.AsyncClient(timeout=http_timeout) as client:
            if not use_stream:
                resp = await client.post(f"{ollama_base}/api/chat", json=payload)
                resp.raise_for_status()
                data = resp.json()
                return str((data.get("message") or {}).get("content") or "")

            parts: list[str] = []
            total_chars = 0
            last_emit = 0.0
            async with client.stream("POST", f"{ollama_base}/api/chat", json=payload) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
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


def _is_retryable_llm_status(status_code: int) -> bool:
    return status_code == 429 or status_code >= 500


def _call_fast_openai_chat(
    endpoint: str,
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float,
    timeout: float,
    on_progress: Callable[[int], None] | None,
    disable_thinking: bool = False,
    max_tokens: int | None = None,
) -> str:
    print(f"[LLM] provider=fast_openai model={model}", flush=True)
    last_exc: Exception | None = None
    with _FAST_SYNC_SEMAPHORE:
        for attempt in range(FAST_LLM_MAX_RETRIES):
            try:
                return _call_external_chat(
                    endpoint=endpoint,
                    api_key=api_key,
                    model=model,
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    temperature=temperature,
                    timeout=timeout,
                    on_progress=on_progress,
                    disable_thinking=disable_thinking,
                    max_tokens=max_tokens,
                )
            except httpx.HTTPStatusError as exc:
                last_exc = exc
                if _is_retryable_llm_status(exc.response.status_code) and attempt < FAST_LLM_MAX_RETRIES - 1:
                    time.sleep(min(2**attempt, 8))
                    continue
                raise
            except httpx.TransportError as exc:
                last_exc = exc
                if attempt < FAST_LLM_MAX_RETRIES - 1:
                    time.sleep(min(2**attempt, 8))
                    continue
                raise
    if last_exc:
        raise last_exc
    raise RuntimeError("Fast OpenAI-compatible LLM request failed.")


async def _acall_fast_openai_chat(
    endpoint: str,
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float,
    timeout: float,
    on_progress: Callable[[int], None] | None,
    disable_thinking: bool = False,
    max_tokens: int | None = None,
) -> str:
    print(f"[LLM] provider=fast_openai model={model}", flush=True)
    use_stream = on_progress is not None
    payload, sent_thinking = _build_openai_payload(
        endpoint=endpoint,
        model=model,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        use_stream=use_stream,
        disable_thinking=disable_thinking,
        max_tokens=max_tokens,
    )
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    http_timeout = httpx.Timeout(connect=15.0, read=timeout, write=30.0, pool=15.0)
    last_exc: Exception | None = None

    async with _get_fast_semaphore():
        async with httpx.AsyncClient(timeout=http_timeout) as client:
            for attempt in range(FAST_LLM_MAX_RETRIES):
                try:
                    if not use_stream:
                        resp = await client.post(endpoint, json=payload, headers=headers)
                        if sent_thinking and resp.status_code in (400, 422):
                            _UNSUPPORTED_THINKING_ENDPOINTS.add(endpoint)
                            payload.pop("chat_template_kwargs", None)
                            sent_thinking = False
                            resp = await client.post(endpoint, json=payload, headers=headers)
                        if _is_retryable_llm_status(resp.status_code) and attempt < FAST_LLM_MAX_RETRIES - 1:
                            await asyncio.sleep(min(2**attempt, 8))
                            continue
                        resp.raise_for_status()
                        data = resp.json()
                        choices = data.get("choices") or []
                        if not choices:
                            raise ValueError("Fast OpenAI-compatible LLM returned empty choices.")
                        return str((choices[0].get("message") or {}).get("content") or "")

                    parts: list[str] = []
                    total_chars = 0
                    last_emit = 0.0
                    retry_without_thinking = False
                    async with client.stream("POST", endpoint, json=payload, headers=headers) as resp:
                        if sent_thinking and resp.status_code in (400, 422):
                            _UNSUPPORTED_THINKING_ENDPOINTS.add(endpoint)
                            payload.pop("chat_template_kwargs", None)
                            sent_thinking = False
                            retry_without_thinking = True
                        elif _is_retryable_llm_status(resp.status_code) and attempt < FAST_LLM_MAX_RETRIES - 1:
                            await asyncio.sleep(min(2**attempt, 8))
                            continue
                        else:
                            resp.raise_for_status()
                            async for raw_line in resp.aiter_lines():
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
                    if retry_without_thinking:
                        async with client.stream("POST", endpoint, json=payload, headers=headers) as resp:
                            resp.raise_for_status()
                            async for raw_line in resp.aiter_lines():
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
                except httpx.HTTPStatusError as exc:
                    last_exc = exc
                    if sent_thinking and exc.response.status_code in (400, 422):
                        _UNSUPPORTED_THINKING_ENDPOINTS.add(endpoint)
                        payload.pop("chat_template_kwargs", None)
                        sent_thinking = False
                        continue
                    if _is_retryable_llm_status(exc.response.status_code) and attempt < FAST_LLM_MAX_RETRIES - 1:
                        await asyncio.sleep(min(2**attempt, 8))
                        continue
                    raise
                except httpx.TransportError as exc:
                    last_exc = exc
                    if attempt < FAST_LLM_MAX_RETRIES - 1:
                        await asyncio.sleep(min(2**attempt, 8))
                        continue
                    raise
    if last_exc:
        raise last_exc
    raise RuntimeError("Fast OpenAI-compatible async LLM request failed.")


def call_llm_text(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.25,
    timeout: float | None = None,
    on_progress: Callable[[int], None] | None = None,
    response_format_json: bool = False,
    route: ModelRoute = "auto",
    disable_thinking: bool = False,
    max_tokens: int | None = None,
) -> tuple[str, str]:
    cfg = _get_runtime_settings()
    external_timeout = max(timeout or 0.0, cfg["external_timeout"])
    external_ready = (
        route != "fast"
        and cfg["use_external"]
        and bool(cfg["external_base_url"])
        and bool(cfg["external_api_key"])
        and bool(cfg["strong_model"] if route == "strong" else cfg["external_model"])
    )

    if external_ready:
        endpoint = normalize_chat_completions_url(cfg["external_base_url"])
        target_model = cfg["strong_model"] if route == "strong" else cfg["external_model"]
        try:
            raw = _call_external_chat(
                endpoint=endpoint,
                api_key=cfg["external_api_key"],
                model=target_model,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=temperature,
                timeout=external_timeout,
                on_progress=on_progress,
                disable_thinking=disable_thinking,
                max_tokens=max_tokens,
            )
            return strip_thinking_and_fences(raw), "external"
        except Exception as exc:
            if not cfg["fallback_to_ollama"]:
                raise
            print(
                f"[LLM] WARNING: external API failed ({exc}), falling back to Fast LLM ({cfg['fast_model']})",
                flush=True,
            )

    local_model = cfg["fast_model"] if route == "fast" else cfg["ollama_model"]
    if not cfg["fast_is_local"]:
        endpoint = normalize_chat_completions_url(cfg["llm_base_url"])
        raw = _call_fast_openai_chat(
            endpoint=endpoint,
            api_key=cfg["llm_api_key"],
            model=local_model,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=temperature,
            timeout=max(timeout or 0.0, 120.0),
            on_progress=on_progress,
            disable_thinking=disable_thinking,
            max_tokens=max_tokens,
        )
        return strip_thinking_and_fences(raw), "fast_openai"

    raw = _call_ollama_chat(
        model=local_model,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        timeout=max(timeout or 0.0, 180.0),
        response_format_json=response_format_json,
        on_progress=on_progress,
    )
    return strip_thinking_and_fences(raw), "ollama"


async def acall_llm_text(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.25,
    timeout: float | None = None,
    on_progress: Callable[[int], None] | None = None,
    response_format_json: bool = False,
    route: ModelRoute = "auto",
    disable_thinking: bool = False,
    max_tokens: int | None = None,
) -> tuple[str, str]:
    cfg = _get_runtime_settings()
    external_timeout = max(timeout or 0.0, cfg["external_timeout"])
    external_ready = (
        route != "fast"
        and cfg["use_external"]
        and bool(cfg["external_base_url"])
        and bool(cfg["external_api_key"])
        and bool(cfg["strong_model"] if route == "strong" else cfg["external_model"])
    )

    if external_ready:
        endpoint = normalize_chat_completions_url(cfg["external_base_url"])
        target_model = cfg["strong_model"] if route == "strong" else cfg["external_model"]
        try:
            raw = await _acall_external_chat(
                endpoint=endpoint,
                api_key=cfg["external_api_key"],
                model=target_model,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=temperature,
                timeout=external_timeout,
                on_progress=on_progress,
                disable_thinking=disable_thinking,
                max_tokens=max_tokens,
            )
            return strip_thinking_and_fences(raw), "external"
        except Exception as exc:
            if not cfg["fallback_to_ollama"]:
                raise
            print(
                f"[LLM] WARNING: external API failed ({exc}), falling back to Fast LLM ({cfg['fast_model']})",
                flush=True,
            )

    local_model = cfg["fast_model"] if route == "fast" else cfg["ollama_model"]
    if not cfg["fast_is_local"]:
        endpoint = normalize_chat_completions_url(cfg["llm_base_url"])
        raw = await _acall_fast_openai_chat(
            endpoint=endpoint,
            api_key=cfg["llm_api_key"],
            model=local_model,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=temperature,
            timeout=max(timeout or 0.0, 120.0),
            on_progress=on_progress,
            disable_thinking=disable_thinking,
            max_tokens=max_tokens,
        )
        return strip_thinking_and_fences(raw), "fast_openai"

    raw = await _acall_ollama_chat(
        model=local_model,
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
    route: ModelRoute = "auto",
    disable_thinking: bool = False,
    max_tokens: int | None = None,
) -> dict[str, Any]:
    cfg = _get_runtime_settings()
    text, provider = call_llm_text(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        timeout=timeout,
        on_progress=on_progress,
        response_format_json=True,
        route=route,
        disable_thinking=disable_thinking,
        max_tokens=max_tokens,
    )
    try:
        return parse_llm_json(text)
    except ValueError as first_exc:
        logger.warning(
            "[LLM] Invalid JSON on 1st attempt (route=%s, provider=%s): %s — retrying once",
            route,
            provider,
            first_exc,
        )
        strict_prompt = (
            f"{user_prompt}\n\n"
            "CRITICAL: Your previous output had a JSON syntax error. "
            "Return ONLY a single valid JSON object. Escape all double quotes inside strings as '\\\"' and newlines as '\\n'."
        )
        try:
            retry_text, _ = call_llm_text(
                system_prompt=system_prompt,
                user_prompt=strict_prompt,
                temperature=0.1,
                timeout=timeout,
                on_progress=on_progress,
                response_format_json=True,
                route=route,
                disable_thinking=disable_thinking,
                max_tokens=max_tokens,
            )
            return parse_llm_json(retry_text)
        except ValueError as exc:
            if route == "fast" and cfg["use_external"] and cfg["external_base_url"] and cfg["external_api_key"]:
                logger.warning(
                    "[LLM] Fast model returned invalid JSON twice (%s), falling back to strong model (%s)",
                    exc,
                    cfg["strong_model"],
                )
                strong_text, _ = call_llm_text(
                    system_prompt=system_prompt,
                    user_prompt=strict_prompt,
                    temperature=0.1,
                    timeout=timeout,
                    on_progress=on_progress,
                    response_format_json=True,
                    route="strong",
                    disable_thinking=disable_thinking,
                    max_tokens=max_tokens,
                )
                return parse_llm_json(strong_text)
            if provider == "external" and cfg["fallback_to_ollama"]:
                print(
                    f"[LLM] WARNING: external API returned invalid JSON ({exc}), falling back to Ollama ({cfg['fast_model']})",
                    flush=True,
                )
                fallback_raw = _call_ollama_chat(
                    model=cfg["fast_model"],
                    system_prompt=system_prompt,
                    user_prompt=strict_prompt,
                    temperature=0.1,
                    timeout=max(timeout or 0.0, 180.0),
                    response_format_json=True,
                    on_progress=on_progress,
                )
                return parse_llm_json(fallback_raw)
            raise


async def acall_llm_json(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.25,
    timeout: float | None = None,
    on_progress: Callable[[int], None] | None = None,
    route: ModelRoute = "auto",
    disable_thinking: bool = False,
    max_tokens: int | None = None,
) -> dict[str, Any]:
    cfg = _get_runtime_settings()
    text, provider = await acall_llm_text(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        timeout=timeout,
        on_progress=on_progress,
        response_format_json=True,
        route=route,
        disable_thinking=disable_thinking,
        max_tokens=max_tokens,
    )
    try:
        return parse_llm_json(text)
    except ValueError as first_exc:
        logger.warning(
            "[LLM] Invalid JSON on 1st async attempt (route=%s, provider=%s): %s — retrying once",
            route,
            provider,
            first_exc,
        )
        strict_prompt = (
            f"{user_prompt}\n\n"
            "CRITICAL: Your previous output had a JSON syntax error. "
            "Return ONLY a single valid JSON object. Escape all double quotes inside strings as '\\\"' and newlines as '\\n'."
        )
        try:
            retry_text, _ = await acall_llm_text(
                system_prompt=system_prompt,
                user_prompt=strict_prompt,
                temperature=0.1,
                timeout=timeout,
                on_progress=on_progress,
                response_format_json=True,
                route=route,
                disable_thinking=disable_thinking,
                max_tokens=max_tokens,
            )
            return parse_llm_json(retry_text)
        except ValueError as exc:
            if route == "fast" and cfg["use_external"] and cfg["external_base_url"] and cfg["external_api_key"]:
                logger.warning(
                    "[LLM] Fast model returned invalid JSON twice (%s), falling back to strong model (%s)",
                    exc,
                    cfg["strong_model"],
                )
                strong_text, _ = await acall_llm_text(
                    system_prompt=system_prompt,
                    user_prompt=strict_prompt,
                    temperature=0.1,
                    timeout=timeout,
                    on_progress=on_progress,
                    response_format_json=True,
                    route="strong",
                    disable_thinking=disable_thinking,
                    max_tokens=max_tokens,
                )
                return parse_llm_json(strong_text)
            if provider == "external" and cfg["fallback_to_ollama"]:
                print(
                    f"[LLM] WARNING: external API returned invalid JSON ({exc}), falling back to Ollama ({cfg['fast_model']})",
                    flush=True,
                )
                fallback_raw = await _acall_ollama_chat(
                    model=cfg["fast_model"],
                    system_prompt=system_prompt,
                    user_prompt=strict_prompt,
                    temperature=0.1,
                    timeout=max(timeout or 0.0, 180.0),
                    response_format_json=True,
                    on_progress=on_progress,
                )
                return parse_llm_json(fallback_raw)
            raise
