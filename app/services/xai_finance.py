from datetime import date, datetime
import json
import re
import time
from typing import Any, Callable
from zoneinfo import ZoneInfo

from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.guardrails.text_grounding import (
    contains_emoji,
    find_english_leaks,
    find_external_causes,
    find_prompt_injection,
    find_ungrounded_numbers,
)
from app.llm.client import LLMResult, call_repair_once, call_split_llm
from app.prompts.xai_finance import PROMPT_VERSION, SYSTEM_PROMPT, build_user_prompt
from app.schemas.xai_finance import (
    STRICT_FINANCE_JSON_SCHEMA,
    FinanceHighlight,
    FinanceLLMOutput,
    FinanceMetadata,
    XaiFinanceRequest,
    XaiFinanceResponse,
)


ID_MONTHS = (
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
)

KNOWN_FINANCE_TERMS = (
    "penjualan",
    "setoran modal",
    "pendapatan lain",
    "bahan baku",
    "operasional",
    "utilitas",
    "tunai",
    "transfer bank",
    "qris",
    "pembelian bahan baku",
    "gaji",
    "sewa",
    "listrik",
    "air",
    "pajak",
    "gopay",
    "ovo",
    "dana",
    "shopeepay",
    "kartu kredit",
    "debit",
)


def _format_id_date(d: date) -> str:
    return f"{d.day} {ID_MONTHS[d.month - 1]} {d.year}"


def _format_rp(amount: float) -> str:
    neg = amount < 0
    abs_val = abs(amount)
    rounded = round(abs_val, 2)
    whole = int(rounded)
    cents = round((rounded - whole) * 100)
    if cents == 100:
        whole += 1
        cents = 0
    whole_str = f"{whole:,}".replace(",", ".")
    body = f"Rp{whole_str},{cents:02d}" if cents else f"Rp{whole_str}"
    return f"-{body}" if neg else body


def _format_pct(value: float, signed: bool = False) -> str:
    sign = "+" if signed and value > 0 else ("-" if value < 0 else "")
    formatted = f"{abs(value):.2f}".rstrip("0").rstrip(".").replace(".", ",")
    return f"{sign}{formatted}%"


def _direction_from_delta(delta_pct: float | None) -> str:
    if delta_pct is None or abs(delta_pct) < 0.01:
        return "flat"
    return "up" if delta_pct > 0 else "down"


def _allowed_numbers(req: XaiFinanceRequest) -> set[float]:
    ds = req.daily_summary
    b7 = req.baseline_7d
    raw_vals: list[float] = [
        7.0,
        ds.total_income,
        ds.total_expense,
        ds.net_cashflow,
        float(ds.income_tx_count),
        float(ds.expense_tx_count),
        ds.avg_income_per_tx,
        ds.avg_expense_per_tx,
        float(b7.active_days_count),
        b7.avg_daily_income,
        b7.avg_daily_expense,
        b7.avg_daily_net_cashflow,
    ]
    for opt in (b7.income_delta_pct, b7.expense_delta_pct, b7.net_delta_pct):
        if opt is not None:
            raw_vals.append(opt)
    for item in (*ds.income_by_category, *ds.expense_by_category):
        raw_vals.extend([item.amount, float(item.tx_count), item.share_pct])
    for item in ds.by_payment_method:
        raw_vals.extend([item.amount, float(item.tx_count), item.share_pct])

    allowed: set[float] = set()
    for val in raw_vals:
        allowed.add(float(val))
        allowed.add(abs(float(val)))
    return allowed


def _allowed_entities(req: XaiFinanceRequest) -> set[str]:
    ds = req.daily_summary
    entities = {item.category.strip().lower() for item in ds.income_by_category}
    entities.update(item.category.strip().lower() for item in ds.expense_by_category)
    entities.update(item.payment_method.strip().lower() for item in ds.by_payment_method)
    return {ent for ent in entities if ent}


def _find_ungrounded_finance_terms(text: str, allowed_entities: set[str]) -> list[str]:
    lowered = (text or "").lower()
    bad: list[str] = []
    for term in KNOWN_FINANCE_TERMS:
        if term in allowed_entities or any(term in ent for ent in allowed_entities):
            continue
        if re.search(rf"\b{re.escape(term)}\b", lowered):
            bad.append(term)
    return bad


def verify_finance_output(raw_text: str, req: XaiFinanceRequest) -> tuple[bool, FinanceLLMOutput | None, list[str], str | None]:
    if not raw_text or not raw_text.strip():
        return False, None, ["empty_response"], "schema_invalid"

    try:
        parsed = FinanceLLMOutput.model_validate_json(raw_text)
    except (ValidationError, json.JSONDecodeError) as exc:
        return False, None, [f"schema_error:{type(exc).__name__}"], "schema_invalid"

    texts = [
        parsed.headline,
        parsed.staff_report_summary,
        *(f"{h.label} {h.value_formatted} {h.comparison_to_7d} {h.detail}" for h in parsed.highlights),
        *parsed.notes_for_owner,
    ]
    full_text = " ".join(texts)

    failures: list[str] = []
    out_of_domain = False

    if contains_emoji(full_text):
        failures.append("contains_emoji")

    source_entities = " ".join(sorted(_allowed_entities(req)))
    ext_hits = find_external_causes(full_text, source_entities)
    if ext_hits:
        failures.append(f"external_cause:{ext_hits}")
        out_of_domain = True

    eng_hits = find_english_leaks(full_text)
    if eng_hits:
        failures.append(f"english_leak:{eng_hits[:5]}")
        out_of_domain = True

    bad_nums = find_ungrounded_numbers(full_text, _allowed_numbers(req))
    if bad_nums:
        failures.append(f"ungrounded_numbers:{bad_nums[:5]}")

    bad_terms = _find_ungrounded_finance_terms(full_text, _allowed_entities(req))
    if bad_terms:
        failures.append(f"ungrounded_entities:{bad_terms[:5]}")

    b7 = req.baseline_7d
    delta_by_topic = {
        "income": b7.income_delta_pct,
        "expense": b7.expense_delta_pct,
        "net_cashflow": b7.net_delta_pct,
    }
    for h in parsed.highlights:
        delta = delta_by_topic.get(h.topic)
        if delta is not None:
            if delta > 0.01 and h.direction == "down":
                failures.append(f"direction_mismatch:{h.topic}:down_vs_positive")
            elif delta < -0.01 and h.direction == "up":
                failures.append(f"direction_mismatch:{h.topic}:up_vs_negative")

    lowered = full_text.lower()
    net = req.daily_summary.net_cashflow
    if net < 0 and re.search(r"\bsurplus\b", lowered):
        failures.append("direction_mismatch:surplus_on_negative_net")
    if net > 0 and re.search(r"\bdefisit\b", lowered):
        failures.append("direction_mismatch:defisit_on_positive_net")

    if not failures:
        return True, parsed, [], None
    return False, parsed, failures, ("out_of_domain" if out_of_domain else "ungrounded_claim")


def build_deterministic_finance_response(
    req: XaiFinanceRequest,
    *,
    data_status: str,
    guardrail_triggered: bool,
    guardrail_reason: str | None,
    latency_ms: int = 0,
    model_name: str = "xai-finance-deterministic-v1",
    provider: str = "fastapi-local",
) -> XaiFinanceResponse:
    ds = req.daily_summary
    b7 = req.baseline_7d
    date_label = _format_id_date(req.target_date)

    if data_status == "empty":
        return XaiFinanceResponse(
            target_date=req.target_date,
            headline=f"Belum ada transaksi keuangan yang tercatat pada {date_label}.",
            staff_report_summary=(
                f"Pada {date_label} belum terdapat pemasukan maupun pengeluaran di catatan keuangan, "
                "sehingga ringkasan tren harian belum dapat disusun."
            ),
            highlights=[],
            notes_for_owner=[
                "Catat transaksi kasir, pemasukan manual, atau pengeluaran pada tanggal target agar laporan harian dapat dianalisis."
            ],
            data_status="empty",
            guardrail_triggered=True,
            guardrail_reason="insufficient_context",
            metadata=FinanceMetadata(
                model_name=model_name,
                provider=provider,
                prompt_version=PROMPT_VERSION,
                latency_ms=latency_ms,
            ),
        )

    net_status = "surplus" if ds.net_cashflow > 0 else ("defisit" if ds.net_cashflow < 0 else "impas")
    income_cmp = (
        "Histori pembanding 7 hari belum memadai"
        if data_status == "sparse" or b7.income_delta_pct is None
        else f"{_format_pct(b7.income_delta_pct, signed=True)} vs rata-rata 7 hari ({_format_rp(b7.avg_daily_income)}/hari)"
    )
    expense_cmp = (
        "Histori pembanding 7 hari belum memadai"
        if data_status == "sparse" or b7.expense_delta_pct is None
        else f"{_format_pct(b7.expense_delta_pct, signed=True)} vs rata-rata 7 hari ({_format_rp(b7.avg_daily_expense)}/hari)"
    )

    top_income_cat = ds.income_by_category[0] if ds.income_by_category else None
    top_expense_cat = ds.expense_by_category[0] if ds.expense_by_category else None
    top_income_pm = next((pm for pm in ds.by_payment_method if pm.type == "income"), None)
    top_expense_pm = next((pm for pm in ds.by_payment_method if pm.type == "expense"), None)

    income_detail = f"Tercatat {ds.income_tx_count} transaksi pemasukan"
    if top_income_cat:
        income_detail += f", didominasi kategori {top_income_cat.category} ({_format_rp(top_income_cat.amount)}, {_format_pct(top_income_cat.share_pct)})"
    if top_income_pm:
        income_detail += f" dengan metode utama {top_income_pm.payment_method} ({_format_pct(top_income_pm.share_pct)})"
    income_detail += "."

    expense_detail = f"Tercatat {ds.expense_tx_count} transaksi pengeluaran"
    if top_expense_cat:
        expense_detail += f", terbesar pada kategori {top_expense_cat.category} ({_format_rp(top_expense_cat.amount)}, {_format_pct(top_expense_cat.share_pct)})"
    if top_expense_pm:
        expense_detail += f" melalui {top_expense_pm.payment_method}"
    expense_detail += "."

    highlights = [
        FinanceHighlight(
            topic="income",
            label="Pemasukan Harian",
            value_formatted=_format_rp(ds.total_income),
            comparison_to_7d=income_cmp,
            direction="flat" if data_status == "sparse" else _direction_from_delta(b7.income_delta_pct),
            detail=income_detail,
        ),
        FinanceHighlight(
            topic="expense",
            label="Pengeluaran Harian",
            value_formatted=_format_rp(ds.total_expense),
            comparison_to_7d=expense_cmp,
            direction="flat" if data_status == "sparse" else _direction_from_delta(b7.expense_delta_pct),
            detail=expense_detail,
        ),
    ]

    if data_status == "sparse":
        headline = f"Arus kas {date_label} tercatat {net_status} {_format_rp(ds.net_cashflow)} (pembanding 7 hari belum memadai)."
        notes = [
            f"Data pembanding 7 hari baru tersedia {b7.active_days_count} hari aktif, sehingga perbandingan tren mingguan belum ditampilkan.",
        ]
    else:
        net_cmp = (
            f"{_format_pct(abs(b7.net_delta_pct))} {'lebih tinggi' if b7.net_delta_pct >= 0 else 'lebih rendah'} dibanding rata-rata 7 hari terakhir"
            if b7.net_delta_pct is not None
            else "belum memiliki pembanding arus kas 7 hari"
        )
        headline = f"Arus kas harian {net_status} {_format_rp(ds.net_cashflow)}, {net_cmp}."
        notes = []
        if top_income_pm:
            notes.append(
                f"Metode penerimaan terbesar hari ini adalah {top_income_pm.payment_method} sebesar {_format_rp(top_income_pm.amount)} ({_format_pct(top_income_pm.share_pct)})."
            )
        if top_expense_cat:
            notes.append(
                f"Pos pengeluaran terbesar berasal dari {top_expense_cat.category} sebesar {_format_rp(top_expense_cat.amount)} ({_format_pct(top_expense_cat.share_pct)})."
            )
        if not notes:
            notes.append("Seluruh transaksi harian sudah dirangkum sesuai catatan keuangan.")

    staff_summary = (
        f"Laporan keuangan {date_label} mencatat total pemasukan {_format_rp(ds.total_income)} "
        f"dari {ds.income_tx_count} transaksi dan pengeluaran {_format_rp(ds.total_expense)} "
        f"dari {ds.expense_tx_count} transaksi, dengan arus kas bersih {_format_rp(ds.net_cashflow)}."
    )

    return XaiFinanceResponse(
        target_date=req.target_date,
        headline=headline,
        staff_report_summary=staff_summary,
        highlights=highlights,
        notes_for_owner=notes,
        data_status=data_status,
        guardrail_triggered=guardrail_triggered,
        guardrail_reason=guardrail_reason,
        metadata=FinanceMetadata(
            model_name=model_name,
            provider=provider,
            prompt_version=PROMPT_VERSION,
            latency_ms=latency_ms,
        ),
    )


def analyze_finance(
    req: XaiFinanceRequest,
    settings: Settings,
    *,
    llm_caller: Callable[..., LLMResult] | None = None,
    repair_caller: Callable[..., LLMResult] | None = None,
    today_wita: date | None = None,
) -> XaiFinanceResponse:
    started = time.perf_counter()
    current_wita = today_wita or datetime.now(ZoneInfo(settings.business_timezone)).date()
    if req.target_date > current_wita:
        raise AppError(
            status_code=400,
            code="INVALID_INPUT",
            message="Tanggal target tidak boleh melebihi tanggal hari ini (WITA).",
        )

    entity_text = " ".join(sorted(_allowed_entities(req)))
    if find_prompt_injection(entity_text):
        return build_deterministic_finance_response(
            req,
            data_status="sparse" if req.baseline_7d.active_days_count < 2 else "sufficient",
            guardrail_triggered=True,
            guardrail_reason="out_of_domain",
            latency_ms=max(0, round((time.perf_counter() - started) * 1000)),
        )

    ds = req.daily_summary
    if ds.income_tx_count == 0 and ds.expense_tx_count == 0:
        return build_deterministic_finance_response(
            req,
            data_status="empty",
            guardrail_triggered=True,
            guardrail_reason="insufficient_context",
            latency_ms=max(0, round((time.perf_counter() - started) * 1000)),
        )

    # Layer 1 short-circuit: avoid LLM trend hallucination when 7d baseline < 2 active days.
    if req.baseline_7d.active_days_count < 2:
        return build_deterministic_finance_response(
            req,
            data_status="sparse",
            guardrail_triggered=True,
            guardrail_reason="insufficient_context",
            latency_ms=max(0, round((time.perf_counter() - started) * 1000)),
        )

    caller = llm_caller or call_split_llm
    repair_fn = repair_caller or call_repair_once
    user_prompt = build_user_prompt(req)

    llm_res = caller(
        role="narrative",
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        json_schema=STRICT_FINANCE_JSON_SCHEMA,
        settings=settings,
    )

    if not llm_res.ok:
        total_ms = max(0, round((time.perf_counter() - started) * 1000))
        return build_deterministic_finance_response(
            req,
            data_status="sufficient",
            guardrail_triggered=False,
            guardrail_reason=None,
            latency_ms=total_ms,
        )

    ok, parsed, failures, reason = verify_finance_output(llm_res.raw_text, req)
    model_name = llm_res.model_name
    provider = llm_res.provider

    # Layer 4: single bounded auto-repair only if >= 5s budget remains.
    elapsed_s = time.perf_counter() - started
    remaining_s = settings.llm_total_budget_s - elapsed_s
    should_repair = llm_caller is None or repair_caller is not None
    if not ok and remaining_s >= 5.0 and should_repair:
        repaired = repair_fn(
            model_name=llm_res.model_name,
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt,
            bad_output=llm_res.raw_text,
            violations=failures,
            json_schema=STRICT_FINANCE_JSON_SCHEMA,
            settings=settings,
            timeout_s=min(6.0, remaining_s - 0.5),
        )
        if repaired.ok:
            ok, parsed, failures, reason = verify_finance_output(repaired.raw_text, req)
            model_name = repaired.model_name
            provider = repaired.provider

    total_ms = max(0, round((time.perf_counter() - started) * 1000))
    if not ok or parsed is None:
        return build_deterministic_finance_response(
            req,
            data_status="sufficient",
            guardrail_triggered=True,
            guardrail_reason=reason or "ungrounded_claim",
            latency_ms=total_ms,
        )

    return XaiFinanceResponse(
        target_date=req.target_date,
        headline=parsed.headline,
        staff_report_summary=parsed.staff_report_summary,
        highlights=parsed.highlights[:4],
        notes_for_owner=parsed.notes_for_owner[:3],
        data_status="sufficient",
        guardrail_triggered=False,
        guardrail_reason=None,
        metadata=FinanceMetadata(
            model_name=model_name,
            provider=provider,
            prompt_version=PROMPT_VERSION,
            latency_ms=total_ms,
        ),
    )
