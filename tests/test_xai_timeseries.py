from datetime import date, datetime
import json
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

AI_ROOT = Path(__file__).resolve().parents[1]
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.core.config import Settings, get_settings  # noqa: E402
from app.llm.client import LLMResult  # noqa: E402
from app.main import app  # noqa: E402
from app.prompts.xai_timeseries import format_rows_as_pipe_table  # noqa: E402
from app.schemas.xai_timeseries import XaiTimeseriesRequest  # noqa: E402
from app.services.xai_timeseries import analyze_timeseries, clear_timeseries_cache  # noqa: E402


TEST_KEY = "test-internal-api-key-minimum-32-chars-ok"


def make_settings(**overrides) -> Settings:
    base = {
        "internal_api_key": TEST_KEY,
        "gemini_api_key": "",
        "groq_api_key": "",
        "narrative_model_id": "gemini-3.5-flash-lite",
        "failover_narrative_model_id": "openai/gpt-oss-20b",
        "sql_model_id": "openai/gpt-oss-20b",
        "failover_sql_model_id": "gemini-3.5-flash-lite",
        "llm_primary_timeout_s": 8.0,
        "llm_failover_timeout_s": 8.0,
        "llm_total_budget_s": 20.0,
        "business_timezone": "Asia/Makassar",
        "ai_readonly_database_url": "",
        "timeseries_cache_ttl_s": 300,
    }
    base.update(overrides)
    return Settings(**base)


def test_http_auth_validation_and_missing_dsn():
    clear_timeseries_cache()
    app.dependency_overrides[get_settings] = lambda: make_settings()
    client = TestClient(app)
    try:
        unauth = client.post(
            "/internal/v1/xai/timeseries",
            json={"period": "weekly", "analysis_type": "finance"},
        )
        assert unauth.status_code == 401
        assert unauth.json()["code"] == "INVALID_INTERNAL_KEY"

        bad_extra = client.post(
            "/internal/v1/xai/timeseries",
            headers={"X-Internal-Api-Key": TEST_KEY},
            json={"period": "weekly", "analysis_type": "finance", "free_text": "DROP TABLE users"},
        )
        assert bad_extra.status_code == 400
        assert bad_extra.json()["code"] == "INVALID_INPUT"

        future = client.post(
            "/internal/v1/xai/timeseries",
            headers={"X-Internal-Api-Key": TEST_KEY},
            json={"period": "weekly", "analysis_type": "finance", "anchor_date": "2099-01-01"},
        )
        assert future.status_code == 400
        assert future.json()["code"] == "INVALID_INPUT"

        too_old = client.post(
            "/internal/v1/xai/timeseries",
            headers={"X-Internal-Api-Key": TEST_KEY},
            json={"period": "weekly", "analysis_type": "finance", "anchor_date": "2020-01-01"},
        )
        assert too_old.status_code == 400
        assert too_old.json()["code"] == "INVALID_INPUT"

        today_str = datetime.now(ZoneInfo("Asia/Makassar")).date().isoformat()
        no_dsn = client.post(
            "/internal/v1/xai/timeseries",
            headers={"X-Internal-Api-Key": TEST_KEY, "X-Request-Id": "req-ts-1"},
            json={"period": "weekly", "analysis_type": "finance", "anchor_date": today_str},
        )
        assert no_dsn.status_code == 503
        assert no_dsn.headers["X-Request-Id"] == "req-ts-1"
        assert no_dsn.json()["code"] == "MODEL_UNAVAILABLE"
    finally:
        app.dependency_overrides.clear()


def test_empty_short_circuit_zero_llm_calls():
    clear_timeseries_cache()
    llm_calls = []

    def fail_if_called(**_kwargs):
        llm_calls.append(1)
        raise AssertionError("LLM must not be called when active_days == 0")

    def exec_empty(_sql, _params=None):
        return [{"active_days": 0}], 4

    req = XaiTimeseriesRequest(period="weekly", analysis_type="finance", anchor_date="2026-12-12")
    res = analyze_timeseries(
        req,
        make_settings(),
        query_executor=exec_empty,
        llm_caller=fail_if_called,
        today_wita=date(2026, 12, 12),
    )
    assert llm_calls == []
    assert res.data_status == "empty"
    assert res.guardrail_triggered is True
    assert res.guardrail_reason == "insufficient_context"
    assert res.sql_audit.execution_mode == "short_circuit"


def test_agentic_sql_happy_path_sparse_and_cache_hit():
    clear_timeseries_cache()
    settings = make_settings()
    db_calls = []
    llm_calls = []

    sample_rows = [
        {
            "period_label": "current",
            "type": "income",
            "category": "Penjualan Kasir",
            "payment_method": "QRIS",
            "total_tx": 40,
            "total_amount": 5000000.0,
        },
        {
            "period_label": "previous",
            "type": "income",
            "category": "Penjualan Kasir",
            "payment_method": "QRIS",
            "total_tx": 32,
            "total_amount": 4000000.0,
        },
        {
            "period_label": "current",
            "type": "expense",
            "category": "Bahan baku",
            "payment_method": "Transfer bank",
            "total_tx": 4,
            "total_amount": 1500000.0,
        },
        {
            "period_label": "previous",
            "type": "expense",
            "category": "Bahan baku",
            "payment_method": "Transfer bank",
            "total_tx": 4,
            "total_amount": 1500000.0,
        },
    ]

    def fake_exec(sql, params=None):
        db_calls.append((sql, params))
        if "COUNT(DISTINCT wita_date)" in sql:
            assert params == (7, "2026-12-06", "2026-12-12")
            return [{"active_days": 2}], 5  # sparse (< 3)
        return sample_rows, 18

    def fake_llm(*, role, **_kwargs):
        llm_calls.append(role)
        if role == "sql":
            return LLMResult(
                ok=True,
                raw_text=json.dumps(
                    {
                        "sql": (
                            "SELECT CASE WHEN wita_date BETWEEN '2026-12-06' AND '2026-12-12' "
                            "THEN 'current' ELSE 'previous' END AS period_label, "
                            "type, category, payment_method, SUM(tx_count) AS total_tx, "
                            "ROUND(SUM(total_amount)::numeric, 2) AS total_amount "
                            "FROM public.fn_ai_daily_financial_summary(14) "
                            "WHERE wita_date BETWEEN '2026-11-29' AND '2026-12-12' "
                            "GROUP BY period_label, type, category, payment_method LIMIT 30"
                        )
                    }
                ),
                model_name="openai/gpt-oss-20b",
                provider="groq",
                latency_ms=420,
                prompt_tokens=180,
                completion_tokens=75,
            )
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "executive_summary": "Pemasukan naik 25% menjadi Rp5.000.000 dibanding periode sebelumnya Rp4.000.000.",
                    "insights": ["QRIS menyumbang Rp5.000.000 dari 40 transaksi."],
                    "recommendations": ["Lanjutkan pencatatan transaksi harian."],
                }
            ),
            model_name="gemini-3.5-flash-lite",
            provider="google",
            latency_ms=610,
            prompt_tokens=290,
            completion_tokens=110,
        )

    req = XaiTimeseriesRequest(period="weekly", analysis_type="finance", anchor_date="2026-12-12")
    res1 = analyze_timeseries(
        req,
        settings,
        query_executor=fake_exec,
        llm_caller=fake_llm,
        today_wita=date(2026, 12, 12),
    )
    assert res1.data_status == "sparse"
    assert res1.guardrail_triggered is False
    assert res1.sql_audit.execution_mode == "agentic_sql"
    assert res1.sql_audit.retry_count == 0
    assert res1.sql_audit.cache_hit is False
    assert res1.metadata.prompt_tokens == 470
    assert res1.metadata.completion_tokens == 185
    assert res1.key_metrics[0].key == "total_income"
    assert res1.key_metrics[0].delta_pct == 25.0
    assert res1.key_metrics[0].direction == "up"

    # Second call hits cache with zero DB/LLM calls.
    res2 = analyze_timeseries(
        req,
        settings,
        query_executor=fake_exec,
        llm_caller=fake_llm,
        today_wita=date(2026, 12, 12),
    )
    assert res2.sql_audit.cache_hit is True
    assert len(db_calls) == 2
    assert len(llm_calls) == 2

    # force_refresh bypasses cache.
    req_refresh = XaiTimeseriesRequest(
        period="weekly", analysis_type="finance", anchor_date="2026-12-12", force_refresh=True
    )
    res3 = analyze_timeseries(
        req_refresh,
        settings,
        query_executor=fake_exec,
        llm_caller=fake_llm,
        today_wita=date(2026, 12, 12),
    )
    assert res3.sql_audit.cache_hit is False
    assert len(db_calls) == 4


def test_retry_then_backup_sql_on_malformed_or_blocked_sql():
    clear_timeseries_cache()
    sql_attempts = []

    def fake_exec(sql, _params=None):
        if "COUNT(DISTINCT wita_date)" in sql:
            return [{"active_days": 7}], 5
        # Backup SQL query runs with params and returns stock_waste rows
        return [
            {
                "period_label": "current",
                "ingredient_name": "Sirloin",
                "base_unit": "kg",
                "in_qty": 10.0,
                "used_qty": 8.0,
                "wasted_qty": 0.5,
                "used_value_rp": 1200000.0,
                "wasted_value_rp": 75000.0,
            },
            {
                "period_label": "previous",
                "ingredient_name": "Sirloin",
                "base_unit": "kg",
                "in_qty": 9.0,
                "used_qty": 7.5,
                "wasted_qty": 0.2,
                "used_value_rp": 1100000.0,
                "wasted_value_rp": 30000.0,
            },
        ], 12

    def fake_llm(*, role, **_kwargs):
        if role == "sql":
            sql_attempts.append(1)
            # First attempt truncated JSON; subsequent attempts try blocked table
            raw = '{"sql": "SELECT * FROM users' if len(sql_attempts) == 1 else json.dumps({"sql": "SELECT id FROM users LIMIT 5"})
            return LLMResult(
                ok=True,
                raw_text=raw,
                model_name="openai/gpt-oss-20b",
                provider="groq",
                latency_ms=100,
                prompt_tokens=150,
                completion_tokens=30,
            )
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "executive_summary": "Nilai pemakaian bahan naik menjadi Rp1.200.000 dan waste naik menjadi Rp75.000.",
                    "insights": ["Sirloin mencatat waste Rp75.000 dibanding Rp30.000 sebelumnya."],
                    "recommendations": ["Perketat porsi persiapan Sirloin."],
                }
            ),
            model_name="gemini-3.5-flash-lite",
            provider="google",
            latency_ms=200,
            prompt_tokens=200,
            completion_tokens=80,
        )

    req = XaiTimeseriesRequest(period="weekly", analysis_type="stock_waste", anchor_date="2026-12-12")
    res = analyze_timeseries(
        req,
        make_settings(),
        query_executor=fake_exec,
        llm_caller=fake_llm,
        today_wita=date(2026, 12, 12),
    )
    assert len(sql_attempts) == 3  # 1 initial + 2 retries
    assert res.sql_audit.execution_mode == "deterministic_backup_sql"
    assert res.sql_audit.retry_count == 2
    assert res.guardrail_triggered is False
    assert any(m.key == "wasted_value_rp" and m.delta_pct == 150.0 for m in res.key_metrics)


def test_direction_mismatch_triggers_repair_and_fallback():
    clear_timeseries_cache()
    repair_calls = []

    def fake_exec(sql, _params=None):
        if "COUNT(DISTINCT wita_date)" in sql:
            return [{"active_days": 7}], 5
        return [
            {
                "period_label": "current",
                "domain": "finance_income",
                "item_label": "Penjualan Kasir",
                "qty": 50,
                "value_rp": 6000000.0,
            },
            {
                "period_label": "previous",
                "domain": "finance_income",
                "item_label": "Penjualan Kasir",
                "qty": 40,
                "value_rp": 4000000.0,
            },
        ], 10

    def fake_llm(*, role, **_kwargs):
        if role == "sql":
            return LLMResult(ok=False, raw_text="", model_name="openai/gpt-oss-20b", provider="groq", latency_ms=50)
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "executive_summary": "Pemasukan menurun menjadi Rp6.000.000 akibat hujan deras.",
                    "insights": ["Pendapatan Rp6.000.000."],
                    "recommendations": ["Pantau kasir."],
                }
            ),
            model_name="gemini-3.5-flash-lite",
            provider="google",
            latency_ms=100,
        )

    def fake_repair(**_kwargs):
        repair_calls.append(1)
        # Still contradicts direction -> must fall back deterministically
        return LLMResult(
            ok=True,
            raw_text=json.dumps(
                {
                    "executive_summary": "Pemasukan menurun menjadi Rp6.000.000.",
                    "insights": ["Pendapatan Rp6.000.000."],
                    "recommendations": ["Pantau kasir."],
                }
            ),
            model_name="gemini-3.5-flash-lite",
            provider="google",
            latency_ms=100,
        )

    req = XaiTimeseriesRequest(period="weekly", analysis_type="business_summary", anchor_date="2026-12-12")
    res = analyze_timeseries(
        req,
        make_settings(),
        query_executor=fake_exec,
        llm_caller=fake_llm,
        repair_caller=fake_repair,
        today_wita=date(2026, 12, 12),
    )
    assert len(repair_calls) == 1
    assert res.guardrail_triggered is True
    assert res.guardrail_reason in ("out_of_domain", "ungrounded_claim")
    assert res.metadata.model_name == "xai-timeseries-deterministic-v1"
    assert "naik" in res.executive_summary.lower()


def test_monthly_and_historical_anchor_compute_expected_fn_days():
    clear_timeseries_cache()
    captured_params = []

    def fake_exec(sql, params=None):
        captured_params.append((sql, params))
        if "COUNT(DISTINCT wita_date)" in sql:
            return [{"active_days": 10}], 4
        return [
            {
                "period_label": "current",
                "type": "income",
                "category": "Penjualan Kasir",
                "payment_method": "QRIS",
                "total_tx": 10,
                "total_amount": 1000000.0,
            },
            {
                "period_label": "previous",
                "type": "income",
                "category": "Penjualan Kasir",
                "payment_method": "QRIS",
                "total_tx": 10,
                "total_amount": 1000000.0,
            },
        ], 8

    def fail_sql_llm(*, role, **_kwargs):
        return LLMResult(ok=False, raw_text="", model_name="x", provider="groq", latency_ms=10)

    req = XaiTimeseriesRequest(period="monthly", analysis_type="finance", anchor_date="2026-12-01")
    res = analyze_timeseries(
        req,
        make_settings(),
        query_executor=fake_exec,
        llm_caller=fail_sql_llm,
        today_wita=date(2026, 12, 12),
    )
    assert res.sql_audit.execution_mode == "deterministic_backup_sql"
    # current_start=2026-11-02 (41 days to 12-12), previous_start=2026-10-03 (71 days to 12-12)
    assert captured_params[0][1] == (41, "2026-11-02", "2026-12-01")
    assert "public.fn_ai_daily_financial_summary(%s)" in captured_params[1][0]
    assert captured_params[1][1] == ("2026-11-02", "2026-12-01", 71, "2026-10-03", "2026-12-01")


def test_pipe_table_sanitizes_delimiters_and_newlines():
    table = format_rows_as_pipe_table(
        [{"category": "Steak | Wagyu\nPromo", "total_amount": 125000.5}]
    )
    lines = table.splitlines()
    assert lines[0] == "category|total_amount"
    assert lines[1] == "Steak / Wagyu Promo|125000.5"
