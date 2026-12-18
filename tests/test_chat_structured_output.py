from datetime import date
import json
import sys
from pathlib import Path

AI_ROOT = Path(__file__).resolve().parents[1]
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.core.config import Settings  # noqa: E402
from app.llm.client import LLMResult  # noqa: E402
from app.prompts.chat import PROMPT_VERSION, SYNTHESIZER_SYSTEM_PROMPT, build_synthesizer_messages  # noqa: E402
from app.schemas.chat import ChatRequest  # noqa: E402
from app.services.chat import (  # noqa: E402
    _build_display_summary,
    _clean_presentation_artifacts,
    build_deterministic_chat_answer,
    stream_chat_events,
)
from app.services.chat_router import route_user_intent  # noqa: E402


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


def test_synthesizer_prompt_enforces_answer_first_and_no_technical_leaks():
    assert PROMPT_VERSION == "unified-chat-v1.1"
    assert "ANSWER-FIRST" in SYNTHESIZER_SYSTEM_PROMPT
    assert "Dilarang membocorkan nama kolom/enum teknis DB" in SYNTHESIZER_SYSTEM_PROMPT
    assert "Sabtu, 21 November 2026" in SYNTHESIZER_SYSTEM_PROMPT
    assert "Dilarang memakai backtick" in SYNTHESIZER_SYSTEM_PROMPT


def test_clean_presentation_artifacts_removes_leaks_and_keeps_numbers():
    raw_stock = (
        "Seluruh bahan tercatat memiliki stok layak pakai (`usable_stock`) sebanyak 0 "
        "dan berstatus `OUT_OF_STOCK`.\n"
        "Berikut rincian jumlah batch kedaluwarsa (`expired_unwasted_qty`): 1. Kentang: 14,15 kg."
    )
    cleaned_stock = _clean_presentation_artifacts(raw_stock)
    assert "`" not in cleaned_stock
    assert "usable_stock" not in cleaned_stock
    assert "expired_unwasted_qty" not in cleaned_stock
    assert "OUT_OF_STOCK" not in cleaned_stock
    assert "stok habis" in cleaned_stock
    assert "14,15 kg" in cleaned_stock

    raw_guide = "1. Buka halaman Catat Stok melalui tautan `/catat-stok`."
    cleaned_guide = _clean_presentation_artifacts(raw_guide)
    assert "`" not in cleaned_guide
    assert "/catat-stok" not in cleaned_guide
    assert "Catat Stok" in cleaned_guide


def test_deterministic_answer_uses_indonesian_dates_markdown_and_display_summary():
    sql_sections = [
        {
            "domain": "sql_stock_status",
            "data_status": "sufficient",
            "rows": [
                {
                    "ingredient_name": "Daging Sirloin",
                    "base_unit": "kg",
                    "usable_stock": 0.0,
                    "min_stock_alert": 3.0,
                    "expiring_soon_qty": 1.25,
                    "expired_unwasted_qty": 0.5,
                    "nearest_expiry_date": "2026-12-18",
                    "stock_status": "OUT_OF_STOCK",
                }
            ],
        }
    ]
    ans = build_deterministic_chat_answer(
        sql_sections=sql_sections,
        ml_ctx=None,
        rag_chunks=[],
        data_status="sufficient",
    )
    assert "**Status stok dan batch FIFO:**" in ans
    assert "18 Desember 2026" in ans
    assert "2026-12-18" not in ans
    assert "OUT_OF_STOCK" not in ans

    summary = _build_display_summary(sql_sections, None)
    assert 1 <= len(summary) <= 3
    assert summary[0] == {"label": "Stok Habis", "value": "1 bahan"}


def test_stream_cleans_leaked_columns_silently_and_caps_guidebook_citations_to_two():
    # 1. Failover SQL narrative leaking `usable_stock` & `OUT_OF_STOCK` gets polished via corrected_answer
    # without tripping guardrail_triggered=True.
    def fake_llm_stock(*, role, **_kwargs):
        if role == "router":
            return LLMResult(
                ok=True,
                raw_text=json.dumps(
                    {
                        "domains": ["sql_stock_status"],
                        "time_window_days": 7,
                        "sub_question": "Cek stok habis",
                        "out_of_domain": False,
                        "rejection_reason": None,
                    }
                ),
                model_name="openai/gpt-oss-20b",
                provider="groq",
                latency_ms=10,
            )
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "sql": (
                        "SELECT ingredient_name, base_unit, usable_stock, stock_status "
                        "FROM public.fn_ai_stock_status() LIMIT 10"
                    ),
                    "purpose": "Cek stok",
                }
            ),
            model_name="openai/gpt-oss-20b",
            provider="groq",
            latency_ms=10,
        )

    def leaky_stream(*, messages, settings):
        yield ("meta", {"model_name": "openai/gpt-oss-20b", "provider": "groq"})
        yield (
            "delta",
            {"delta": "Buncis memiliki stok layak pakai (`usable_stock`) 0 kg dan berstatus `OUT_OF_STOCK`."},
        )

    events_stock = list(
        stream_chat_events(
            ChatRequest(message="Apakah ada warning stok?"),
            _settings(),
            query_executor=lambda _sql, _params: (
                [{"ingredient_name": "Buncis", "base_unit": "kg", "usable_stock": 0.0, "stock_status": "OUT_OF_STOCK"}],
                8,
            ),
            llm_caller=fake_llm_stock,
            stream_caller=leaky_stream,
            today_wita=date(2026, 12, 18),
        )
    )
    verif_stock = next(d for ev, d in events_stock if ev == "verification")
    assert verif_stock["verified"] is True
    assert verif_stock["guardrail_triggered"] is False
    assert verif_stock["corrected_answer"] is not None
    assert "`" not in verif_stock["corrected_answer"]
    assert "usable_stock" not in verif_stock["corrected_answer"]
    assert "OUT_OF_STOCK" not in verif_stock["corrected_answer"]
    assert verif_stock["display_summary"] == [{"label": "Stok Habis", "value": "1 bahan"}]

    # 2. 4 retrieved guidebook chunks (including duplicate) -> max 2 highest-scoring citations emitted.
    def fake_llm_rag(*, role, **_kwargs):
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "domains": ["rag_guidebook"],
                    "time_window_days": 14,
                    "sub_question": "Cara pakai Catat Stok",
                    "out_of_domain": False,
                    "rejection_reason": None,
                }
            ),
            model_name="openai/gpt-oss-20b",
            provider="groq",
            latency_ms=10,
        )

    chunks = [
        {"source_key": "stok:c", "feature_area": "stok", "title": "Panduan C", "content": "Isi C", "hybrid_score": 0.70},
        {"source_key": "stok:a", "feature_area": "stok", "title": "Panduan A", "content": "Isi A", "hybrid_score": 0.92},
        {"source_key": "stok:a", "feature_area": "stok", "title": "Panduan A", "content": "Isi A", "hybrid_score": 0.91},
        {"source_key": "stok:b", "feature_area": "stok", "title": "Panduan B", "content": "Isi B", "hybrid_score": 0.85},
    ]

    def rag_stream(*, messages, settings):
        yield ("meta", {"model_name": "gemini-3.5-flash-lite", "provider": "google"})
        yield ("delta", {"delta": "**Langkah Catat Stok:**\n1. Buka halaman Catat Stok."})

    events_rag = list(
        stream_chat_events(
            ChatRequest(message="Cara pakai fitur catat stok?"),
            _settings(),
            query_executor=lambda _sql, _params: (chunks, 9),
            llm_caller=fake_llm_rag,
            stream_caller=rag_stream,
            embedder=lambda _q, _s: [0.01] * 768,
            today_wita=date(2026, 12, 18),
        )
    )
    verif_rag = next(d for ev, d in events_rag if ev == "verification")
    guide_cits = [c for c in verif_rag["citations"] if c.get("source") == "Guidebook"]
    assert len(guide_cits) == 2
    assert [c["source_key"] for c in guide_cits] == ["stok:a", "stok:b"]


def test_indonesian_weekday_and_full_month_dates_across_context_sanitizer_and_stream():
    # 1. Context sent to Model 2 pre-formats dates with Indonesian weekday + full month and hides 'sparse'.
    msgs = build_synthesizer_messages(
        user_message="paling ramai hari apa",
        today_wita="2026-12-18",
        history=[],
        sql_sections=[
            {
                "domain": "sql_menu_sales",
                "data_status": "sparse",
                "rows": [{"wita_date": "2026-11-21", "tx_count": 10, "total_revenue": 1500000.0}],
            }
        ],
        ml_ctx=None,
        rag_chunks=[],
    )
    user_blob = msgs[-1]["content"]
    assert "Jumat, 18 Desember 2026" in user_blob
    assert "Sabtu, 21 November 2026" in user_blob
    assert "2026-11-21" not in user_blob
    assert "sparse" not in user_blob.lower()

    # 2. Presentation sanitizer converts raw ISO/slash/short-month dates to weekday + full month without duplicating days.
    raw = (
        "Transaksi tercatat pada 2026-11-21 dan 18/12/2026 (hari Sabtu, 2026-11-21) "
        "dengan status bersifat sparse pada 21 Nov 2026."
    )
    cleaned = _clean_presentation_artifacts(raw)
    assert "2026-11-21" not in cleaned
    assert "18/12/2026" not in cleaned
    assert "Sabtu, Sabtu" not in cleaned
    assert "sparse" not in cleaned.lower()
    assert "Sabtu, 21 November 2026" in cleaned
    assert "Jumat, 18 Desember 2026" in cleaned

    # 3. Heuristic router & full stream for "paling ramai hari apa".
    fail_llm = LLMResult(ok=False, raw_text="", model_name="", provider="", latency_ms=0, error_message="offline")
    plan, _ = route_user_intent("paling ramai hari apa", _settings(), llm_caller=lambda **_kw: fail_llm)
    assert "sql_menu_sales" in plan.domains

    def busy_llm(*, role, **_kwargs):
        if role == "router":
            return LLMResult(
                ok=True,
                raw_text=json.dumps(
                    {
                        "domains": ["sql_menu_sales"],
                        "time_window_days": 30,
                        "sub_question": "Hari dengan transaksi paling ramai dalam 30 hari",
                        "out_of_domain": False,
                        "rejection_reason": None,
                    }
                ),
                model_name="openai/gpt-oss-20b",
                provider="groq",
                latency_ms=10,
            )
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "sql": "SELECT wita_date, SUM(tx_count) AS tx_count FROM public.fn_ai_daily_menu_sales(30) GROUP BY wita_date LIMIT 10",
                    "purpose": "Cek hari ramai",
                }
            ),
            model_name="openai/gpt-oss-20b",
            provider="groq",
            latency_ms=10,
        )

    events = list(
        stream_chat_events(
            ChatRequest(message="paling ramai hari apa"),
            _settings(),
            query_executor=lambda _sql, _params: ([{"wita_date": "2026-11-21", "tx_count": 10}], 9),
            llm_caller=busy_llm,
            stream_caller=lambda **_kw: iter(
                [
                    ("meta", {"model_name": "gemini-3.5-flash-lite", "provider": "google"}),
                    ("delta", {"delta": "Transaksi tercatat pada tanggal 2026-11-21 dengan jumlah 10 transaksi."}),
                ]
            ),
            today_wita=date(2026, 12, 18),
        )
    )
    verif = next(d for ev, d in events if ev == "verification")
    assert verif["verified"] is True
    assert verif["guardrail_triggered"] is False
    assert verif["corrected_answer"] is not None
    assert "Sabtu, 21 November 2026" in verif["corrected_answer"]
    assert "2026-11-21" not in verif["corrected_answer"]
