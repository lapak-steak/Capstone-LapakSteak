from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
import json
import logging
import re
import time
from typing import Any, Callable, Iterator
from zoneinfo import ZoneInfo

from app.core.config import Settings
from app.db.readonly import execute_readonly_query
from app.guardrails.sql_ast import ALLOWED_VIEW_COLUMNS, validate_and_prepare_sql
from app.guardrails.text_grounding import (
    ID_DAYS,
    ID_MONTH_DATE_RE,
    ID_MONTH_LOOKUP,
    ISO_DATE_RE,
    contains_emoji,
    extract_dates_from_text,
    extract_numbers_from_text,
    find_english_leaks,
    find_external_causes,
    find_ungrounded_culinary_nouns,
    find_ungrounded_dates,
    find_ungrounded_numbers,
    format_id_date,
    format_id_date_value,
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


logger = logging.getLogger(__name__)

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
INLINE_ORDINAL_RE = re.compile(
    r"\b(?:top|peringkat|urutan|nomor|no\.?|ke[-\s]?)\s*(?:1\d|20|[1-9])\b",
    flags=re.IGNORECASE,
)
_MONEY_KEY_RE = re.compile(
    r"(?:amount|rp|revenue|expense|income|omzet|pemasukan|pengeluaran|penghasilan|pendapatan|qris|tunai|transfer|harga|cost|nilai|cashflow|profit)",
    flags=re.IGNORECASE,
)
_ID_KEY_RE = re.compile(r"(?:^id$|_id$)", flags=re.IGNORECASE)
_ISO_DATE_STR_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$")
RP_TOKEN_RE = re.compile(r"\bRp\s*-?\d", flags=re.IGNORECASE)
RP_ZERO_RE = re.compile(r"\bRp\s*0(?:[,.]0+)?\b", flags=re.IGNORECASE)
BUDGET_CAP_RE = re.compile(
    r"\b(?:anggaran|budget|dana|batas\s+belanja)\b[^.!?\n]{0,45}?\b(?:rp\s*)?(\d+(?:\.\d{3})*(?:,\d+)?|\d+)\b",
    flags=re.IGNORECASE,
)

_DB_COL_LABELS: dict[str, str] = {
    "expired_unwasted_qty": "stok kedaluwarsa belum dicatat terbuang",
    "expiring_soon_qty": "stok hampir kedaluwarsa",
    "nearest_expiry_date": "tanggal kedaluwarsa terdekat",
    "has_missing_unit_cost": "harga acuan belum lengkap",
    "default_unit_cost": "harga acuan bahan",
    "wasted_value_rp": "nilai waste",
    "used_value_rp": "nilai pemakaian",
    "in_value_rp": "nilai barang masuk",
    "min_stock_alert": "batas minimum stok",
    "usable_stock": "stok layak pakai",
    "stock_status": "status stok",
}
_ROUTE_LABELS: dict[str, str] = {
    "/catat-stok": "Catat Stok",
    "/fifo": "Pantau Usia Simpan",
    "/keuangan": "Keuangan",
    "/kasir/menu": "Atur Menu",
    "/kasir": "Kasir",
    "/bahan-baku": "Daftar Bahan & Harga",
    "/prediksi-belanja": "Prediksi Belanja",
    "/rencana-belanja": "Prediksi Belanja",
    "/bantuan": "Bantuan",
}
_PAREN_COL_RE = re.compile(
    r"\s*\(\s*`?(?:" + "|".join(re.escape(k) for k in _DB_COL_LABELS) + r")`?\s*\)",
    flags=re.IGNORECASE,
)
_PAREN_ROUTE_RE = re.compile(
    r"\s*\(\s*`?(?:" + "|".join(re.escape(k) for k in _ROUTE_LABELS) + r")`?\s*\)",
    flags=re.IGNORECASE,
)
_STANDALONE_ROUTE_RE = re.compile(
    r"(?<![:/\w])`?(" + "|".join(re.escape(k) for k in _ROUTE_LABELS) + r")`?(?![\w/-])",
    flags=re.IGNORECASE,
)
_STANDALONE_COL_RE = re.compile(
    r"\b(" + "|".join(re.escape(k) for k in _DB_COL_LABELS) + r")\b",
    flags=re.IGNORECASE,
)
_STATUS_ENUM_RE = re.compile(
    r"\b(?:(berstatus|status)\s+)?(OUT_OF_STOCK)|(\b(?:berstatus)\s+)(LOW|SAFE)\b"
)
_INLINE_BACKTICK_RE = re.compile(r"`([^`\n]+)`")
_MD_HEADING_RE = re.compile(r"(?m)^#{1,3}\s+(.+?)\s*$")
_DMY_NUMERIC_RE = re.compile(r"\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b")
_SPARSE_LEAK_RE = re.compile(r"\b(?:bersifat\s+)?sparse\b", flags=re.IGNORECASE)


def _format_with_dedup_day(d: date, text: str, start: int) -> str:
    day_name = ID_DAYS[d.weekday()]
    before = text[:start].rstrip(" ,(:")
    if re.search(rf"\b{day_name}$", before, flags=re.IGNORECASE):
        return format_id_date(d, include_day=False)
    return format_id_date(d, include_day=True)


def _clean_presentation_artifacts(text: str) -> str:
    """Strip stray backticks/headings and translate accidental DB column/route/raw-date leaks without altering numbers."""
    if not text:
        return ""
    cleaned = _PAREN_COL_RE.sub("", text)
    cleaned = _PAREN_ROUTE_RE.sub("", cleaned)

    def _replace_route(match: re.Match[str]) -> str:
        route_key = match.group(1).lower()
        label = _ROUTE_LABELS.get(route_key, route_key)
        prefix = cleaned[: match.start()].lower().rstrip()
        if prefix.endswith(("halaman", "menu", "tab", "tautan")):
            return label
        return f"halaman {label}"

    cleaned = _STANDALONE_ROUTE_RE.sub(_replace_route, cleaned)
    cleaned = _INLINE_BACKTICK_RE.sub(r"\1", cleaned).replace("`", "")
    cleaned = _STANDALONE_COL_RE.sub(lambda m: _DB_COL_LABELS.get(m.group(1).lower(), m.group(1)), cleaned)

    def _replace_status(match: re.Match[str]) -> str:
        if match.group(2) == "OUT_OF_STOCK":
            lead = f"{match.group(1)} " if match.group(1) else ""
            return f"{lead}stok habis"
        lead = match.group(3) or ""
        enum_map = {"LOW": "stok menipis", "SAFE": "stok aman"}
        return f"{lead}{enum_map.get(match.group(4) or '', match.group(4) or '')}"

    cleaned = _STATUS_ENUM_RE.sub(_replace_status, cleaned)

    def _replace_iso_date(match: re.Match[str]) -> str:
        try:
            d = date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
        except ValueError:
            return match.group(0)
        return _format_with_dedup_day(d, cleaned, match.start())

    cleaned = ISO_DATE_RE.sub(_replace_iso_date, cleaned)

    def _replace_dmy_date(match: re.Match[str]) -> str:
        try:
            d = date(int(match.group(3)), int(match.group(2)), int(match.group(1)))
        except ValueError:
            return match.group(0)
        return _format_with_dedup_day(d, cleaned, match.start())

    cleaned = _DMY_NUMERIC_RE.sub(_replace_dmy_date, cleaned)

    def _replace_id_month_date(match: re.Match[str]) -> str:
        d1_s, d2_s, month_s, year_s = match.groups()
        month_num = ID_MONTH_LOOKUP.get((month_s or "").lower())
        if d2_s or not year_s or not month_num:
            return match.group(0)
        try:
            d = date(int(year_s), month_num, int(d1_s))
        except ValueError:
            return match.group(0)
        return _format_with_dedup_day(d, cleaned, match.start())

    cleaned = ID_MONTH_DATE_RE.sub(_replace_id_month_date, cleaned)
    cleaned = _SPARSE_LEAK_RE.sub("masih terbatas", cleaned)
    cleaned = _MD_HEADING_RE.sub(lambda m: m.group(1) if "**" in m.group(1) else f"**{m.group(1)}**", cleaned)
    cleaned = re.sub(r"[^\S\r\n]{2,}", " ", cleaned)
    return re.sub(r"\n{3,}", "\n\n", cleaned).strip()


def _build_display_summary(
    sql_sections: list[dict[str, Any]],
    ml_ctx: dict[str, Any] | None,
) -> list[dict[str, str]]:
    """Build at most 3 deterministic key-value highlights from verified SQL/ML data."""
    items: list[dict[str, str]] = []
    for sec in sql_sections:
        domain = str(sec.get("domain") or "")
        rows = sec.get("rows") or []
        if not rows or len(items) >= 3:
            continue
        if "sql_finance" in domain and any("type" in r for r in rows):
            inc = sum(float(r.get("total_amount") or 0) for r in rows if r.get("type") == "income")
            exp = sum(float(r.get("total_amount") or 0) for r in rows if r.get("type") == "expense")
            if inc or exp:
                items.extend(
                    [
                        {"label": "Total Pemasukan", "value": format_rp(inc)},
                        {"label": "Total Pengeluaran", "value": format_rp(exp)},
                        {"label": "Selisih Arus Kas", "value": format_rp(inc - exp)},
                    ]
                )
        elif "sql_stock_status" in domain:
            habis = sum(1 for r in rows if r.get("stock_status") == "OUT_OF_STOCK")
            menipis = sum(1 for r in rows if r.get("stock_status") == "LOW")
            exp_soon = sum(1 for r in rows if float(r.get("expiring_soon_qty") or 0) > 0)
            exp_unwasted = sum(1 for r in rows if float(r.get("expired_unwasted_qty") or 0) > 0)
            if habis:
                items.append({"label": "Stok Habis", "value": f"{habis} bahan"})
            if menipis:
                items.append({"label": "Stok Menipis", "value": f"{menipis} bahan"})
            if exp_soon:
                items.append({"label": "Hampir Kedaluwarsa", "value": f"{exp_soon} bahan"})
            if exp_unwasted and len(items) < 3:
                items.append({"label": "Kedaluwarsa Belum Dibuang", "value": f"{exp_unwasted} bahan"})
        elif "sql_stock_flow" in domain:
            total_waste = sum(float(r.get("wasted_value_rp") or 0) for r in rows)
            if total_waste > 0:
                items.append({"label": "Total Nilai Waste", "value": format_rp(total_waste)})
        elif "sql_menu_sales" in domain and rows[0].get("menu_name"):
            top = rows[0]
            items.append(
                {
                    "label": f"Terlaris: {top.get('menu_name')}",
                    "value": f"{int(top.get('total_portions') or 0)} porsi",
                }
            )

    if ml_ctx and len(items) < 3:
        budget = ml_ctx.get("budget_summary") or {}
        buy_count = int(budget.get("total_items_to_buy") or 0)
        if buy_count > 0:
            items.append({"label": "Bahan Perlu Dibeli", "value": f"{buy_count} bahan"})
            est = float(budget.get("total_estimated_budget") or 0)
            if len(items) < 3 and est > 0:
                suffix = " (parsial)" if budget.get("has_unpriced_items") else ""
                items.append({"label": "Estimasi Anggaran", "value": f"{format_rp(est)}{suffix}"})

    return items[:3]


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


def _exec_backup_domains(
    domains: list[str],
    *,
    anchor_date: date,
    lookback_days: int,
    exec_fn: Callable[[str, tuple[Any, ...] | list[Any] | None], tuple[list[dict[str, Any]], int]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], int, str]:
    sections: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    db_latency_ms = 0
    overall_status = "empty"

    for d, fn_name, b_sql, b_params in build_chat_backup_queries(
        domains,
        anchor_date=anchor_date,
        lookback_days=lookback_days,
    ):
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
        cit: dict[str, Any] = {
            "source": DOMAIN_SOURCE_LABELS[d],
            "function": fn_name,
            "rows_used": len(b_rows),
        }
        if d != "sql_stock_status":
            cit["window_days"] = lookback_days
        citations.append(cit)
    return sections, citations, db_latency_ms, overall_status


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

        # Zero-row recovery: recover from overly narrow WHERE filters before declaring data empty.
        if not rows:
            b_secs, b_cits, b_ms, b_status = _exec_backup_domains(
                sql_domains,
                anchor_date=anchor_date,
                lookback_days=plan.time_window_days,
                exec_fn=exec_fn,
            )
            db_latency_ms += b_ms
            if any(sec.get("rows") for sec in b_secs):
                return {
                    "sections": b_secs,
                    "execution_mode": "backup_after_empty_sql",
                    "retry_count": min(retries, max_sql_retries),
                    "db_latency_ms": db_latency_ms,
                    "citations": b_cits,
                    "data_status": b_status,
                }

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
            b_secs, b_cits, b_ms, b_status = _exec_backup_domains(
                missing_domains,
                anchor_date=anchor_date,
                lookback_days=plan.time_window_days,
                exec_fn=exec_fn,
            )
            db_latency_ms += b_ms
            sections.extend(b_secs)
            citations.extend(b_cits)
            if data_status == "empty" and b_status != "empty":
                data_status = b_status
            elif b_status == "sparse" and data_status == "sufficient":
                data_status = "sparse"
    else:
        execution_mode = "deterministic_backup_sql"
        sections, citations, b_ms, data_status = _exec_backup_domains(
            sql_domains,
            anchor_date=anchor_date,
            lookback_days=plan.time_window_days,
            exec_fn=exec_fn,
        )
        db_latency_ms += b_ms

    return {
        "sections": sections,
        "execution_mode": execution_mode,
        "retry_count": min(retries, max_sql_retries),
        "db_latency_ms": db_latency_ms,
        "citations": citations,
        "data_status": data_status,
    }


_GROUP_DIMS = (
    "type",
    "category",
    "payment_method",
    "source",
    "service_type",
    "stock_status",
    "period_label",
    "ingredient_name",
    "menu_name",
)


def _add_allowed_num(allowed: set[float], value: float) -> None:
    allowed.add(float(value))
    allowed.add(abs(float(value)))


def _add_pct_shares(allowed: set[float], part: float, total: float) -> None:
    if total <= 0:
        return
    pct = (part / total) * 100.0
    allowed.add(abs(round(pct, 1)))
    allowed.add(abs(round(pct, 2)))
    allowed.add(float(round(abs(pct))))


def _collect_chat_allowed_numbers(
    *,
    sql_sections: list[dict[str, Any]],
    ml_ctx: dict[str, Any] | None,
    rag_chunks: list[dict[str, Any]],
    lookback_days: int,
    user_message: str = "",
) -> tuple[set[float], str, set[str]]:
    allowed: set[float] = {0.0, float(lookback_days), 1.0, 2.0, 3.0, 7.0, 14.0, 30.0}
    source_texts: list[str] = [user_message.lower()] if user_message else []
    allowed_names: set[str] = set()

    for num in extract_numbers_from_text(user_message or ""):
        _add_allowed_num(allowed, num)

    for sec in sql_sections:
        rows = sec.get("rows") or []
        if not rows:
            continue
        _add_allowed_num(allowed, float(len(rows)))

        col_sums: dict[str, float] = {}
        group_sums: dict[tuple[str, str, str], float] = {}
        group_counts: dict[tuple[str, str], int] = {}
        period_type_totals: dict[tuple[str, str], float] = {}
        stock_counts = {
            "out_of_stock": 0,
            "low": 0,
            "safe": 0,
            "expiring": 0,
            "expired_unwasted": 0,
            "wasted": 0,
        }

        for row in rows:
            numeric_cells: dict[str, float] = {}
            for key, val in row.items():
                if isinstance(val, (int, float)) and not isinstance(val, bool):
                    num_val = float(val)
                    _add_allowed_num(allowed, num_val)
                    numeric_cells[key] = num_val
                    col_sums[key] = col_sums.get(key, 0.0) + num_val
                elif isinstance(val, str) and val.strip():
                    lowered_val = val.strip().lower()
                    source_texts.append(lowered_val)
                    if key in ("ingredient_name", "menu_name", "category"):
                        allowed_names.add(lowered_val)

            for dim in _GROUP_DIMS:
                dim_val = row.get(dim)
                if isinstance(dim_val, str) and dim_val.strip():
                    dkey = dim_val.strip().lower()
                    group_counts[(dim, dkey)] = group_counts.get((dim, dkey), 0) + 1
                    for ncol, nval in numeric_cells.items():
                        gk = (dim, dkey, ncol)
                        group_sums[gk] = group_sums.get(gk, 0.0) + nval

            if row.get("type") in ("income", "expense"):
                amt = numeric_cells.get("total_amount")
                if amt is None:
                    amt = next((v for k, v in numeric_cells.items() if _MONEY_KEY_RE.search(k)), 0.0)
                p_label = str(row.get("period_label") or "all").strip().lower()
                ptk = (p_label, str(row["type"]))
                period_type_totals[ptk] = period_type_totals.get(ptk, 0.0) + amt

            st_status = row.get("stock_status")
            if st_status == "OUT_OF_STOCK":
                stock_counts["out_of_stock"] += 1
            elif st_status == "LOW":
                stock_counts["low"] += 1
            elif st_status == "SAFE":
                stock_counts["safe"] += 1
            if float(row.get("expiring_soon_qty") or 0) > 0:
                stock_counts["expiring"] += 1
            if float(row.get("expired_unwasted_qty") or 0) > 0:
                stock_counts["expired_unwasted"] += 1
            if float(row.get("wasted_qty") or 0) > 0 or float(row.get("wasted_value_rp") or 0) > 0:
                stock_counts["wasted"] += 1

        for cnt in group_counts.values():
            _add_allowed_num(allowed, float(cnt))
        for cnt in stock_counts.values():
            if cnt > 0:
                _add_allowed_num(allowed, float(cnt))

        for ncol, col_total in col_sums.items():
            _add_allowed_num(allowed, col_total)
            _add_allowed_num(allowed, round(col_total, 2))
            for row in rows:
                rv = row.get(ncol)
                if isinstance(rv, (int, float)) and not isinstance(rv, bool):
                    _add_pct_shares(allowed, float(rv), col_total)

        for (_dim, _dval, ncol), sub_val in group_sums.items():
            _add_allowed_num(allowed, sub_val)
            _add_allowed_num(allowed, round(sub_val, 2))
            col_total = col_sums.get(ncol, 0.0)
            _add_pct_shares(allowed, sub_val, col_total)

        # Derived cashflow nets & period comparisons across income/expense rows.
        total_inc = sum(v for (_, t), v in period_type_totals.items() if t == "income")
        total_exp = sum(v for (_, t), v in period_type_totals.items() if t == "expense")
        if total_inc or total_exp:
            _add_allowed_num(allowed, total_inc)
            _add_allowed_num(allowed, total_exp)
            _add_allowed_num(allowed, total_inc - total_exp)
        for p_label in {p for p, _ in period_type_totals}:
            p_inc = period_type_totals.get((p_label, "income"), 0.0)
            p_exp = period_type_totals.get((p_label, "expense"), 0.0)
            _add_allowed_num(allowed, p_inc - p_exp)
        for t in ("income", "expense"):
            cur_v = period_type_totals.get(("current", t), 0.0)
            prev_v = period_type_totals.get(("previous", t), 0.0)
            if cur_v or prev_v:
                _add_allowed_num(allowed, cur_v - prev_v)
                if prev_v > 0:
                    _add_pct_shares(allowed, abs(cur_v - prev_v), prev_v)

    if ml_ctx:
        budget = ml_ctx.get("budget_summary") or {}
        for k in ("total_items_to_buy", "priced_items_count", "unpriced_items_count", "total_estimated_budget"):
            if budget.get(k) is not None:
                _add_allowed_num(allowed, float(budget[k]))
        ml_items = ml_ctx.get("items") or []
        _add_allowed_num(allowed, float(len(ml_items)))
        _add_allowed_num(allowed, float(sum(1 for it in ml_items if float(it.get("recommended_buy_qty") or 0) > 0)))
        for item in ml_items:
            if item.get("ingredient_name"):
                name_lower = str(item["ingredient_name"]).strip().lower()
                source_texts.append(name_lower)
                allowed_names.add(name_lower)
            if item.get("reasoning"):
                for num in extract_numbers_from_text(str(item["reasoning"])):
                    _add_allowed_num(allowed, num)
            for k in (
                "current_stock",
                "predicted_usage",
                "recommended_buy_qty",
                "unit_cost",
                "estimated_subtotal",
                "expiring_soon_qty",
            ):
                if item.get(k) is not None:
                    _add_allowed_num(allowed, float(item[k]))
        for match in BUDGET_CAP_RE.finditer(user_message or ""):
            try:
                cap = parse_number_token(match.group(1))
                if cap > 0:
                    allowed.add(cap)
                    est = float(budget.get("total_estimated_budget") or 0)
                    _add_allowed_num(allowed, cap - est)
            except ValueError:
                continue

    for chunk in rag_chunks:
        text_chunk = f"{chunk.get('title', '')} {chunk.get('content', '')}"
        lowered_chunk = text_chunk.lower()
        source_texts.append(lowered_chunk)
        allowed_names.add(lowered_chunk)
        for num in extract_numbers_from_text(text_chunk):
            _add_allowed_num(allowed, num)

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
            for offset in range(days):
                allowed_dates.add((today_wita - timedelta(days=offset)).isoformat())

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

    stripped_for_nums = INLINE_ORDINAL_RE.sub("", LIST_PREFIX_RE.sub("", clean))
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


def _format_generic_sql_rows(domain: str, rows: list[dict[str, Any]]) -> str:
    """Format custom-alias SQL rows cleanly when domain-specific keys are absent."""
    first_domain = str(domain or "").split(",")[0].strip()
    label = DOMAIN_SOURCE_LABELS.get(first_domain, "Data")
    lines: list[str] = []
    for row in rows[:10]:
        fields: list[str] = []
        for k, v in row.items():
            if v is None or _ID_KEY_RE.search(k):
                continue
            if isinstance(v, (date, datetime)) or ("date" in k.lower() and _ISO_DATE_STR_RE.match(str(v).strip())):
                fields.append(format_id_date_value(v, include_day=True))
            elif isinstance(v, bool):
                continue
            elif isinstance(v, (int, float)):
                formatted_val = format_rp(float(v)) if _MONEY_KEY_RE.search(k) else format_qty(float(v))
                pretty_key = _DB_COL_LABELS.get(k.lower(), k.replace("_", " ").strip().capitalize())
                fields.append(f"{pretty_key}: **{formatted_val}**")
            else:
                txt = str(v).strip()
                if txt:
                    fields.append(txt)
        if fields:
            lines.append("- " + " | ".join(fields))
    if not lines:
        return ""
    return f"**Ringkasan {label} ({len(rows)} data tercatat):**\n" + "\n".join(lines)


def build_deterministic_chat_answer(
    *,
    sql_sections: list[dict[str, Any]],
    ml_ctx: dict[str, Any] | None,
    rag_chunks: list[dict[str, Any]],
    data_status: str,
) -> str:
    """Build a compact verified Indonesian Answer-First response directly from retrieved records."""
    parts: list[str] = []

    for sec in sql_sections:
        domain = str(sec.get("domain") or "")
        rows = sec.get("rows") or []
        if not rows:
            continue
        before_count = len(parts)
        if "sql_finance" in domain:
            inc = sum(float(r.get("total_amount") or 0) for r in rows if r.get("type") == "income")
            exp = sum(float(r.get("total_amount") or 0) for r in rows if r.get("type") == "expense")
            if inc or exp:
                summary_line = (
                    f"**Ringkasan keuangan tercatat:** pemasukan **{format_rp(inc)}**, "
                    f"pengeluaran **{format_rp(exp)}**, selisih arus kas **{format_rp(inc - exp)}**."
                )
                row_lines: list[str] = []
                if len(rows) > 1:
                    for r in rows[:10]:
                        amt = r.get("total_amount")
                        if amt is None:
                            continue
                        seg = [
                            format_id_date_value(r["wita_date"], include_day=True) if r.get("wita_date") else "",
                            str(r.get("category") or r.get("type") or "").strip(),
                            str(r.get("payment_method") or "").strip(),
                        ]
                        desc = " | ".join(s for s in seg if s)
                        row_lines.append(f"- {desc}: **{format_rp(float(amt))}**" if desc else f"- **{format_rp(float(amt))}**")
                parts.append(f"{summary_line}\n" + "\n".join(row_lines) if row_lines else summary_line)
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
                exp_label = format_id_date_value(r.get("nearest_expiry_date"), include_day=True)
                date_suffix = f", kedaluwarsa {exp_label}" if exp_label else ""
                expiring.append(
                    f"{r.get('ingredient_name')} ({format_qty(float(r.get('expiring_soon_qty') or 0))} {r.get('base_unit')}{date_suffix})"
                )
            expiring = expiring[:5]
            expired_unwasted = [
                f"{r.get('ingredient_name')} ({format_qty(float(r.get('expired_unwasted_qty') or 0))} {r.get('base_unit')})"
                for r in rows
                if float(r.get("expired_unwasted_qty") or 0) > 0
            ][:5]
            bullets: list[str] = []
            if critical:
                bullets.append("- **Bahan stok habis/menipis:** " + ", ".join(critical))
            if expiring:
                bullets.append("- **Batch layak pakai mendekati kedaluwarsa (FIFO, segera gunakan):** " + ", ".join(expiring))
            if expired_unwasted:
                bullets.append(
                    "- **Batch sudah kedaluwarsa (tidak boleh dipakai memasak dan wajib dicatat terbuang di Monitoring FIFO):** "
                    + ", ".join(expired_unwasted)
                )
            if bullets:
                parts.append("**Status stok dan batch FIFO:**\n" + "\n".join(bullets))
            else:
                if all(r.get("stock_status") == "SAFE" for r in rows if "stock_status" in r) and any("stock_status" in r for r in rows):
                    parts.append(
                        "**Seluruh bahan baku yang dipantau berstatus stok aman** dan tidak ada batch mendekati atau melewati kedaluwarsa."
                    )
                else:
                    listed = "\n".join(
                        f"- {r.get('ingredient_name')}: {format_qty(float(r.get('usable_stock') or 0))} {r.get('base_unit')}"
                        for r in rows[:5]
                        if r.get("ingredient_name")
                    )
                    if listed:
                        parts.append(f"**Ringkasan stok layak pakai saat ini:**\n{listed}")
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
                        desc_items.append(f"- {r.get('ingredient_name')} ({qty_txt}, harga acuan belum tersedia)")
                    else:
                        desc_items.append(f"- {r.get('ingredient_name')} ({qty_txt}, **{format_rp(wasted_rp)}**)")
                parts.append("**Bahan rusak (waste) tertinggi:**\n" + "\n".join(desc_items))
            else:
                used_rows = sorted(
                    [r for r in rows if float(r.get("used_qty") or 0) > 0],
                    key=lambda r: float(r.get("used_qty") or 0),
                    reverse=True,
                )
                if used_rows:
                    used_desc = "\n".join(
                        f"- {r.get('ingredient_name')} ({format_qty(float(r.get('used_qty') or 0))} {r.get('base_unit')})"
                        for r in used_rows[:5]
                    )
                    parts.append(
                        f"**Tidak ada catatan bahan rusak (waste) pada periode ini.** Pemakaian bahan tertinggi tercatat:\n{used_desc}"
                    )
                else:
                    parts.append("Belum ada catatan pemakaian atau bahan rusak (waste) pada periode ini.")
            if any(bool(r.get("has_missing_unit_cost")) for r in rows):
                parts.append(
                    "Catatan: sebagian bahan belum memiliki harga acuan sehingga nilai kerugian atau pemakaian Rupiah bersifat parsial."
                )
        if "sql_menu_sales" in domain:
            top_menus = [
                f"- **{r.get('menu_name')}**: {int(r.get('total_portions') or 0)} porsi"
                for r in rows[:5]
                if r.get("menu_name")
            ]
            if top_menus:
                parts.append("**Menu terlaris tercatat:**\n" + "\n".join(top_menus))
        if len(parts) == before_count:
            generic = _format_generic_sql_rows(domain, rows)
            if generic:
                parts.append(generic)

    if ml_ctx:
        budget = ml_ctx.get("budget_summary") or {}
        buy_items = [it for it in (ml_ctx.get("items") or []) if float(it.get("recommended_buy_qty") or 0) > 0]
        target_label = format_id_date_value(ml_ctx.get("target_date"), include_day=True)
        date_phrase = f" untuk {target_label}" if target_label else ""
        if buy_items:
            listed = "\n".join(
                f"- {it.get('ingredient_name')}: {format_qty(float(it.get('recommended_buy_qty') or 0))} {it.get('base_unit')}"
                + (
                    f" (**{format_rp(float(it.get('estimated_subtotal')))}**)"
                    if it.get("price_available") and it.get("estimated_subtotal") is not None
                    else " (Harga belum tersedia)"
                )
                for it in buy_items[:5]
            )
            partial_note = " (estimasi parsial karena sebagian harga acuan belum tersedia)" if budget.get("has_unpriced_items") else ""
            parts.append(
                f"**Saran belanja{date_phrase} memuat {budget.get('total_items_to_buy', len(buy_items))} bahan** "
                f"dengan estimasi total **{format_rp(float(budget.get('total_estimated_budget') or 0))}**{partial_note}:\n{listed}"
            )
        elif ml_ctx.get("items"):
            parts.append(
                "**Belum ada item yang perlu dibeli.** Berdasarkan prediksi belanja saat ini, stok seluruh bahan baku yang dipantau masih mencukupi (estimasi anggaran Rp0)."
            )
        if ml_ctx.get("is_stale"):
            parts.append("Catatan: stok berubah sejak prediksi belanja terakhir dihitung.")

    if rag_chunks:
        top_chunk = rag_chunks[0]
        parts.append(f"**Panduan {top_chunk.get('title')}:**\n{top_chunk.get('content')}")

    if data_status == "sparse":
        parts.append("Catatan: data pada periode ini masih terbatas (kurang dari 3 hari aktif).")

    if not parts:
        return "Belum ditemukan data atau panduan yang cukup untuk menjawab pertanyaan tersebut."
    return _clean_presentation_artifacts("\n\n".join(parts))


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

    history_turns = [h.model_dump() for h in req.history]
    plan, router_model = route_user_intent(
        req.message,
        settings,
        history=history_turns,
        llm_caller=caller,
    )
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
        rag_query = (plan.sub_question or "").strip() or req.message
        rag_future = (
            pool.submit(
                retrieve_guidebook_chunks,
                rag_query,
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
        seen_guidebook: set[str] = set()
        for c in sorted(rag_chunks, key=lambda item: float(item.get("hybrid_score") or 0.0), reverse=True):
            dedup_key = str(c.get("source_key") or c.get("title") or "").strip().lower()
            if dedup_key and dedup_key in seen_guidebook:
                continue
            if dedup_key:
                seen_guidebook.add(dedup_key)
            citations.append(
                {
                    "source": "Guidebook",
                    "source_key": c.get("source_key"),
                    "feature_area": c.get("feature_area"),
                    "title": c.get("title"),
                    "score": round(float(c.get("hybrid_score") or 0.0), 2),
                }
            )
            if sum(1 for cit in citations if cit.get("source") == "Guidebook") >= 2:
                break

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
                f"(per {format_id_date(current_wita, include_day=True)})."
            )
            reason = "no_data_in_range"
            triggered = False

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
        history=history_turns,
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

    cleaned_answer = _clean_presentation_artifacts(full_answer)

    yield ("status", {"stage": "verifying", "label": "Memverifikasi angka dan sitasi..."})

    verified_ok, failures, guardrail_reason = verify_chat_response(
        cleaned_answer,
        sql_sections=sql_sections,
        ml_ctx=ml_ctx,
        rag_chunks=rag_chunks,
        lookback_days=plan.time_window_days,
        user_message=req.message,
        today_wita=current_wita,
    )
    failure_rules = [str(f).split(":", 1)[0] for f in failures[:5]]
    if not verified_ok:
        logger.warning(
            "Chat Layer 4 guardrail triggered: reason=%s rules=%s",
            guardrail_reason,
            failure_rules,
        )

    corrected_answer: str | None = None
    if not verified_ok and source_label == "ai_model":
        corrected_answer = build_deterministic_chat_answer(
            sql_sections=sql_sections,
            ml_ctx=ml_ctx,
            rag_chunks=rag_chunks,
            data_status=sql_result["data_status"],
        )
    elif cleaned_answer != full_answer:
        corrected_answer = cleaned_answer

    display_summary = _build_display_summary(sql_sections, ml_ctx)

    yield (
        "verification",
        {
            "verified": verified_ok,
            "guardrail_triggered": not verified_ok,
            "guardrail_reason": guardrail_reason if not verified_ok else None,
            "guardrail_failures": failure_rules if not verified_ok else [],
            "data_status": sql_result["data_status"],
            "sources_used": sources_used,
            "citations": citations,
            "display_summary": display_summary,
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
