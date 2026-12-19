from datetime import date
import json
import sys
from pathlib import Path

AI_ROOT = Path(__file__).resolve().parents[1]
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.core.config import Settings  # noqa: E402
from app.llm.client import LLMResult  # noqa: E402
from app.llm.embeddings import clear_embedding_cache, embed_query  # noqa: E402
from app.schemas.chat import ChatRequest  # noqa: E402
from app.services.chat import stream_chat_events  # noqa: E402
from app.services.chat_rag import retrieve_guidebook_chunks  # noqa: E402


def _settings() -> Settings:
    return Settings(
        internal_api_key="test-internal-key-minimum-32-characters-long",
        gemini_api_key="test-gemini",
        groq_api_key="test-groq",
        narrative_model_id="gemini-3.5-flash-lite",
        failover_narrative_model_id="openai/gpt-oss-20b",
        sql_model_id="openai/gpt-oss-20b",
        failover_sql_model_id="gemini-3.5-flash-lite",
        llm_primary_timeout_s=5.0,
        llm_failover_timeout_s=5.0,
        llm_total_budget_s=20.0,
        business_timezone="Asia/Makassar",
        ai_readonly_database_url="postgresql://readonly",
    )


def test_rag_guidebook_happy_path_and_citations():
    def fake_llm(*, role, **_kwargs):
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "domains": ["rag_guidebook"],
                    "time_window_days": 14,
                    "sub_question": "Arti badge di Monitoring FIFO",
                    "out_of_domain": False,
                    "rejection_reason": None,
                }
            ),
            model_name="openai/gpt-oss-20b",
            provider="groq",
            latency_ms=15,
        )

    def fake_embed(_query, _settings):
        return [0.01] * 768

    def fake_exec(sql, params):
        assert "fn_ai_search_guidebook" in sql
        assert len(params) == 3
        return (
            [
                {
                    "source_key": "fifo:cara-kerja-dan-status-batch",
                    "feature_area": "fifo",
                    "title": "Cara Kerja Monitoring FIFO dan Arti Status SAFE, WARNING, EXPIRED",
                    "content": "Status SAFE aman, WARNING kurang dari 2 hari, EXPIRED melewati batas simpan.",
                    "vector_score": 0.85,
                    "fts_score": 0.72,
                    "hybrid_score": 0.811,
                }
            ],
            14,
        )

    def fake_stream(*, messages, settings):
        yield ("meta", {"model_name": "gemini-3.5-flash-lite", "provider": "google"})
        yield (
            "delta",
            {
                "delta": "Di Pantau Usia Simpan (/fifo), status SAFE berarti aman, WARNING kurang dari 2 hari, dan EXPIRED sudah lewat batas simpan."
            },
        )

    events = list(
        stream_chat_events(
            ChatRequest(message="Fitur Monitoring FIFO gunanya apa dan arti statusnya?"),
            _settings(),
            query_executor=fake_exec,
            llm_caller=fake_llm,
            stream_caller=fake_stream,
            embedder=fake_embed,
            today_wita=date(2026, 12, 16),
        )
    )
    verif = next(d for ev, d in events if ev == "verification")
    assert verif["verified"] is True
    assert verif["sources_used"] == ["rag_guidebook"]
    assert verif["citations"][0]["source"] == "Guidebook"
    assert verif["citations"][0]["source_key"] == "fifo:cara-kerja-dan-status-batch"


def test_rag_guidebook_below_threshold_returns_honest_not_found():
    def fake_llm(*, role, **_kwargs):
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "domains": ["rag_guidebook"],
                    "time_window_days": 14,
                    "sub_question": "Cara pasang WhatsApp Bot",
                    "out_of_domain": False,
                    "rejection_reason": None,
                }
            ),
            model_name="openai/gpt-oss-20b",
            provider="groq",
            latency_ms=10,
        )

    events = list(
        stream_chat_events(
            ChatRequest(message="Bagaimana cara ekspor otomatis ke Telegram dari aplikasi?"),
            _settings(),
            query_executor=lambda _sql, _params: ([], 9),
            llm_caller=fake_llm,
            embedder=lambda _q, _s: [0.02] * 768,
            today_wita=date(2026, 12, 16),
        )
    )
    verif = next(d for ev, d in events if ev == "verification")
    tokens = "".join(d["delta"] for ev, d in events if ev == "token")
    assert verif["data_status"] == "empty"
    assert verif["guardrail_reason"] == "no_matching_guidebook"
    assert "belum ditemukan di panduan resmi" in tokens


def test_retrieve_guidebook_chunks_handles_embedding_failure_gracefully():
    res = retrieve_guidebook_chunks(
        "Cara catat stok masuk",
        _settings(),
        embedder=lambda _q, _s: None,
    )
    assert res["ok"] is False
    assert res["chunks"] == []
    assert res["reason"] == "embedding_unavailable"


def test_embed_query_uses_gemini_embedding_001_caches_and_handles_timeout():
    clear_embedding_cache()
    calls = []

    class FakeResp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    def fake_post(url, headers=None, json=None, timeout=None):
        calls.append((url, headers, json, timeout))
        return FakeResp(200, {"embedding": {"values": [0.123] * 768}})

    vec1 = embed_query("  Cara baca   Monitoring FIFO  ", _settings(), http_post=fake_post)
    vec2 = embed_query("Cara baca Monitoring FIFO", _settings(), http_post=fake_post)

    assert vec1 is not None and len(vec1) == 768
    assert vec2 == vec1
    # Second normalized query must hit in-memory LRU cache without another HTTP request.
    assert len(calls) == 1
    url, headers, body, _timeout = calls[0]
    assert "gemini-embedding-001:embedContent" in url
    assert "?key=" not in url
    assert "test-gemini" not in url
    assert headers == {"Content-Type": "application/json", "x-goog-api-key": "test-gemini"}
    assert body["taskType"] == "RETRIEVAL_QUERY"
    assert body["outputDimensionality"] == 768

    clear_embedding_cache()

    def timeout_post(_url, headers=None, json=None, timeout=None):
        raise TimeoutError("simulated timeout")

    assert embed_query("Pertanyaan baru timeout", _settings(), http_post=timeout_post) is None
