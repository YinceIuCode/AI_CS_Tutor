import json
from typing import Any, Dict, Optional

from openai import OpenAI

from modules.common.config import LLM_API_KEY, LLM_BASE_URL, LLM_MODEL

_client: Optional[OpenAI] = None


def get_llm_client() -> OpenAI:
    global _client
    if _client is None:
        _client = OpenAI(base_url=LLM_BASE_URL, api_key=LLM_API_KEY)
    return _client


def generate_json(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.25,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    client = get_llm_client()
    response = client.chat.completions.create(
        model=model or LLM_MODEL,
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
