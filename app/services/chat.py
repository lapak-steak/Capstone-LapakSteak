from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
import json
import re
import time
from typing import Any, Callable, Iterator
from zoneinfo import ZoneInfo

from app.core.config import Settings
from app.db.readonly import execute_readonly_query
from app.guardrails.sql_ast import ALLOWED_VIEW_COLUMNS, validate_and_prepare_sql
from app.guardrails.text_grounding import (
    contains_emoji,
    extract_dates_from_text,
    extract_numbers_from_text,
    find_english_leaks,
    find_external_causes,
    find_ungrounded_culinary_nouns,
    find_ungrounded_dates,
    find_ungrounded_numbers,
    format_id_date,
    format_qty,
    format_rp,
    parse_number_token,
)
from app.llm.client import LLMResult, call_split_llm, stream_narrative_llm
from app.prompts.chat import (
    PROMPT_VERSION,
    SQL_GENERATOR_SYSTEM_PROMPT,
    build_sql_generator_prompt,
    build_synthesizer_messages,
)
from app.schemas.chat import ChatRequest, IntentPlan, STRICT_CHAT_SQL_SCHEMA
from app.services.chat_backup_sql import build_chat_backup_queries
from app.services.chat_rag import retrieve_guidebook_chunks
from app.services.chat_router import check_layer1_input_gate, route_user_intent


DOMAIN_TO_VIEW: dict[str, str] = {
    "sql_finance": "fn_ai_daily_financial_summary",
    "sql_menu_sales": "fn_ai_daily_menu_sales",
    "sql_stock_status": "fn_ai_stock_status",
    "sql_stock_flow": "fn_ai_daily_stock_flow",
}

DOMAIN_SOURCE_LABELS: dict[str, str] = {
    "sql_finance": "Data Keuangan",
    "sql_menu_sales": "Penjualan Menu",
    "sql_stock_status": "Stok & FIFO",
    "sql_stock_flow": "Aliran Stok & Waste",
}

LIST_PREFIX_RE = re.compile(r"(?m)^\s*\d+[.)]\s+")
RP_TOKEN_RE = re.compile(r"\bRp\s*-?\d", flags=re.IGNORECASE)
RP_ZERO_RE = re.compile(r"\bRp\s*0(?:[,.]0+)?\b", flags=re.IGNORECASE)
BUDGET_CAP_RE = re.compile(
    r"\b(?:anggaran|budget|dana|batas\s+belanja)\b[^.!?\n]{0,45}?\b(?:rp\s*)?(\d+(?:\.\d{3})*(?:,\d+)?|\d+)\b",
    flags=re.IGNORECASE,
)


def _extract_sql_from_raw(raw_text: str) -> tuple[str | None, str | None]:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        data = json.loads(cleaned)
    except (json.JSONDecodeError, TypeError) as exc:
        return None, f"JSON parse error: {exc}"
    if not isinstance(data, dict) or not isinstance(data.get("sql"), str) or not data["sql"].strip():
        return None, "Field 'sql' tidak valid atau kosong"
    return data["sql"].strip(), None


def _compute_sql_data_status(domains: list[str], rows: list[dict[str, Any]]) -> str:
    if not rows:
        return "empty"
    if domains == ["sql_stock_status"] and "wita_date" not in rows[0]:
        return "sufficient"
    dates = {str(r.get("wita_date"))[:10] for r in rows if r.get("wita_date")}
    if dates and len(dates) < 3:
        return "sparse"
    return "sufficient"


def _run_sql_domains(
    plan: IntentPlan,
    *,
    anchor_date: date,
    settings: Settings,
    exec_fn: Callable[[str, tuple[Any, ...] | list[Any] | None], tuple[list[dict[str, Any]], int]],
    llm_caller: Callable[..., LLMResult],
    max_sql_retries: int = 2,
) -> dict[str, Any]:
    sql_domains = [d for d in plan.domains if d in DOMAIN_TO_VIEW]
    if not sql_domains:
        return {
            "sections": [],
            "execution_mode": "none",
            "retry_count": 0,
            "db_latency_ms": 0,
            "citations": [],
            "data_status": "sufficient",
        }

    allowed_views = {DOMAIN_TO_VIEW[d] for d in sql_domains}
    repair_error: str | None = None
    retries = 0
    db_latency_ms = 0
    safe_sql = ""
    rows: list[dict[str, Any]] = []

    for _attempt in range(max_sql_retries + 1):
        sql_prompt = build_sql_generator_prompt(
            sub_question=plan.sub_question or "Ringkas data sesuai pertanyaan",
            domains=sql_domains,
            lookback_days=plan.time_window_days,
            today_wita=anchor_date.isoformat(),
            allowed_views=allowed_views,
            repair_error=repair_error,
        )
        res = llm_caller(
            role="sql",
            system_prompt=SQL_GENERATOR_SYSTEM_PROMPT,
            user_prompt=sql_prompt,
            json_schema=STRICT_CHAT_SQL_SCHEMA,
            settings=settings,
            max_tokens=360,
        )
        if not res.ok:
            repair_error = res.error_message or "SQL model gagal merespons"
            retries += 1
            continue

        raw_sql, parse_err = _extract_sql_from_raw(res.raw_text)
        if parse_err or not raw_sql:
            repair_error = parse_err
            retries += 1
            continue

        ast_ok, candidate_sql, ast_reason = validate_and_prepare_sql(
            raw_sql,
            allowed_views=allowed_views,
            max_limit=100,
            min_days=1,
            max_days=365,
        )
        if not ast_ok:
            repair_error = ast_reason
            retries += 1
            continue

        try:
            cand_rows, cand_ms = exec_fn(candidate_sql, None)
            db_latency_ms += cand_ms
            safe_sql = candidate_sql
            rows = cand_rows
            break
        except Exception as exc:
            repair_error = f"DB error: {exc}"
            retries += 1

    sections: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    execution_mode = "agentic_sql"

    if safe_sql:
        safe_sql_lower = safe_sql.lower()
        matched_domains = [d for d in sql_domains if DOMAIN_TO_VIEW[d] in safe_sql_lower]
        if not matched_domains:
            matched_domains = list(sql_domains)
        data_status = _compute_sql_data_status(matched_domains, rows)
        sections.append(
            {
                "domain": ",".join(matched_domains),
                "rows": rows,
                "data_status": data_status,
            }
        )
        for d in matched_domains:
            cit: dict[str, Any] = {
                "source": DOMAIN_SOURCE_LABELS[d],
                "function": DOMAIN_TO_VIEW[d],
                "rows_used": len(rows),
            }
            if d != "sql_stock_status":
                cit["window_days"] = plan.time_window_days
            citations.append(cit)

        missing_domains = [d for d in sql_domains if d not in matched_domains]
        if missing_domains:
            for d, fn_name, b_sql, b_params in build_chat_backup_queries(
                missing_domains,
                anchor_date=anchor_date,
                lookback_days=plan.time_window_days,
            ):
                try:
                    b_rows, b_ms = exec_fn(b_sql, b_params)
                    db_latency_ms += b_ms
                except Exception:
                    b_rows = []
                sec_status = _compute_sql_data_status([d], b_rows)
                if data_status == "empty" and sec_status != "empty":
                    data_status = sec_status
                elif sec_status == "sparse" and data_status == "sufficient":
                    data_status = "sparse"
                sections.append({"domain": d, "rows": b_rows, "data_status": sec_status})
                cit_extra: dict[str, Any] = {
                    "source": DOMAIN_SOURCE_LABELS[d],
                    "function": fn_name,
                    "rows_used": len(b_rows),
                }
                if d != "sql_stock_status":
                    cit_extra["window_days"] = plan.time_window_days
                citations.append(cit_extra)
    else:
        execution_mode = "deterministic_backup_sql"
        backup_items = build_chat_backup_queries(
            sql_domains,
            anchor_date=anchor_date,
            lookback_days=plan.time_window_days,
        )
        overall_status = "empty"
        for d, fn_name, b_sql, b_params in backup_items:
            try:
                b_rows, b_ms = exec_fn(b_sql, b_params)
                db_latency_ms += b_ms
            except Exception:
                b_rows = []
            sec_status = _compute_sql_data_status([d], b_rows)
            if sec_status == "sufficient":
                overall_status = "sufficient"
            elif sec_status == "sparse" and overall_status == "empty":
                overall_status = "sparse"
            sections.append({"domain": d, "rows": b_rows, "data_status": sec_status})
            cit = {
                "source": DOMAIN_SOURCE_LABELS[d],
                "function": fn_name,
                "rows_used": len(b_rows),
            }
            if d != "sql_stock_status":
                cit["window_days"] = plan.time_window_days
            citations.append(cit)
        data_status = overall_status

    return {
        "sections": sections,
        "execution_mode": execution_mode,
        "retry_count": min(retries, max_sql_retries),
        "db_latency_ms": db_latency_ms,
        "citations": citations,
        "data_status": data_status,
    }


def _collect_chat_allowed_numbers(
    *,
    sql_sections: list[dict[str, Any]],
    ml_ctx: dict[str, Any] | None,
    rag_chunks: list[dict[str, Any]],
    lookback_days: int,
    user_message: str = "",
) -> tuple[set[float], str, set[str]]:
    allowed: set[float] = {0.0, float(lookback_days), 1.0, 2.0, 3.0, 7.0, 14.0, 30.0}
    source_texts: list[str] = []
    allowed_names: set[str] = set()

    for sec in sql_sections:
        for row in sec.get("rows") or []:
            for key, val in row.items():
                if isinstance(val, (int, float)) and not isinstance(val, bool):
                    allowed.add(float(val))
                    allowed.add(abs(float(val)))
                elif isinstance(val, str) and val.strip():
                    lowered_val = val.strip().lower()
                    source_texts.append(lowered_val)
                    if key in ("ingredient_name", "menu_name", "category"):
                        allowed_names.add(lowered_val)

    if ml_ctx:
        budget = ml_ctx.get("budget_summary") or {}
        for k in ("total_items_to_buy", "priced_items_count", "unpriced_items_count", "total_estimated_budget"):
            if budget.get(k) is not None:
                v = float(budget[k])
                allowed.add(v)
                allowed.add(abs(v))
        for item in ml_ctx.get("items") or []:
            if item.get("ingredient_name"):
                name_lower = str(item["ingredient_name"]).strip().lower()
                source_texts.append(name_lower)
                allowed_names.add(name_lower)
            if item.get("reasoning"):
                for num in extract_numbers_from_text(str(item["reasoning"])):
                    allowed.add(float(num))
                    allowed.add(abs(float(num)))
            for k in (
                "current_stock",
                "predicted_usage",
                "recommended_buy_qty",
                "unit_cost",
                "estimated_subtotal",
                "expiring_soon_qty",
            ):
                if item.get(k) is not None:
                    v = float(item[k])
                    allowed.add(v)
                    allowed.add(abs(v))
        for match in BUDGET_CAP_RE.finditer(user_message or ""):
            try:
                cap = parse_number_token(match.group(1))
                if cap > 0:
                    allowed.add(cap)
            except ValueError:
                continue

    for chunk in rag_chunks:
        text_chunk = f"{chunk.get('title', '')} {chunk.get('content', '')}"
        lowered_chunk = text_chunk.lower()
        source_texts.append(lowered_chunk)
        allowed_names.add(lowered_chunk)
        for num in extract_numbers_from_text(text_chunk):
            allowed.add(float(num))
            allowed.add(abs(float(num)))

    return allowed, " ".join(source_texts), allowed_names


PARTIAL_PRICE_DISCLOSURE_TERMS = (
    "parsial",
    "sebagian",
    "belum ada harga",
    "belum memiliki harga",
    "harga acuan belum",
    "belum tersedia",
    "tanpa harga",
)
CLAUSE_SPLIT_RE = re.compile(r"[,.;!\n]+|\b(?:sehingga|sedangkan|sementara)\b")


def _find_unpriced_ingredient_rp_clauses(
    answer: str,
    unpriced_names: list[str],
    failure_prefix: str,
) -> list[str]:
    if not unpriced_names:
        return []
    failures: list[str] = []
    for clause in CLAUSE_SPLIT_RE.split((answer or "").lower()):
        if not RP_TOKEN_RE.search(clause):
            continue
        is_fake_zero = bool(RP_ZERO_RE.search(clause))
        if not is_fake_zero and (
            "belum tersedia" in clause
            or "estimasi total" in clause
            or "anggaran" in clause
            or "bersifat parsial" in clause
        ):
            continue
        for name in unpriced_names:
            if name in clause:
                failures.append(f"{failure_prefix}:{name}")
    return failures


def _check_null_price_hallucination(answer: str, ml_ctx: dict[str, Any] | None) -> list[str]:
    if not ml_ctx:
        return []
    unpriced_names = [
        str(item["ingredient_name"]).strip().lower()
        for item in (ml_ctx.get("items") or [])
        if not item.get("price_available") and item.get("ingredient_name")
    ]
    return _find_unpriced_ingredient_rp_clauses(answer, unpriced_names, "null_price_rp")


def _check_sql_stock_cost_grounding(
    answer: str,
    sql_sections: list[dict[str, Any]],
) -> list[str]:
    missing_cost_names: list[str] = []
    requires_partial_note = False
    for sec in sql_sections:
        domain = str(sec.get("domain") or "")
        if "sql_stock" not in domain:
            continue
        for row in sec.get("rows") or []:
            name = str(row.get("ingredient_name") or "").strip().lower()
            is_missing_flow = bool(row.get("has_missing_unit_cost"))
            is_missing_status = (
                "sql_stock_status" in domain
                and "default_unit_cost" in row
                and row.get("default_unit_cost") is None
            )
            if is_missing_flow or is_missing_status:
                if name and name not in missing_cost_names:
                    missing_cost_names.append(name)
                if is_missing_flow or float(row.get("usable_stock") or 0) > 0 or float(row.get("expired_unwasted_qty") or 0) > 0:
                    requires_partial_note = True

    failures = _find_unpriced_ingredient_rp_clauses(answer, missing_cost_names, "missing_cost_rp")
    lowered = (answer or "").lower()
    if (
        requires_partial_note
        and RP_TOKEN_RE.search(answer or "")
        and not any(term in lowered for term in PARTIAL_PRICE_DISCLOSURE_TERMS)
    ):
        failures.append("missing_cost_partial_disclosure")
    return failures


def _collect_chat_allowed_dates(
    *,
    sql_sections: list[dict[str, Any]],
    ml_ctx: dict[str, Any] | None,
    rag_chunks: list[dict[str, Any]],
    lookback_days: int,
    user_message: str,
    today_wita: date | None,
) -> set[str]:
    allowed_dates: set[str] = set()
    if today_wita is not None:
        allowed_dates.add(today_wita.isoformat())
        if ml_ctx is not None:
            allowed_dates.add((today_wita + timedelta(days=1)).isoformat())
        has_window_domain = any(
            any(tok in str(sec.get("domain") or "") for tok in ("sql_finance", "sql_menu_sales", "sql_stock_flow"))
            for sec in sql_sections
        )
        if has_window_domain:
            days = max(1, min(365, int(lookback_days)))
            allowed_dates.add((today_wita - timedelta(days=days - 1)).isoformat())
            allowed_dates.add((today_wita - timedelta(days=max(1, days // 2) - 1)).isoformat())

    for sec in sql_sections:
        for row in sec.get("rows") or []:
            for val in row.values():
                if isinstance(val, datetime):
                    allowed_dates.add(val.date().isoformat())
                elif isinstance(val, date):
                    allowed_dates.add(val.isoformat())
                elif isinstance(val, str) and val.strip():
                    allowed_dates |= extract_dates_from_text(val)

    if ml_ctx:
        if ml_ctx.get("target_date"):
            allowed_dates |= extract_dates_from_text(str(ml_ctx["target_date"]))
        for item in ml_ctx.get("items") or []:
            if item.get("reasoning"):
                allowed_dates |= extract_dates_from_text(str(item["reasoning"]))

    for chunk in rag_chunks:
        allowed_dates |= extract_dates_from_text(f"{chunk.get('title', '')} {chunk.get('content', '')}")

    if user_message:
        allowed_dates |= extract_dates_from_text(user_message)
    return allowed_dates


def verify_chat_response(
    answer: str,
    *,
    sql_sections: list[dict[str, Any]],
    ml_ctx: dict[str, Any] | None,
    rag_chunks: list[dict[str, Any]],
    lookback_days: int,
    user_message: str = "",
    today_wita: date | None = None,
) -> tuple[bool, list[str], str | None]:
    clean = (answer or "").strip()
    if not clean:
        return False, ["empty_response"], "insufficient_context"

    failures: list[str] = []
    out_of_domain = False

    if contains_emoji(clean):
        failures.append("contains_emoji")

    allowed_nums, source_text, allowed_names = _collect_chat_allowed_numbers(
        sql_sections=sql_sections,
        ml_ctx=ml_ctx,
        rag_chunks=rag_chunks,
        lookback_days=lookback_days,
        user_message=user_message,
    )

    ext_hits = find_external_causes(clean, source_text)
    if ext_hits:
        failures.append(f"external_cause:{ext_hits}")
        out_of_domain = True

    eng_hits = find_english_leaks(clean, max_allowed=3)
    if eng_hits:
        failures.append(f"english_leak:{eng_hits[:5]}")
        out_of_domain = True

    stripped_for_nums = LIST_PREFIX_RE.sub("", clean)
    bad_nums = find_ungrounded_numbers(stripped_for_nums, allowed_nums)
    if bad_nums:
        failures.append(f"ungrounded_numbers:{bad_nums[:5]}")

    allowed_dates = _collect_chat_allowed_dates(
        sql_sections=sql_sections,
        ml_ctx=ml_ctx,
        rag_chunks=rag_chunks,
        lookback_days=lookback_days,
        user_message=user_message,
        today_wita=today_wita,
    )
    if allowed_dates:
        bad_dates = find_ungrounded_dates(clean, allowed_dates)
        if bad_dates:
            failures.append(f"ungrounded_dates:{bad_dates[:5]}")

    checks_entities = ml_ctx is not None or any(
        any(tok in str(sec.get("domain") or "") for tok in ("sql_stock", "sql_menu_sales"))
        for sec in sql_sections
    )
    if checks_entities:
        bad_nouns = find_ungrounded_culinary_nouns(clean, allowed_names)
        if bad_nouns:
            failures.append(f"ungrounded_entities:{bad_nouns[:5]}")

    failures.extend(_check_null_price_hallucination(clean, ml_ctx))
    failures.extend(_check_sql_stock_cost_grounding(clean, sql_sections))

    if not failures:
        return True, [], None
    return False, failures, ("out_of_domain" if out_of_domain else "ungrounded_claim")


def build_deterministic_chat_answer(
    *,
    sql_sections: list[dict[str, Any]],
    ml_ctx: dict[str, Any] | None,
    rag_chunks: list[dict[str, Any]],
    data_status: str,
) -> str:
    """Build a compact verified Indonesian answer directly from retrieved records."""
    parts: list[str] = []

    for sec in sql_sections:
        domain = str(sec.get("domain") or "")
        rows = sec.get("rows") or []
        if not rows:
            continue
        if "sql_finance" in domain:
            inc = sum(float(r.get("total_amount") or 0) for r in rows if r.get("type") == "income")
            exp = sum(float(r.get("total_amount") or 0) for r in rows if r.get("type") == "expense")
            if inc or exp:
                parts.append(
                    f"Ringkasan keuangan pada data tersedia: pemasukan {format_rp(inc)}, "
                    f"pengeluaran {format_rp(exp)}, selisih arus kas {format_rp(inc - exp)}."
                )
        if "sql_stock_status" in domain:
            critical = [
                f"{r.get('ingredient_name')} (stok layak {format_qty(float(r.get('usable_stock') or 0))} {r.get('base_unit')})"
                for r in rows
                if r.get("stock_status") in ("OUT_OF_STOCK", "LOW")
                or (
                    "stock_status" not in r
                    and "usable_stock" in r
                    and (
                        float(r.get("usable_stock") or 0) <= 0
                        or (
                            "min_stock_alert" in r
                            and float(r.get("usable_stock") or 0) <= float(r.get("min_stock_alert") or 0)
                        )
                    )
                )
            ][:5]
            expiring = []
            for r in rows:
                if float(r.get("expiring_soon_qty") or 0) <= 0:
                    continue
                exp_date = str(r.get("nearest_expiry_date") or "").strip()[:10]
                date_suffix = f", kedaluwarsa {exp_date}" if exp_date else ""
                expiring.append(
                    f"{r.get('ingredient_name')} ({format_qty(float(r.get('expiring_soon_qty') or 0))} {r.get('base_unit')}{date_suffix})"
                )
            expiring = expiring[:5]
            expired_unwasted = [
                f"{r.get('ingredient_name')} ({format_qty(float(r.get('expired_unwasted_qty') or 0))} {r.get('base_unit')})"
                for r in rows
                if float(r.get("expired_unwasted_qty") or 0) > 0
            ][:5]
            if critical:
                parts.append("Bahan stok habis/menipis: " + ", ".join(critical) + ".")
            if expiring:
                parts.append("Batch layak pakai mendekati kedaluwarsa (FIFO, segera gunakan): " + ", ".join(expiring) + ".")
            if expired_unwasted:
                parts.append(
                    "Batch sudah kedaluwarsa (tidak boleh dipakai memasak dan wajib dicatat terbuang di Monitoring FIFO): "
                    + ", ".join(expired_unwasted)
                    + "."
                )
            if not critical and not expiring and not expired_unwasted:
                if all(r.get("stock_status") == "SAFE" for r in rows if "stock_status" in r) and any("stock_status" in r for r in rows):
                    parts.append(
                        "Seluruh bahan baku yang dipantau berstatus stok aman dan tidak ada batch mendekati atau melewati kedaluwarsa."
                    )
                else:
                    listed = ", ".join(
                        f"{r.get('ingredient_name')} ({format_qty(float(r.get('usable_stock') or 0))} {r.get('base_unit')})"
                        for r in rows[:5]
                        if r.get("ingredient_name")
                    )
                    if listed:
                        parts.append(f"Ringkasan stok layak pakai saat ini: {listed}.")
            if any("default_unit_cost" in r and r.get("default_unit_cost") is None for r in rows):
                parts.append(
                    "Catatan: sebagian bahan belum memiliki harga acuan sehingga nilai stok dalam Rupiah bersifat parsial."
                )
        if "sql_stock_flow" in domain:
            waste_rows = sorted(
                [
                    r
                    for r in rows
                    if float(r.get("wasted_qty") or 0) > 0 or float(r.get("wasted_value_rp") or 0) > 0
                ],
                key=lambda r: (float(r.get("wasted_value_rp") or 0), float(r.get("wasted_qty") or 0)),
                reverse=True,
            )
            if waste_rows:
                desc_items = []
                for r in waste_rows[:5]:
                    qty_txt = f"{format_qty(float(r.get('wasted_qty') or 0))} {r.get('base_unit')}"
                    wasted_rp = float(r.get("wasted_value_rp") or 0)
                    if r.get("has_missing_unit_cost") and wasted_rp <= 0:
                        desc_items.append(f"{r.get('ingredient_name')} ({qty_txt}, harga acuan belum tersedia)")
                    else:
                        desc_items.append(f"{r.get('ingredient_name')} ({qty_txt}, {format_rp(wasted_rp)})")
                parts.append(f"Bahan rusak (waste) tertinggi: {', '.join(desc_items)}.")
            else:
                used_rows = sorted(
                    [r for r in rows if float(r.get("used_qty") or 0) > 0],
                    key=lambda r: float(r.get("used_qty") or 0),
                    reverse=True,
                )
                if used_rows:
                    used_desc = ", ".join(
                        f"{r.get('ingredient_name')} ({format_qty(float(r.get('used_qty') or 0))} {r.get('base_unit')})"
                        for r in used_rows[:5]
                    )
                    parts.append(
                        f"Pemakaian bahan tertinggi: {used_desc}. Tidak ada catatan bahan rusak (waste) pada periode ini."
                    )
                else:
                    parts.append("Belum ada catatan pemakaian atau bahan rusak (waste) pada periode ini.")
            if any(bool(r.get("has_missing_unit_cost")) for r in rows):
                parts.append(
                    "Catatan: sebagian bahan belum memiliki harga acuan sehingga nilai kerugian atau pemakaian Rupiah bersifat parsial."
                )
        if "sql_menu_sales" in domain:
            top_menus = [
                f"{r.get('menu_name')} ({int(r.get('total_portions') or 0)} porsi)"
                for r in rows[:3]
            ]
            if top_menus:
                parts.append("Menu terlaris tercatat: " + ", ".join(top_menus) + ".")

    if ml_ctx:
        budget = ml_ctx.get("budget_summary") or {}
        buy_items = [it for it in (ml_ctx.get("items") or []) if float(it.get("recommended_buy_qty") or 0) > 0]
        if buy_items:
            listed = ", ".join(
                f"{it.get('ingredient_name')} {format_qty(float(it.get('recommended_buy_qty') or 0))} {it.get('base_unit')}"
                + (f" ({format_rp(float(it.get('estimated_subtotal')))})" if it.get("price_available") and it.get("estimated_subtotal") is not None else " (Harga belum tersedia)")
                for it in buy_items[:5]
            )
            partial_note = " (estimasi parsial karena sebagian harga acuan belum tersedia)" if budget.get("has_unpriced_items") else ""
            parts.append(
                f"Saran belanja memuat {budget.get('total_items_to_buy', len(buy_items))} bahan dengan estimasi total {format_rp(float(budget.get('total_estimated_budget') or 0))}{partial_note}: {listed}."
            )
        elif ml_ctx.get("items"):
            parts.append(
                "Berdasarkan prediksi belanja saat ini, stok seluruh bahan baku yang dipantau masih mencukupi sehingga belum ada item yang perlu dibeli (estimasi anggaran Rp0)."
            )
        if ml_ctx.get("is_stale"):
            parts.append("Catatan: stok berubah sejak prediksi belanja terakhir dihitung.")

    if rag_chunks:
        top_chunk = rag_chunks[0]
        parts.append(f"Panduan {top_chunk.get('title')}: {top_chunk.get('content')}")

    if data_status == "sparse":
        parts.append("Catatan: data pada periode ini masih terbatas (kurang dari 3 hari aktif).")

    if not parts:
        return "Belum ditemukan data atau panduan yang cukup untuk menjawab pertanyaan tersebut."
    return "\n\n".join(parts)


def stream_chat_events(
    req: ChatRequest,
    settings: Settings,
    *,
    query_executor: Callable[[str, tuple[Any, ...] | list[Any] | None], tuple[list[dict[str, Any]], int]] | None = None,
    llm_caller: Callable[..., LLMResult] | None = None,
    stream_caller: Callable[..., Iterator[tuple[str, dict[str, Any]]]] | None = None,
    embedder: Callable[[str, Settings], list[float] | None] | None = None,
    today_wita: date | None = None,
    max_sql_retries: int = 2,
) -> Iterator[tuple[str, dict[str, Any]]]:
    """Orchestrate Layer 1-4 Unified Chatbot flow and yield SSE (event, data) tuples."""
    started = time.perf_counter()
    current_wita = today_wita or datetime.now(ZoneInfo(settings.business_timezone)).date()

    # Layer 1: Input, Injection & Write-Block Gate (0 DB queries if blocked).
    l1_ok, l1_reason, l1_message = check_layer1_input_gate(req.message)
    if not l1_ok:
        yield ("status", {"stage": "verifying", "label": "Memeriksa keamanan pertanyaan..."})
        yield ("token", {"delta": l1_message or "Permintaan tidak dapat diproses."})
        yield (
            "verification",
            {
                "verified": True,
                "guardrail_triggered": True,
                "guardrail_reason": l1_reason,
                "data_status": "blocked",
                "sources_used": [],
                "citations": [],
                "sql_audit": None,
                "corrected_answer": None,
            },
        )
        yield (
            "done",
            {
                "latency_ms": max(0, round((time.perf_counter() - started) * 1000)),
                "source": "guardrail",
                "prompt_version": PROMPT_VERSION,
            },
        )
        return

    yield ("status", {"stage": "routing", "label": "Memahami maksud pertanyaan..."})
    caller = llm_caller or call_split_llm
    streamer = stream_caller or stream_narrative_llm
    exec_fn = query_executor or (
        lambda sql, params=None: execute_readonly_query(
            settings.ai_readonly_database_url, sql, params, timeout_ms=3000
        )
    )

    plan, router_model = route_user_intent(req.message, settings, llm_caller=caller)
    if plan.out_of_domain:
        refusal = (
            "Asisten AI hanya melayani konsultasi operasional Lapak Steak (keuangan, stok dan FIFO, "
            "prediksi belanja, serta panduan fitur aplikasi)."
        )
        yield ("token", {"delta": refusal})
        yield (
            "verification",
            {
                "verified": True,
                "guardrail_triggered": True,
                "guardrail_reason": plan.rejection_reason or "out_of_domain",
                "data_status": "blocked",
                "sources_used": [],
                "citations": [],
                "sql_audit": None,
                "corrected_answer": None,
            },
        )
        yield (
            "done",
            {
                "latency_ms": max(0, round((time.perf_counter() - started) * 1000)),
                "source": "guardrail",
                "router_model": router_model,
                "prompt_version": PROMPT_VERSION,
            },
        )
        return

    yield ("status", {"stage": "retrieving", "label": "Mengambil data dan konteks relevan..."})

    wants_sql = any(d in DOMAIN_TO_VIEW for d in plan.domains)
    wants_rag = "rag_guidebook" in plan.domains
    wants_ml = "ml_prediction" in plan.domains and req.ml_prediction_context is not None

    sql_result: dict[str, Any] = {
        "sections": [],
        "execution_mode": "none",
        "retry_count": 0,
        "db_latency_ms": 0,
        "citations": [],
        "data_status": "sufficient",
    }
    rag_result: dict[str, Any] = {"ok": False, "chunks": [], "latency_ms": 0, "reason": None}

    with ThreadPoolExecutor(max_workers=2) as pool:
        sql_future = (
            pool.submit(
                _run_sql_domains,
                plan,
                anchor_date=current_wita,
                settings=settings,
                exec_fn=exec_fn,
                llm_caller=caller,
                max_sql_retries=max_sql_retries,
            )
            if wants_sql
            else None
        )
        rag_future = (
            pool.submit(
                retrieve_guidebook_chunks,
                req.message,
                settings,
                limit=4,
                embedder=embedder,
                query_executor=exec_fn,
            )
            if wants_rag
            else None
        )
        if sql_future is not None:
            sql_result = sql_future.result()
        if rag_future is not None:
            rag_result = rag_future.result()

    sql_sections = sql_result["sections"]
    rag_chunks = rag_result.get("chunks") or []
    ml_ctx = req.ml_prediction_context.model_dump(mode="json") if wants_ml and req.ml_prediction_context else None

    citations: list[dict[str, Any]] = list(sql_result["citations"])
    sources_used: list[str] = [d for d in plan.domains if d in DOMAIN_TO_VIEW]

    if ml_ctx is not None:
        sources_used.append("ml_prediction")
        budget = ml_ctx.get("budget_summary") or {}
        citations.append(
            {
                "source": "Prediksi ML & Harga",
                "target_date": str(ml_ctx.get("target_date") or req.target_date or current_wita),
                "prediction_source": ml_ctx.get("prediction_source", "statistical_fallback"),
                "is_stale": bool(ml_ctx.get("is_stale")),
                "has_unpriced_items": bool(budget.get("has_unpriced_items")),
            }
        )

    if rag_chunks:
        sources_used.append("rag_guidebook")
        for c in rag_chunks:
            citations.append(
                {
                    "source": "Guidebook",
                    "source_key": c.get("source_key"),
                    "feature_area": c.get("feature_area"),
                    "title": c.get("title"),
                    "score": round(float(c.get("hybrid_score") or 0.0), 2),
                }
            )

    has_sql_rows = any(bool(s.get("rows")) for s in sql_sections)
    has_ml_items = bool(ml_ctx and (ml_ctx.get("items") or []))

    # Short-circuit without wasting synthesizer tokens when no data exists at all.
    if not has_sql_rows and not has_ml_items and not rag_chunks:
        if wants_rag and not wants_sql and not wants_ml:
            empty_msg = (
                "Topik atau fitur yang Anda tanyakan belum ditemukan di panduan resmi Lapak Steak. "
                "Silakan buka halaman Bantuan untuk melihat daftar panduan lengkap aplikasi."
            )
            reason = "no_matching_guidebook"
            triggered = False
        else:
            empty_msg = (
                "Belum ada data transaksi, stok, atau prediksi pada rentang yang ditanyakan "
                f"(per {format_id_date(current_wita)})."
            )
            reason = "insufficient_context"
            triggered = True

        yield ("token", {"delta": empty_msg})
        yield (
            "verification",
            {
                "verified": True,
                "guardrail_triggered": triggered,
                "guardrail_reason": reason,
                "data_status": "empty",
                "sources_used": sources_used,
                "citations": citations,
                "sql_audit": (
                    {
                        "execution_mode": sql_result["execution_mode"],
                        "retry_count": sql_result["retry_count"],
                        "db_latency_ms": sql_result["db_latency_ms"],
                    }
                    if wants_sql
                    else None
                ),
                "corrected_answer": None,
            },
        )
        yield (
            "done",
            {
                "latency_ms": max(0, round((time.perf_counter() - started) * 1000)),
                "source": "short_circuit",
                "router_model": router_model,
                "prompt_version": PROMPT_VERSION,
            },
        )
        return

    yield ("status", {"stage": "synthesizing", "label": "Menyusun jawaban..."})

    messages = build_synthesizer_messages(
        user_message=req.message,
        today_wita=current_wita.isoformat(),
        history=[h.model_dump() for h in req.history],
        sql_sections=sql_sections,
        ml_ctx=ml_ctx,
        rag_chunks=rag_chunks,
    )

    streamed_chunks: list[str] = []
    synth_meta: dict[str, Any] = {}
    stream_failed = False

    for kind, payload in streamer(messages=messages, settings=settings):
        if kind == "meta":
            synth_meta = payload
        elif kind == "delta":
            delta = str(payload.get("delta") or "")
            if delta:
                streamed_chunks.append(delta)
                yield ("token", {"delta": delta})
        elif kind == "error":
            stream_failed = True

    full_answer = "".join(streamed_chunks).strip()
    source_label = "ai_model"

    if not full_answer or (stream_failed and not full_answer):
        full_answer = build_deterministic_chat_answer(
            sql_sections=sql_sections,
            ml_ctx=ml_ctx,
            rag_chunks=rag_chunks,
            data_status=sql_result["data_status"],
        )
        source_label = "statistical_fallback"
        yield ("token", {"delta": full_answer})

    yield ("status", {"stage": "verifying", "label": "Memverifikasi angka dan sitasi..."})

    verified_ok, _failures, guardrail_reason = verify_chat_response(
        full_answer,
        sql_sections=sql_sections,
        ml_ctx=ml_ctx,
        rag_chunks=rag_chunks,
        lookback_days=plan.time_window_days,
        user_message=req.message,
        today_wita=current_wita,
    )

    corrected_answer: str | None = None
    if not verified_ok and source_label == "ai_model":
        corrected_answer = build_deterministic_chat_answer(
            sql_sections=sql_sections,
            ml_ctx=ml_ctx,
            rag_chunks=rag_chunks,
            data_status=sql_result["data_status"],
        )

    yield (
        "verification",
        {
            "verified": verified_ok,
            "guardrail_triggered": not verified_ok,
            "guardrail_reason": guardrail_reason if not verified_ok else None,
            "data_status": sql_result["data_status"],
            "sources_used": sources_used,
            "citations": citations,
            "sql_audit": (
                {
                    "execution_mode": sql_result["execution_mode"],
                    "retry_count": sql_result["retry_count"],
                    "db_latency_ms": sql_result["db_latency_ms"],
                }
                if wants_sql
                else None
            ),
            "corrected_answer": corrected_answer,
        },
    )
    yield (
        "done",
        {
            "latency_ms": max(0, round((time.perf_counter() - started) * 1000)),
            "source": source_label,
            "router_model": router_model,
            "model_name": synth_meta.get("model_name"),
            "provider": synth_meta.get("provider"),
            "prompt_version": PROMPT_VERSION,
        },
    )
