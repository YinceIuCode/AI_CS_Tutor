import asyncio
from types import SimpleNamespace

import httpx
import pytest

from modules.common.config import detect_provider_label, is_local_ollama
from services.ai import llm_client
from services.database import DatabaseService
from services.rag import ingestion
from services.rag.document_gatekeeper import GatekeeperResult


def test_is_local_ollama_and_provider_detection():
    assert is_local_ollama("http://localhost:11434/v1") is True
    assert is_local_ollama("http://127.0.0.1:11434") is True
    assert is_local_ollama("https://integrate.api.nvidia.com/v1") is False

    assert detect_provider_label("http://localhost:11434/v1") == "Ollama Local"
    assert detect_provider_label("https://integrate.api.nvidia.com/v1") == "NVIDIA NIM"
    assert detect_provider_label("https://uni-llm.hcmus.edu.vn/v1", is_strong=True) == "University 27B API"


def test_ingestion_batches_with_passage_dimensions_truncate_and_skips_unload(monkeypatch):
    monkeypatch.setenv("EMBEDDING_BASE_URL", "https://integrate.api.nvidia.com/v1")
    monkeypatch.setenv("EMBEDDING_API_KEY", "nvapi-test-key")
    monkeypatch.setenv("EMBEDDING_MODEL", "nvidia/nemotron-3.5-embed-1b")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "1024")
    monkeypatch.setenv("EMBEDDING_BATCH_SIZE", "2")

    captured_requests: list[dict] = []
    unload_calls = {"count": 0}

    def _fake_post(self, url, headers=None, json=None, **kwargs):
        captured_requests.append({"url": url, "headers": headers, "json": json})
        inputs = json["input"]
        return httpx.Response(
            200,
            json={
                "data": [
                    {"index": idx, "embedding": [0.01] * 1024}
                    for idx in range(len(inputs))
                ]
            },
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr(httpx.Client, "post", _fake_post)
    monkeypatch.setattr(
        ingestion,
        "extract_pdf_pages",
        lambda _: ([(1, "Chunk one."), (2, "Chunk two."), (3, "Chunk three.")], 3),
    )
    monkeypatch.setattr(
        ingestion,
        "validate_academic_document",
        lambda *_a, **_kw: GatekeeperResult(True, None, "lecture_slide", 0.95, "ok"),
    )
    monkeypatch.setattr(DatabaseService, "has_chunks_for_hash", staticmethod(lambda fh: 0))
    monkeypatch.setattr(DatabaseService, "get_embeddings_by_content_hashes", staticmethod(lambda hashes: {}))
    monkeypatch.setattr(DatabaseService, "upsert_document_chunks", staticmethod(lambda rows: rows))
    monkeypatch.setattr(DatabaseService, "update_document", staticmethod(lambda doc_id, patch: True))

    original_unload = ingestion.unload_embedding_model

    def _spy_unload(*args, **kwargs):
        unload_calls["count"] += 1
        return original_unload(*args, **kwargs)

    monkeypatch.setattr(ingestion, "unload_embedding_model", _spy_unload)

    ingestion.process_uploaded_pdf_background(
        doc_id="doc-nim-1",
        file_bytes=b"%PDF-1.4 fake",
        file_hash="hash-nim-1",
        role="lecture",
        group_id=None,
        file_name="CS101.pdf",
    )

    assert len(captured_requests) == 2
    assert len(captured_requests[0]["json"]["input"]) == 2
    assert len(captured_requests[1]["json"]["input"]) == 1
    for req in captured_requests:
        assert req["url"] == "https://integrate.api.nvidia.com/v1/embeddings"
        assert req["headers"]["Authorization"] == "Bearer nvapi-test-key"
        assert req["json"]["model"] == "nvidia/nemotron-3.5-embed-1b"
        assert req["json"]["dimensions"] == 1024
        assert req["json"]["input_type"] == "passage"
        assert req["json"]["truncate"] == "END"

    assert unload_calls["count"] == 0


def test_rag_search_embedding_sends_query_input_type(monkeypatch):
    monkeypatch.setenv("EMBEDDING_BASE_URL", "https://integrate.api.nvidia.com/v1")
    monkeypatch.setenv("EMBEDDING_API_KEY", "nvapi-test-key")
    monkeypatch.setenv("EMBEDDING_MODEL", "nvidia/nemotron-3.5-embed-1b")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "1024")

    captured: list[dict] = []

    def _fake_post(self, url, headers=None, json=None, **kwargs):
        captured.append({"url": url, "json": json})
        return httpx.Response(
            200,
            json={"data": [{"index": 0, "embedding": [0.25] * 1024}]},
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr(httpx.Client, "post", _fake_post)
    vec = ingestion.embed_text_cpu("Explain AVL tree rotation")

    assert len(vec) == 1024
    assert len(captured) == 1
    assert captured[0]["json"]["input_type"] == "query"
    assert captured[0]["json"]["dimensions"] == 1024
    assert captured[0]["json"]["truncate"] == "END"


def test_embedding_retries_on_429_and_succeeds(monkeypatch):
    monkeypatch.setenv("EMBEDDING_BASE_URL", "https://integrate.api.nvidia.com/v1")
    monkeypatch.setenv("EMBEDDING_API_KEY", "nvapi-test-key")
    monkeypatch.setenv("EMBEDDING_MODEL", "nvidia/nemotron-3.5-embed-1b")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "1024")
    monkeypatch.setattr(ingestion.time, "sleep", lambda _: None)

    attempts = {"count": 0}

    def _flaky_post(self, url, headers=None, json=None, **kwargs):
        attempts["count"] += 1
        req = httpx.Request("POST", url)
        if attempts["count"] == 1:
            return httpx.Response(429, json={"detail": "Rate limit"}, request=req)
        return httpx.Response(
            200,
            json={"data": [{"index": 0, "embedding": [0.5] * 1024}]},
            request=req,
        )

    monkeypatch.setattr(httpx.Client, "post", _flaky_post)
    vectors = ingestion.embed_batch(["hello world"], input_type="passage")

    assert attempts["count"] == 2
    assert len(vectors) == 1
    assert len(vectors[0]) == 1024


def test_fast_llm_retries_on_429_and_strips_think_tags_before_json_parse(monkeypatch):
    monkeypatch.setenv("LLM_BASE_URL", "https://integrate.api.nvidia.com/v1")
    monkeypatch.setenv("LLM_API_KEY", "nvapi-test-key")
    monkeypatch.setenv("LLM_MODEL", "nvidia/nemotron-3.5-lightning-30b-a3b")
    monkeypatch.setenv("FAST_LLM_MODEL", "nvidia/nemotron-3.5-lightning-30b-a3b")
    monkeypatch.setenv("USE_EXTERNAL_LLM", "false")
    monkeypatch.setattr(llm_client.time, "sleep", lambda _: None)

    attempts = {"count": 0}

    def _flaky_chat_post(self, url, headers=None, json=None, **kwargs):
        attempts["count"] += 1
        req = httpx.Request("POST", url)
        if attempts["count"] == 1:
            return httpx.Response(429, json={"error": "Too Many Requests"}, request=req)
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": "<think>Let me reason about AVL balance factor first.</think>\n```json\n{\"title\": \"AVL Tree\", \"ok\": true}\n```"
                        }
                    }
                ]
            },
            request=req,
        )

    monkeypatch.setattr(httpx.Client, "post", _flaky_chat_post)
    parsed = llm_client.call_llm_json("system", "user", route="fast")

    assert attempts["count"] == 2
    assert parsed == {"title": "AVL Tree", "ok": True}
