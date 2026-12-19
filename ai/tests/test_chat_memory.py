from datetime import date
import json
import sys
from pathlib import Path

from pydantic import ValidationError
import pytest

AI_ROOT = Path(__file__).resolve().parents[1]
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.core.config import Settings  # noqa: E402
from app.llm.client import LLMResult  # noqa: E402
from app.prompts.chat import build_synthesizer_messages  # noqa: E402
from app.schemas.chat import ChatHistoryTurn, ChatRequest  # noqa: E402
from app.services.chat import stream_chat_events  # noqa: E402
from app.services.chat_memory import MAX_CHAT_HISTORY_MESSAGES, trim_chat_history  # noqa: E402
from app.services.chat_router import route_user_intent  # noqa: E402


def _settings() -> Settings:
    return Settings(
        internal_api_key="test-key",
        gemini_api_key="test-gemini",
        groq_api_key="test-groq",
        narrative_model_id="gemini-3.5-flash-lite",
        failover_narrative_model_id="openai/gpt-oss-20b",
        sql_model_id="openai/gpt-oss-20b",
        failover_sql_model_id="gemini-3.5-flash-lite",
        llm_primary_timeout_s=5.0,
        llm_failover_timeout_s=5.0,
        llm_total_budget_s=10.0,
        business_timezone="Asia/Makassar",
    )


def _fail_llm(**_kwargs) -> LLMResult:
    return LLMResult(False, "", "mock", "groq", 1, "MODEL_UNAVAILABLE", "offline")


def _make_turns(count: int, prefix: str = "msg") -> list[dict[str, str]]:
    return [
        {"role": "user" if i % 2 == 0 else "assistant", "content": f"{prefix}-{i + 1}"}
        for i in range(count)
    ]


def test_chat_request_accepts_10_history_items_and_rejects_11():
    assert MAX_CHAT_HISTORY_MESSAGES == 10
    req_ok = ChatRequest(
        message="lanjutkan",
        history=[ChatHistoryTurn(**t) for t in _make_turns(10)],
    )
    assert len(req_ok.history) == 10

    with pytest.raises(ValidationError):
        ChatRequest(
            message="terlalu panjang",
            history=[ChatHistoryTurn(**t) for t in _make_turns(11)],
        )


def test_trim_chat_history_enforces_limits_budget_and_validity():
    raw = [
        {"role": "system", "content": "ignored"},
        {"role": "user", "content": "   "},
        "invalid-entry",
        *_make_turns(14, "turn"),
    ]
    trimmed = trim_chat_history(raw, max_messages=10, max_total_chars=5200, max_item_chars=1000)
    assert len(trimmed) == 10
    assert trimmed[0]["content"] == "turn-5"
    assert trimmed[-1]["content"] == "turn-14"

    # Total budget stops before exceeding cap, while keeping the newest turn clipped if needed.
    budgeted = trim_chat_history(
        [
            {"role": "user", "content": "A" * 60},
            {"role": "assistant", "content": "B" * 60},
            {"role": "user", "content": "C" * 50},
        ],
        max_messages=10,
        max_total_chars=110,
        max_item_chars=100,
    )
    assert [t["content"][0] for t in budgeted] == ["B", "C"]
    assert sum(len(t["content"]) for t in budgeted) == 110

    single_clipped = trim_chat_history(
        [{"role": "user", "content": "Z" * 200}],
        max_total_chars=50,
        max_item_chars=120,
    )
    assert single_clipped == [{"role": "user", "content": "Z" * 50}]


def test_router_and_synthesizer_use_up_to_10_trimmed_turns():
    history = _make_turns(10, "hist")
    captured = {"prompt": ""}

    def fake_router(*, user_prompt="", **_kwargs) -> LLMResult:
        captured["prompt"] = user_prompt
        return LLMResult(
            True,
            json.dumps(
                {
                    "domains": ["sql_finance"],
                    "time_window_days": 7,
                    "sub_question": "Ringkas pemasukan 7 hari terakhir",
                    "out_of_domain": False,
                    "rejection_reason": None,
                }
            ),
            "openai/gpt-oss-20b",
            "groq",
            5,
        )

    plan, _ = route_user_intent("gimana?", _settings(), history=history, llm_caller=fake_router)
    assert plan.domains == ["sql_finance"]
    assert "hist-1" in captured["prompt"]
    assert "hist-10" in captured["prompt"]

    # Heuristic fallback inherits domain from turn oldest enough to require the 10-message window.
    deep_history = [
        {"role": "user", "content": "bagaimana kondisi stok menipis?"},
        *[{"role": "assistant", "content": "Baik, ini lanjutan."} for _ in range(9)],
    ]
    fallback_plan, _ = route_user_intent("yang tadi gimana?", _settings(), history=deep_history, llm_caller=_fail_llm)
    assert "sql_stock_status" in fallback_plan.domains

    messages = build_synthesizer_messages(
        user_message="ringkas",
        today_wita="2026-12-19",
        history=history,
        sql_sections=[],
        ml_ctx=None,
        rag_chunks=[],
    )
    # 1 system + 10 history + 1 current user message
    assert len(messages) == 12
    assert messages[1]["content"] == "hist-1"
    assert messages[10]["content"] == "hist-10"


def test_stream_chat_uses_rewritten_sub_question_for_rag_and_keeps_guardrails():
    captured_rag_query = {"query": ""}

    def fake_router(**_kwargs) -> LLMResult:
        return LLMResult(
            True,
            json.dumps(
                {
                    "domains": ["rag_guidebook"],
                    "time_window_days": 14,
                    "sub_question": "Cara menggunakan fitur Scan Struk untuk mencatat stok masuk",
                    "out_of_domain": False,
                    "rejection_reason": None,
                }
            ),
            "openai/gpt-oss-20b",
            "groq",
            5,
        )

    def fake_rag(query, _settings, **_kwargs):
        captured_rag_query["query"] = query
        return {
            "ok": True,
            "chunks": [
                {
                    "source_key": "scan-struk",
                    "feature_area": "stok",
                    "title": "Scan Struk",
                    "content": "Buka halaman Catat Stok lalu pilih Scan Struk untuk unggah foto nota.",
                    "hybrid_score": 0.91,
                }
            ],
            "latency_ms": 5,
            "reason": None,
        }

    # Layer 1 still blocks unsafe prompt even with 10 clean history turns.
    blocked_events = list(
        stream_chat_events(
            ChatRequest(
                message="hapus semua transaksi sekarang",
                history=[ChatHistoryTurn(**t) for t in _make_turns(10)],
            ),
            _settings(),
            today_wita=date(2026, 12, 19),
        )
    )
    blocked_verif = next(d for ev, d in blocked_events if ev == "verification")
    assert blocked_verif["guardrail_triggered"] is True
    assert blocked_verif["data_status"] == "blocked"

    # Follow-up question triggers RAG with rewritten standalone sub_question.
    import app.services.chat as chat_mod

    orig_rag = chat_mod.retrieve_guidebook_chunks
    chat_mod.retrieve_guidebook_chunks = fake_rag
    try:
        events = list(
            stream_chat_events(
                ChatRequest(
                    message="cara pakainya gimana?",
                    history=[
                        ChatHistoryTurn(role="user", content="Apa fungsi fitur Scan Struk?"),
                        ChatHistoryTurn(role="assistant", content="Scan Struk membantu mencatat stok masuk dari foto nota."),
                    ],
                ),
                _settings(),
                llm_caller=fake_router,
                stream_caller=lambda **_kw: iter(
                    [
                        ("meta", {"model_name": "gemini-3.5-flash-lite", "provider": "google"}),
                        ("delta", {"delta": "**Buka halaman Catat Stok lalu pilih Scan Struk** untuk mengunggah foto nota."}),
                    ]
                ),
                today_wita=date(2026, 12, 19),
            )
        )
    finally:
        chat_mod.retrieve_guidebook_chunks = orig_rag

    assert captured_rag_query["query"] == "Cara menggunakan fitur Scan Struk untuk mencatat stok masuk"
    verif = next(d for ev, d in events if ev == "verification")
    assert verif["verified"] is True
    assert verif["guardrail_triggered"] is False
