from datetime import date, datetime, timedelta
import json
import re
import threading
import time
from typing import Any, Callable
from zoneinfo import ZoneInfo

from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.db.readonly import execute_readonly_query
from app.guardrails.sql_ast import VIEW_SCOPE_BY_ANALYSIS, validate_and_prepare_sql
from app.guardrails.text_grounding import (
    contains_emoji,
    find_english_leaks,
    find_external_causes,
    find_ungrounded_numbers,
    format_id_date,
    format_pct,
    format_rp,
)
from app.llm.client import LLMResult, call_repair_once, call_split_llm
from app.prompts.xai_timeseries import (
    NARRATIVE_SYSTEM_PROMPT,
    PROMPT_VERSION,
    SQL_PLANNER_SYSTEM_PROMPT,
    build_narrative_user_prompt,
    build_sql_user_prompt,
)
from app.schemas.xai_timeseries import (
    STRICT_SQL_PLAN_SCHEMA,
    STRICT_TIMESERIES_NARRATIVE_SCHEMA,
    TimeseriesKeyMetric,
    TimeseriesLLMOutput,
    TimeseriesMetadata,
    TimeseriesSqlAudit,
    TimeseriesWindow,
    XaiTimeseriesRequest,
    XaiTimeseriesResponse,
)
from app.services.timeseries_backup_sql import build_backup_query, build_preflight_query


_CACHE_LOCK = threading.Lock()
_RESPONSE_CACHE: dict[tuple[str, str, str], tuple[float, XaiTimeseriesResponse]] = {}
_CACHE_MAX_SIZE = 64

_UP_WORDS = ("naik", "meningkat", "tumbuh", "bertambah", "lebih tinggi", "melonjak")
_DOWN_WORDS = ("turun", "menurun", "menyusut", "berkurang", "lebih rendah", "merosot")

_METRIC_TOPICS: dict[str, tuple[str, ...]] = {
    "total_income": ("pemasukan", "pendapatan"),
    "total_expense": ("pengeluaran", "biaya"),
    "net_cashflow": ("arus kas bersih", "surplus", "defisit"),
    "used_value_rp": ("pemakaian bahan", "nilai pemakaian"),
    "wasted_value_rp": ("waste", "terbuang", "kerugian bahan"),
    "total_revenue": ("penjualan menu", "omzet menu"),
}


def clear_timeseries_cache() -> None:
    with _CACHE_LOCK:
        _RESPONSE_CACHE.clear()


def _cache_get(key: tuple[str, str, str], ttl_s: int) -> XaiTimeseriesResponse | None:
    if ttl_s <= 0:
        return None
    now = time.monotonic()
    with _CACHE_LOCK:
        entry = _RESPONSE_CACHE.get(key)
        if not entry:
            return None
        expires_at, resp = entry
        if now >= expires_at:
            _RESPONSE_CACHE.pop(key, None)
            return None
        return resp


def _cache_set(key: tuple[str, str, str], resp: XaiTimeseriesResponse, ttl_s: int) -> None:
    if ttl_s <= 0:
        return
    now = time.monotonic()
    with _CACHE_LOCK:
        if len(_RESPONSE_CACHE) >= _CACHE_MAX_SIZE:
            expired = [k for k, (exp, _) in _RESPONSE_CACHE.items() if now >= exp]
            for k in expired:
                _RESPONSE_CACHE.pop(k, None)
            if len(_RESPONSE_CACHE) >= _CACHE_MAX_SIZE:
                oldest_key = next(iter(_RESPONSE_CACHE))
                _RESPONSE_CACHE.pop(oldest_key, None)
        _RESPONSE_CACHE[key] = (now + ttl_s, resp)


def _compute_window(period: str, anchor: date) -> TimeseriesWindow:
    span = 7 if period == "weekly" else 30
    cur_start = anchor - timedelta(days=span - 1)
    prev_end = anchor - timedelta(days=span)
    prev_start = prev_end - timedelta(days=span - 1)
    return TimeseriesWindow(
        current_start=cur_start,
        current_end=anchor,
        previous_start=prev_start,
        previous_end=prev_end,
    )


def _direction(delta_pct: float | None) -> str:
    if delta_pct is None or abs(delta_pct) < 0.01:
        return "flat"
    return "up" if delta_pct > 0 else "down"


def _make_metric(key: str, label: str, cur: float, prev: float, unit: str) -> TimeseriesKeyMetric:
    cur_r = round(cur, 2)
    prev_r = round(prev, 2)
    delta_pct = round(((cur_r - prev_r) / abs(prev_r)) * 100.0, 2) if abs(prev_r) > 1e-9 else None
    return TimeseriesKeyMetric(
        key=key,
        label=label,
        current_value=cur_r,
        previous_value=prev_r,
        delta_pct=delta_pct,
        direction=_direction(delta_pct),
        unit=unit,
    )


def _row_period(row: dict[str, Any], window: TimeseriesWindow) -> str | None:
    label = str(row.get("period_label") or "").strip().lower()
    if label in ("current", "previous"):
        return label
    raw_date = str(row.get("wita_date") or "")[:10]
    if raw_date:
        try:
            dt = date.fromisoformat(raw_date)
        except ValueError:
            return None
        if window.current_start <= dt <= window.current_end:
            return "current"
        if window.previous_start <= dt <= window.previous_end:
            return "previous"
    return None


def _first_float(row: dict[str, Any], keys: tuple[str, ...]) -> float:
    for k in keys:
        if k in row and row[k] is not None:
            try:
                return float(row[k])
            except (TypeError, ValueError):
                continue
    return 0.0


def _compute_key_metrics(
    analysis_type: str,
    rows: list[dict[str, Any]],
    window: TimeseriesWindow,
) -> list[TimeseriesKeyMetric]:
    if not rows:
        return []

    if analysis_type == "finance":
        cur_inc = prev_inc = cur_exp = prev_exp = 0.0
        saw_type = False
        for row in rows:
            p = _row_period(row, window)
            if p is None:
                continue
            amt = _first_float(row, ("total_amount", "total_rupiah", "amount", "sum_amount", "value_rp"))
            row_type = str(row.get("type") or "").strip().lower()
            if row_type == "income":
                saw_type = True
                if p == "current":
                    cur_inc += amt
                else:
                    prev_inc += amt
            elif row_type == "expense":
                saw_type = True
                if p == "current":
                    cur_exp += amt
                else:
                    prev_exp += amt
        if not saw_type:
            return []
        return [
            _make_metric("total_income", "Total Pemasukan", cur_inc, prev_inc, "IDR"),
            _make_metric("total_expense", "Total Pengeluaran", cur_exp, prev_exp, "IDR"),
            _make_metric("net_cashflow", "Arus Kas Bersih", cur_inc - cur_exp, prev_inc - prev_exp, "IDR"),
        ]

    if analysis_type == "stock_waste":
        cur_used = prev_used = cur_waste = prev_waste = 0.0
        for row in rows:
            p = _row_period(row, window)
            if p is None:
                continue
            used = _first_float(row, ("used_value_rp", "total_used_value_rp"))
            waste = _first_float(row, ("wasted_value_rp", "total_wasted_value_rp"))
            if p == "current":
                cur_used += used
                cur_waste += waste
            else:
                prev_used += used
                prev_waste += waste
        return [
            _make_metric("used_value_rp", "Nilai Pemakaian Bahan", cur_used, prev_used, "IDR"),
            _make_metric("wasted_value_rp", "Nilai Waste Bahan", cur_waste, prev_waste, "IDR"),
        ]

    cur_inc = prev_inc = cur_exp = prev_exp = cur_waste = prev_waste = cur_menu = prev_menu = 0.0
    for row in rows:
        p = _row_period(row, window)
        if p is None:
            continue
        domain = str(row.get("domain") or "").strip().lower()
        if domain == "finance_income":
            val = _first_float(row, ("value_rp", "total_amount"))
            if p == "current":
                cur_inc += val
            else:
                prev_inc += val
        elif domain == "finance_expense":
            val = _first_float(row, ("value_rp", "total_amount"))
            if p == "current":
                cur_exp += val
            else:
                prev_exp += val
        elif domain == "stock_waste":
            val = _first_float(row, ("value_rp", "wasted_value_rp"))
            if p == "current":
                cur_waste += val
            else:
                prev_waste += val
        elif domain == "menu_sales":
            val = _first_float(row, ("value_rp", "total_revenue"))
            if p == "current":
                cur_menu += val
            else:
                prev_menu += val
        else:
            row_type = str(row.get("type") or "").strip().lower()
            if row_type == "income":
                val = _first_float(row, ("total_amount", "total_rupiah", "amount"))
                cur_inc += val if p == "current" else 0.0
                prev_inc += val if p == "previous" else 0.0
            elif row_type == "expense":
                val = _first_float(row, ("total_amount", "total_rupiah", "amount"))
                cur_exp += val if p == "current" else 0.0
                prev_exp += val if p == "previous" else 0.0
            if "wasted_value_rp" in row:
                val = _first_float(row, ("wasted_value_rp",))
                cur_waste += val if p == "current" else 0.0
                prev_waste += val if p == "previous" else 0.0
            if "total_revenue" in row:
                val = _first_float(row, ("total_revenue",))
                cur_menu += val if p == "current" else 0.0
                prev_menu += val if p == "previous" else 0.0
    metrics: list[TimeseriesKeyMetric] = []
    if cur_inc or prev_inc or cur_exp or prev_exp:
        metrics.append(_make_metric("total_income", "Total Pemasukan", cur_inc, prev_inc, "IDR"))
        metrics.append(_make_metric("total_expense", "Total Pengeluaran", cur_exp, prev_exp, "IDR"))
    if cur_waste or prev_waste:
        metrics.append(_make_metric("wasted_value_rp", "Nilai Waste Bahan", cur_waste, prev_waste, "IDR"))
    if cur_menu or prev_menu:
        metrics.append(_make_metric("total_revenue", "Total Penjualan Menu", cur_menu, prev_menu, "IDR"))
    return metrics


def _collect_allowed_numbers(
    rows: list[dict[str, Any]],
    key_metrics: list[TimeseriesKeyMetric],
    period: str,
    active_days: int,
) -> set[float]:
    allowed: set[float] = {float(active_days), 7.0 if period == "weekly" else 30.0}
    for m in key_metrics:
        for val in (m.current_value, m.previous_value, m.delta_pct):
            if val is not None:
                allowed.add(float(val))
                allowed.add(abs(float(val)))
    for row in rows:
        for val in row.values():
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                allowed.add(float(val))
                allowed.add(abs(float(val)))
    return allowed


def _collect_allowed_entities(rows: list[dict[str, Any]]) -> str:
    tokens: list[str] = []
    for row in rows:
        for val in row.values():
            if isinstance(val, str) and val.strip():
                tokens.append(val.strip().lower())
    return " ".join(tokens)


def _check_direction_consistency(text: str, key_metrics: list[TimeseriesKeyMetric]) -> list[str]:
    clauses = re.split(
        r"[.;!?,\n]+|\b(?:sedangkan|sementara|meskipun|walaupun|namun|tetapi|serta|karena)\b",
        (text or "").lower(),
    )
    failures: list[str] = []
    for m in key_metrics:
        topics = _METRIC_TOPICS.get(m.key, ())
        if not topics:
            continue
        for clause in clauses:
            if not any(t in clause for t in topics):
                continue
            if m.delta_pct is not None:
                if m.delta_pct > 0.01 and any(w in clause for w in _DOWN_WORDS):
                    failures.append(f"direction_mismatch:{m.key}:down_vs_positive")
                elif m.delta_pct < -0.01 and any(w in clause for w in _UP_WORDS):
                    failures.append(f"direction_mismatch:{m.key}:up_vs_negative")
            if m.key == "net_cashflow":
                if m.current_value < 0 and "surplus" in clause:
                    failures.append("direction_mismatch:surplus_on_negative_net")
                elif m.current_value > 0 and "defisit" in clause:
                    failures.append("direction_mismatch:defisit_on_positive_net")
    return failures


def verify_timeseries_output(
    raw_text: str,
    *,
    rows: list[dict[str, Any]],
    key_metrics: list[TimeseriesKeyMetric],
    period: str,
    active_days: int,
) -> tuple[bool, TimeseriesLLMOutput | None, list[str], str | None]:
    if not raw_text or not raw_text.strip():
        return False, None, ["empty_response"], "schema_invalid"

    try:
        parsed = TimeseriesLLMOutput.model_validate_json(raw_text)
    except (ValidationError, json.JSONDecodeError) as exc:
        return False, None, [f"schema_error:{type(exc).__name__}"], "schema_invalid"

    full_text = " ".join([parsed.executive_summary, *parsed.insights, *parsed.recommendations])
    failures: list[str] = []
    out_of_domain = False

    if contains_emoji(full_text):
        failures.append("contains_emoji")

    ext_hits = find_external_causes(full_text, _collect_allowed_entities(rows))
    if ext_hits:
        failures.append(f"external_cause:{ext_hits}")
        out_of_domain = True

    eng_hits = find_english_leaks(full_text)
    if eng_hits:
        failures.append(f"english_leak:{eng_hits[:5]}")
        out_of_domain = True

    allowed_nums = _collect_allowed_numbers(rows, key_metrics, period, active_days)
    bad_nums = find_ungrounded_numbers(full_text, allowed_nums)
    if bad_nums:
        failures.append(f"ungrounded_numbers:{bad_nums[:5]}")

    failures.extend(_check_direction_consistency(full_text, key_metrics))

    if not failures:
        return True, parsed, [], None
    return False, parsed, failures, ("out_of_domain" if out_of_domain else "ungrounded_claim")


def _extract_sql_from_raw(raw_text: str) -> tuple[str | None, str | None]:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        data = json.loads(cleaned)
    except (json.JSONDecodeError, TypeError) as exc:
        return None, f"JSON parse error: {exc}"
    if not isinstance(data, dict) or not isinstance(data.get("sql"), str):
        return None, "Field 'sql' tidak valid atau kosong"
    sql = data["sql"].strip()
    if not sql:
        return None, "Field 'sql' kosong"
    return sql, None


def _build_deterministic_summary(
    req: XaiTimeseriesRequest,
    *,
    window: TimeseriesWindow,
    key_metrics: list[TimeseriesKeyMetric],
    data_status: str,
    active_days: int,
    guardrail_triggered: bool,
    guardrail_reason: str | None,
    sql_audit: TimeseriesSqlAudit,
    latency_ms: int,
    sql_model_name: str | None = None,
    sql_provider: str | None = None,
    model_name: str = "xai-timeseries-deterministic-v1",
    provider: str = "fastapi-local",
    prompt_tokens: int = 0,
    completion_tokens: int = 0,
) -> XaiTimeseriesResponse:
    range_txt = f"{format_id_date(window.current_start)} sampai {format_id_date(window.current_end)}"
    period_id = "mingguan" if req.period == "weekly" else "bulanan"
    domain_id = {
        "finance": "keuangan",
        "stock_waste": "stok dan waste",
        "business_summary": "kinerja bisnis",
    }.get(req.analysis_type, req.analysis_type)

    if data_status == "empty":
        return XaiTimeseriesResponse(
            period=req.period,
            analysis_type=req.analysis_type,
            window=window,
            executive_summary=f"Belum ada data {domain_id} yang tercatat pada periode {range_txt}.",
            key_metrics=[],
            insights=[],
            recommendations=[
                "Pastikan pencatatan transaksi kasir, keuangan, atau mutasi stok pada periode target sudah terisi sebelum menjalankan analisis."
            ],
            data_status="empty",
            guardrail_triggered=True,
            guardrail_reason="insufficient_context",
            sql_audit=sql_audit,
            metadata=TimeseriesMetadata(
                model_name=model_name,
                provider=provider,
                sql_model_name=sql_model_name,
                sql_provider=sql_provider,
                prompt_version=PROMPT_VERSION,
                latency_ms=latency_ms,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
            ),
        )

    insights: list[str] = []
    for m in key_metrics[:4]:
        cur_s = format_rp(m.current_value) if m.unit == "IDR" else str(m.current_value)
        prev_s = format_rp(m.previous_value) if m.unit == "IDR" else str(m.previous_value)
        if m.delta_pct is None:
            insights.append(f"{m.label} periode berjalan tercatat {cur_s} (periode sebelumnya {prev_s}).")
        else:
            trend = "naik" if m.delta_pct > 0 else ("turun" if m.delta_pct < 0 else "stabil")
            insights.append(
                f"{m.label} tercatat {cur_s}, {trend} {format_pct(abs(m.delta_pct))} dibanding periode sebelumnya ({prev_s})."
            )

    if data_status == "sparse":
        insights.append(
            f"Data periode berjalan baru mencakup {active_days} hari aktif sehingga pembacaan tren jangka menengah masih terbatas."
        )

    if not insights:
        insights.append(f"Ringkasan data periode {range_txt} telah dirangkum dari catatan yang tersedia.")

    exec_summary = (
        f"Ringkasan {period_id} {domain_id} ({range_txt}): " + " ".join(insights[:2])
        if key_metrics
        else f"Ringkasan {period_id} {domain_id} untuk {range_txt} berhasil disusun berdasarkan catatan yang tersedia."
    )

    recs = [
        "Pantau metrik dengan perubahan paling besar terhadap periode sebelumnya untuk penyesuaian stok dan biaya operasional."
    ]
    if data_status == "sparse":
        recs.append("Lengkapi pencatatan transaksi harian agar perbandingan tren mingguan dan bulanan lebih akurat.")

    return XaiTimeseriesResponse(
        period=req.period,
        analysis_type=req.analysis_type,
        window=window,
        executive_summary=exec_summary,
        key_metrics=key_metrics,
        insights=insights[:4],
        recommendations=recs[:3],
        data_status=data_status,
        guardrail_triggered=guardrail_triggered,
        guardrail_reason=guardrail_reason,
        sql_audit=sql_audit,
        metadata=TimeseriesMetadata(
            model_name=model_name,
            provider=provider,
            sql_model_name=sql_model_name,
            sql_provider=sql_provider,
            prompt_version=PROMPT_VERSION,
            latency_ms=latency_ms,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
        ),
    )


def analyze_timeseries(
    req: XaiTimeseriesRequest,
    settings: Settings,
    *,
    query_executor: Callable[[str, tuple[Any, ...] | list[Any] | None], tuple[list[dict[str, Any]], int]] | None = None,
    llm_caller: Callable[..., LLMResult] | None = None,
    repair_caller: Callable[..., LLMResult] | None = None,
    today_wita: date | None = None,
    max_sql_retries: int = 2,
) -> XaiTimeseriesResponse:
    started = time.perf_counter()
    current_wita = today_wita or datetime.now(ZoneInfo(settings.business_timezone)).date()
    anchor = req.anchor_date or current_wita
    if anchor > current_wita:
        raise AppError(
            status_code=400,
            code="INVALID_INPUT",
            message="Tanggal anchor tidak boleh melebihi tanggal hari ini (WITA).",
        )

    cache_key = (req.period, req.analysis_type, anchor.isoformat())
    if not req.force_refresh:
        cached = _cache_get(cache_key, settings.timeseries_cache_ttl_s)
        if cached is not None:
            elapsed_ms = max(0, round((time.perf_counter() - started) * 1000))
            return cached.model_copy(
                update={
                    "sql_audit": cached.sql_audit.model_copy(update={"cache_hit": True, "db_latency_ms": 0}),
                    "metadata": cached.metadata.model_copy(update={"latency_ms": elapsed_ms}),
                }
            )

    exec_fn = query_executor or (
        lambda sql, params=None: execute_readonly_query(
            settings.ai_readonly_database_url, sql, params, timeout_ms=3000
        )
    )
    caller = llm_caller or call_split_llm
    repair_fn = repair_caller or call_repair_once

    window = _compute_window(req.period, anchor)
    preflight_days = (current_wita - window.current_start).days + 1
    lookback_days = (current_wita - window.previous_start).days + 1
    if lookback_days > 365:
        raise AppError(
            status_code=400,
            code="INVALID_INPUT",
            message="Rentang analisis melewati batas historis 365 hari dari tanggal hari ini (WITA).",
        )

    window_dict = {
        "current_start": window.current_start.isoformat(),
        "current_end": window.current_end.isoformat(),
        "previous_start": window.previous_start.isoformat(),
        "previous_end": window.previous_end.isoformat(),
    }

    # Layer 1: pre-flight cold-start / sparse check before invoking any LLM.
    pre_sql, pre_params = build_preflight_query(
        req.analysis_type,
        window.current_start,
        window.current_end,
        preflight_days=preflight_days,
    )
    try:
        pre_rows, pre_ms = exec_fn(pre_sql, pre_params)
    except AppError:
        raise
    except Exception as exc:
        raise AppError(
            status_code=503,
            code="MODEL_UNAVAILABLE",
            message=f"Gagal membaca database read-only: {exc}",
        ) from exc

    active_days = int((pre_rows[0].get("active_days") or 0)) if pre_rows else 0
    if active_days == 0:
        total_ms = max(0, round((time.perf_counter() - started) * 1000))
        return _build_deterministic_summary(
            req,
            window=window,
            key_metrics=[],
            data_status="empty",
            active_days=0,
            guardrail_triggered=True,
            guardrail_reason="insufficient_context",
            sql_audit=TimeseriesSqlAudit(
                execution_mode="short_circuit",
                queries_executed=1,
                retry_count=0,
                total_rows_fetched=0,
                db_latency_ms=pre_ms,
                cache_hit=False,
            ),
            latency_ms=total_ms,
        )

    data_status = "sparse" if active_days < 3 else "sufficient"
    allowed_views = VIEW_SCOPE_BY_ANALYSIS[req.analysis_type]

    # Model 1: SQL Planner -> AST Guardrail -> Read-Only DB -> bounded self-correction.
    execution_mode = "agentic_sql"
    queries_executed = 1  # includes pre-flight
    db_latency_ms = pre_ms
    retries = 0
    rows: list[dict[str, Any]] = []
    safe_sql = ""
    repair_error: str | None = None
    sql_model_name: str | None = None
    sql_provider: str | None = None
    total_prompt_tokens = 0
    total_completion_tokens = 0

    for attempt in range(max_sql_retries + 1):
        elapsed_s = time.perf_counter() - started
        if attempt > 0 and (settings.llm_total_budget_s - elapsed_s) < 6.0:
            break

        sql_user_prompt = build_sql_user_prompt(
            analysis_type=req.analysis_type,
            window=window_dict,
            allowed_views=allowed_views,
            lookback_days=lookback_days,
            repair_error=repair_error,
        )
        sql_res = caller(
            role="sql",
            system_prompt=SQL_PLANNER_SYSTEM_PROMPT,
            user_prompt=sql_user_prompt,
            json_schema=STRICT_SQL_PLAN_SCHEMA,
            settings=settings,
            max_tokens=360,
        )
        total_prompt_tokens += sql_res.prompt_tokens
        total_completion_tokens += sql_res.completion_tokens
        sql_model_name = sql_res.model_name
        sql_provider = sql_res.provider

        if not sql_res.ok:
            repair_error = sql_res.error_message or "SQL model gagal merespons"
            retries += 1
            continue

        raw_sql, parse_err = _extract_sql_from_raw(sql_res.raw_text)
        if parse_err or not raw_sql:
            repair_error = parse_err
            retries += 1
            continue

        ast_ok, candidate_sql, ast_reason = validate_and_prepare_sql(
            raw_sql,
            allowed_views=allowed_views,
            max_limit=200,
            min_days=lookback_days,
        )
        if not ast_ok:
            repair_error = ast_reason
            retries += 1
            continue

        if "period_label" not in candidate_sql.lower():
            repair_error = "Query wajib menyertakan kolom alias `period_label` ('current'/'previous')"
            retries += 1
            continue

        try:
            cand_rows, cand_ms = exec_fn(candidate_sql, None)
            queries_executed += 1
            db_latency_ms += cand_ms
        except Exception as exc:
            queries_executed += 1
            repair_error = f"DB error: {exc}"
            retries += 1
            continue

        if not cand_rows:
            repair_error = "Query mengembalikan 0 baris padahal periode aktif memiliki data"
            retries += 1
            continue

        candidate_metrics = _compute_key_metrics(req.analysis_type, cand_rows, window)
        if not candidate_metrics:
            repair_error = "Hasil query kurang kolom metrik/domain/type untuk perbandingan periode"
            retries += 1
            continue

        safe_sql = candidate_sql
        rows = cand_rows
        break

    if not safe_sql:
        execution_mode = "deterministic_backup_sql"
        backup_sql, backup_params = build_backup_query(
            req.analysis_type,
            current_start=window.current_start,
            current_end=window.current_end,
            previous_start=window.previous_start,
            lookback_days=lookback_days,
        )
        try:
            rows, backup_ms = exec_fn(backup_sql, backup_params)
            queries_executed += 1
            db_latency_ms += backup_ms
        except AppError:
            raise
        except Exception as exc:
            raise AppError(
                status_code=503,
                code="MODEL_UNAVAILABLE",
                message=f"Gagal mengeksekusi backup SQL read-only: {exc}",
            ) from exc

    key_metrics = _compute_key_metrics(req.analysis_type, rows, window)
    sql_audit = TimeseriesSqlAudit(
        execution_mode=execution_mode,
        queries_executed=queries_executed,
        retry_count=min(retries, max_sql_retries),
        total_rows_fetched=len(rows),
        db_latency_ms=db_latency_ms,
        cache_hit=False,
    )

    # Model 2: Narrative Synthesizer with Pipe Table & Python KPI Summary.
    nar_user_prompt = build_narrative_user_prompt(
        period=req.period,
        analysis_type=req.analysis_type,
        data_status=data_status,
        window=window_dict,
        key_metrics=[m.model_dump() for m in key_metrics],
        rows=rows,
    )
    nar_res = caller(
        role="narrative",
        system_prompt=NARRATIVE_SYSTEM_PROMPT,
        user_prompt=nar_user_prompt,
        json_schema=STRICT_TIMESERIES_NARRATIVE_SCHEMA,
        settings=settings,
        max_tokens=700,
    )
    total_prompt_tokens += nar_res.prompt_tokens
    total_completion_tokens += nar_res.completion_tokens

    if not nar_res.ok:
        total_ms = max(0, round((time.perf_counter() - started) * 1000))
        resp = _build_deterministic_summary(
            req,
            window=window,
            key_metrics=key_metrics,
            data_status=data_status,
            active_days=active_days,
            guardrail_triggered=False,
            guardrail_reason=None,
            sql_audit=sql_audit,
            latency_ms=total_ms,
            sql_model_name=sql_model_name,
            sql_provider=sql_provider,
            prompt_tokens=total_prompt_tokens,
            completion_tokens=total_completion_tokens,
        )
        _cache_set(cache_key, resp, settings.timeseries_cache_ttl_s)
        return resp

    ok, parsed, failures, reason = verify_timeseries_output(
        nar_res.raw_text,
        rows=rows,
        key_metrics=key_metrics,
        period=req.period,
        active_days=active_days,
    )
    nar_model_name = nar_res.model_name
    nar_provider = nar_res.provider

    # Layer 4: single bounded auto-repair if sufficient budget remains.
    elapsed_s = time.perf_counter() - started
    remaining_s = settings.llm_total_budget_s - elapsed_s
    should_repair = llm_caller is None or repair_caller is not None
    if not ok and remaining_s >= 4.0 and should_repair:
        repaired = repair_fn(
            model_name=nar_res.model_name,
            system_prompt=NARRATIVE_SYSTEM_PROMPT,
            user_prompt=nar_user_prompt,
            bad_output=nar_res.raw_text,
            violations=failures,
            json_schema=STRICT_TIMESERIES_NARRATIVE_SCHEMA,
            settings=settings,
            timeout_s=min(6.0, remaining_s - 0.5),
            max_tokens=700,
        )
        total_prompt_tokens += repaired.prompt_tokens
        total_completion_tokens += repaired.completion_tokens
        if repaired.ok:
            ok, parsed, failures, reason = verify_timeseries_output(
                repaired.raw_text,
                rows=rows,
                key_metrics=key_metrics,
                period=req.period,
                active_days=active_days,
            )
            nar_model_name = repaired.model_name
            nar_provider = repaired.provider

    total_ms = max(0, round((time.perf_counter() - started) * 1000))
    if not ok or parsed is None:
        return _build_deterministic_summary(
            req,
            window=window,
            key_metrics=key_metrics,
            data_status=data_status,
            active_days=active_days,
            guardrail_triggered=True,
            guardrail_reason=reason or "ungrounded_claim",
            sql_audit=sql_audit,
            latency_ms=total_ms,
            sql_model_name=sql_model_name,
            sql_provider=sql_provider,
            prompt_tokens=total_prompt_tokens,
            completion_tokens=total_completion_tokens,
        )

    resp = XaiTimeseriesResponse(
        period=req.period,
        analysis_type=req.analysis_type,
        window=window,
        executive_summary=parsed.executive_summary,
        key_metrics=key_metrics,
        insights=parsed.insights[:4],
        recommendations=parsed.recommendations[:3],
        data_status=data_status,
        guardrail_triggered=False,
        guardrail_reason=None,
        sql_audit=sql_audit,
        metadata=TimeseriesMetadata(
            model_name=nar_model_name,
            provider=nar_provider,
            sql_model_name=sql_model_name,
            sql_provider=sql_provider,
            prompt_version=PROMPT_VERSION,
            latency_ms=total_ms,
            prompt_tokens=total_prompt_tokens,
            completion_tokens=total_completion_tokens,
        ),
    )
    _cache_set(cache_key, resp, settings.timeseries_cache_ttl_s)
    return resp
