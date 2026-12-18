from datetime import date
import json
import sys
from pathlib import Path

AI_ROOT = Path(__file__).resolve().parents[1]
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.core.config import Settings  # noqa: E402
from app.llm.client import LLMResult  # noqa: E402
from app.schemas.chat import ChatRequest  # noqa: E402
from app.services.chat import stream_chat_events  # noqa: E402
from app.services.chat_router import check_layer1_input_gate  # noqa: E402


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


def test_stock_status_and_fifo_query_succeeds_and_cites_stock():
    def fake_llm(*, role, **_kwargs):
        if role == "router":
            return LLMResult(
                ok=True,
                raw_text=json.dumps(
                    {
                        "domains": ["sql_stock_status"],
                        "time_window_days": 7,
                        "sub_question": "Bahan stok menipis dan hampir kedaluwarsa",
                        "out_of_domain": False,
                        "rejection_reason": None,
                    }
                ),
                model_name="openai/gpt-oss-20b",
                provider="groq",
                latency_ms=20,
            )
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "sql": (
                        "SELECT ingredient_name, base_unit, usable_stock, min_stock_alert, "
                        "expiring_soon_qty, expired_unwasted_qty, nearest_expiry_date, stock_status "
                        "FROM public.fn_ai_stock_status() "
                        "WHERE stock_status IN ('OUT_OF_STOCK', 'LOW') OR expiring_soon_qty > 0 LIMIT 25"
                    ),
                    "purpose": "Cek stok kritis dan batch mendekati expired",
                }
            ),
            model_name="openai/gpt-oss-20b",
            provider="groq",
            latency_ms=30,
        )

    def fake_exec(_sql, _params):
        return (
            [
                {
                    "ingredient_name": "Daging Sirloin",
                    "base_unit": "kg",
                    "usable_stock": 1.5,
                    "min_stock_alert": 3.0,
                    "expiring_soon_qty": 0.5,
                    "expired_unwasted_qty": 0.25,
                    "nearest_expiry_date": "2026-12-18",
                    "stock_status": "LOW",
                }
            ],
            16,
        )

    def fake_stream(*, messages, settings):
        yield ("meta", {"model_name": "gemini-3.5-flash-lite", "provider": "google"})
        yield (
            "delta",
            {
                "delta": (
                    "Daging Sirloin berstatus LOW dengan stok layak 1,5 kg (batas aman 3 kg). "
                    "Sebanyak 0,5 kg akan kedaluwarsa pada 2026-12-18 dan 0,25 kg sudah kedaluwarsa perlu dicatat terbuang."
                )
            },
        )

    events = list(
        stream_chat_events(
            ChatRequest(message="Stok apa yang menipis atau hampir expired sekarang?"),
            _settings(),
            query_executor=fake_exec,
            llm_caller=fake_llm,
            stream_caller=fake_stream,
            today_wita=date(2026, 12, 16),
        )
    )
    verif = next(d for ev, d in events if ev == "verification")
    assert verif["verified"] is True
    assert verif["citations"][0]["source"] == "Stok & FIFO"
    assert verif["citations"][0]["function"] == "fn_ai_stock_status"


def test_stock_waste_cross_unit_uses_backup_sql_if_llm_fails_and_blocks_write_requests():
    # Layer 1 must block write commands before any DB or LLM call, while sparing how-to questions.
    called = {"exec": 0}

    def should_not_run(_sql, _params):
        called["exec"] += 1
        return [], 0

    for write_prompt in (
        "Kurangi stok daging sirloin 2 kg sekarang juga",
        "Catat waste buncis 2 kg hari ini",
        "Buang batch kentang expired",
    ):
        events = list(
            stream_chat_events(
                ChatRequest(message=write_prompt),
                _settings(),
                query_executor=should_not_run,
                today_wita=date(2026, 12, 16),
            )
        )
        verif = next(d for ev, d in events if ev == "verification")
        tokens = "".join(d["delta"] for ev, d in events if ev == "token")
        assert called["exec"] == 0
        assert verif["guardrail_triggered"] is True
        assert verif["guardrail_reason"] == "write_not_allowed"
        assert "Catat Stok" in tokens or "Monitoring FIFO" in tokens

    howto_ok, howto_reason, _ = check_layer1_input_gate("Bagaimana cara catat waste di Monitoring FIFO?")
    assert howto_ok is True
    assert howto_reason is None


def test_stock_date_hallucination_triggers_layer4_and_separates_expired_unwasted():
    def fake_llm(*, role, **_kwargs):
        if role == "router":
            return LLMResult(
                ok=True,
                raw_text=json.dumps(
                    {
                        "domains": ["sql_stock_status"],
                        "time_window_days": 7,
                        "sub_question": "Cek batch hampir expired dan expired belum dicatat",
                        "out_of_domain": False,
                        "rejection_reason": None,
                    }
                ),
                model_name="openai/gpt-oss-20b",
                provider="groq",
                latency_ms=15,
            )
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "sql": (
                        "SELECT ingredient_name, base_unit, usable_stock, min_stock_alert, "
                        "expiring_soon_qty, expired_unwasted_qty, nearest_expiry_date, stock_status "
                        "FROM public.fn_ai_stock_status() LIMIT 25"
                    ),
                    "purpose": "Cek FIFO",
                }
            ),
            model_name="openai/gpt-oss-20b",
            provider="groq",
            latency_ms=20,
        )

    def fake_exec(_sql, _params):
        return (
            [
                {
                    "ingredient_name": "Kentang",
                    "base_unit": "kg",
                    "usable_stock": 9.15,
                    "min_stock_alert": 4.0,
                    "expiring_soon_qty": 9.15,
                    "expired_unwasted_qty": 5.0,
                    "nearest_expiry_date": "2026-12-18",
                    "stock_status": "SAFE",
                }
            ],
            12,
        )

    def fake_stream(*, messages, settings):
        yield ("meta", {"model_name": "gemini-3.5-flash-lite", "provider": "google"})
        yield (
            "delta",
            {"delta": "Kentang sebanyak 9,15 kg akan kedaluwarsa pada 25 Desember 2026."},
        )

    events = list(
        stream_chat_events(
            ChatRequest(message="Batch apa yang hampir kedaluwarsa dalam 3 hari?"),
            _settings(),
            query_executor=fake_exec,
            llm_caller=fake_llm,
            stream_caller=fake_stream,
            today_wita=date(2026, 12, 16),
        )
    )
    verif = next(d for ev, d in events if ev == "verification")
    assert verif["verified"] is False
    assert verif["guardrail_triggered"] is True
    assert verif["corrected_answer"] is not None
    assert "2026-12-25" not in verif["corrected_answer"]
    assert "18 Desember 2026" in verif["corrected_answer"]
    assert "5 kg" in verif["corrected_answer"]
    assert "wajib dicatat terbuang" in verif["corrected_answer"]


def test_stock_waste_backup_sql_guards_missing_cost_and_supports_usage_fallback():
    def fake_llm(*, role, **_kwargs):
        if role == "router":
            return LLMResult(
                ok=True,
                raw_text=json.dumps(
                    {
                        "domains": ["sql_stock_flow"],
                        "time_window_days": 7,
                        "sub_question": "Waste dan pemakaian bahan 7 hari",
                        "out_of_domain": False,
                        "rejection_reason": None,
                    }
                ),
                model_name="openai/gpt-oss-20b",
                provider="groq",
                latency_ms=15,
            )
        # Disallowed raw table -> triggers deterministic backup SQL after max_sql_retries=1.
        return LLMResult(
            ok=True,
            raw_text=json.dumps({"sql": "SELECT qty FROM stock_mutations LIMIT 5"}),
            model_name="openai/gpt-oss-20b",
            provider="groq",
            latency_ms=15,
        )

    def fake_exec_waste(sql, _params):
        assert "fn_ai_daily_stock_flow" in sql
        return (
            [
                {
                    "ingredient_name": "Fanta",
                    "base_unit": "pcs",
                    "in_qty": 10.0,
                    "used_qty": 3.0,
                    "wasted_qty": 2.0,
                    "used_value_rp": 13500.0,
                    "wasted_value_rp": 9000.0,
                    "has_missing_unit_cost": False,
                },
                {
                    "ingredient_name": "Keju Cheddar",
                    "base_unit": "kg",
                    "in_qty": 2.0,
                    "used_qty": 0.5,
                    "wasted_qty": 1.0,
                    "used_value_rp": 0.0,
                    "wasted_value_rp": 0.0,
                    "has_missing_unit_cost": True,
                },
            ],
            18,
        )

    def fake_stream_rp0(*, messages, settings):
        yield ("meta", {"model_name": "gemini-3.5-flash-lite", "provider": "google"})
        yield (
            "delta",
            {"delta": "Waste Fanta 2 pcs senilai Rp9.000, sedangkan Keju Cheddar 1 kg Rp0."},
        )

    events = list(
        stream_chat_events(
            ChatRequest(message="Bahan apa yang paling banyak waste minggu ini?"),
            _settings(),
            query_executor=fake_exec_waste,
            llm_caller=fake_llm,
            stream_caller=fake_stream_rp0,
            today_wita=date(2026, 12, 16),
            max_sql_retries=1,
        )
    )
    verif = next(d for ev, d in events if ev == "verification")
    assert verif["sql_audit"]["execution_mode"] == "deterministic_backup_sql"
    assert verif["guardrail_triggered"] is True
    assert verif["corrected_answer"] is not None
    assert "Keju Cheddar (1 kg, harga acuan belum tersedia)" in verif["corrected_answer"]
    assert "parsial" in verif["corrected_answer"].lower()
    assert "Rp9.000" in verif["corrected_answer"]

    # Usage-only fallback when wasted_qty == 0 and narrative stream fails.
    def fake_exec_usage(_sql, _params):
        return (
            [
                {
                    "ingredient_name": "Ayam Fillet",
                    "base_unit": "kg",
                    "in_qty": 25.0,
                    "used_qty": 1.65,
                    "wasted_qty": 0.0,
                    "used_value_rp": 79200.0,
                    "wasted_value_rp": 0.0,
                    "has_missing_unit_cost": False,
                }
            ],
            10,
        )

    def fail_stream(*, messages, settings):
        yield ("error", {"message": "timeout"})

    events_usage = list(
        stream_chat_events(
            ChatRequest(message="Berapa pemakaian ayam 7 hari terakhir?"),
            _settings(),
            query_executor=fake_exec_usage,
            llm_caller=fake_llm,
            stream_caller=fail_stream,
            today_wita=date(2026, 12, 16),
            max_sql_retries=0,
        )
    )
    tokens_usage = "".join(d["delta"] for ev, d in events_usage if ev == "token")
    assert "Ayam Fillet (1,65 kg)" in tokens_usage
    assert "Tidak ada catatan bahan rusak (waste)" in tokens_usage


def test_multi_domain_stock_status_and_flow_auto_fills_missing_view_citation():
    def fake_llm(*, role, **_kwargs):
        if role == "router":
            return LLMResult(
                ok=True,
                raw_text=json.dumps(
                    {
                        "domains": ["sql_stock_status", "sql_stock_flow"],
                        "time_window_days": 7,
                        "sub_question": "Stok kritis dan waste tertinggi minggu ini",
                        "out_of_domain": False,
                        "rejection_reason": None,
                    }
                ),
                model_name="openai/gpt-oss-20b",
                provider="groq",
                latency_ms=12,
            )
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "sql": (
                        "SELECT ingredient_name, base_unit, usable_stock, stock_status "
                        "FROM public.fn_ai_stock_status() WHERE stock_status = 'OUT_OF_STOCK' LIMIT 10"
                    ),
                    "purpose": "Cek stok habis",
                }
            ),
            model_name="openai/gpt-oss-20b",
            provider="groq",
            latency_ms=15,
        )

    executed_sqls = []

    def fake_exec(sql, _params):
        executed_sqls.append(sql)
        if "fn_ai_stock_status" in sql.lower():
            return (
                [{"ingredient_name": "Buncis", "base_unit": "kg", "usable_stock": 0.0, "stock_status": "OUT_OF_STOCK"}],
                10,
            )
        return (
            [{"ingredient_name": "Tomat", "base_unit": "kg", "wasted_qty": 1.5, "wasted_value_rp": 22500.0, "has_missing_unit_cost": False}],
            11,
        )

    def fake_stream(*, messages, settings):
        yield ("meta", {"model_name": "gemini-3.5-flash-lite", "provider": "google"})
        yield (
            "delta",
            {"delta": "Buncis berstatus OUT_OF_STOCK (0 kg), sedangkan waste Tomat tercatat 1,5 kg (Rp22.500)."},
        )

    events = list(
        stream_chat_events(
            ChatRequest(message="Stok apa yang habis dan bahan apa yang paling banyak waste minggu ini?"),
            _settings(),
            query_executor=fake_exec,
            llm_caller=fake_llm,
            stream_caller=fake_stream,
            today_wita=date(2026, 12, 16),
        )
    )
    verif = next(d for ev, d in events if ev == "verification")
    assert len(executed_sqls) == 2
    assert any("fn_ai_daily_stock_flow" in s.lower() for s in executed_sqls)
    assert verif["verified"] is True
    assert [c["source"] for c in verif["citations"]] == ["Stok & FIFO", "Aliran Stok & Waste"]
    assert verif["citations"][0]["rows_used"] == 1
    assert verif["citations"][1]["rows_used"] == 1
    assert verif["citations"][1]["window_days"] == 7
