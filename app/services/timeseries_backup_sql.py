from datetime import date
from typing import Any


PREFLIGHT_SQL_BY_ANALYSIS: dict[str, str] = {
    "finance": (
        "SELECT COUNT(DISTINCT wita_date) AS active_days "
        "FROM public.fn_ai_daily_financial_summary(%s) "
        "WHERE wita_date BETWEEN %s AND %s"
    ),
    "stock_waste": (
        "SELECT COUNT(DISTINCT wita_date) AS active_days "
        "FROM public.fn_ai_daily_stock_flow(%s) "
        "WHERE wita_date BETWEEN %s AND %s"
    ),
    "business_summary": (
        "SELECT COUNT(DISTINCT wita_date) AS active_days FROM ("
        "  SELECT wita_date FROM public.fn_ai_daily_financial_summary(%s) WHERE wita_date BETWEEN %s AND %s "
        "  UNION ALL "
        "  SELECT wita_date FROM public.fn_ai_daily_stock_flow(%s) WHERE wita_date BETWEEN %s AND %s "
        "  UNION ALL "
        "  SELECT wita_date FROM public.fn_ai_daily_menu_sales(%s) WHERE wita_date BETWEEN %s AND %s"
        ") AS active_dates"
    ),
}


def build_preflight_query(
    analysis_type: str,
    current_start: date,
    current_end: date,
    *,
    preflight_days: int = 30,
) -> tuple[str, tuple[Any, ...]]:
    cs, ce = current_start.isoformat(), current_end.isoformat()
    sql = PREFLIGHT_SQL_BY_ANALYSIS[analysis_type]
    if analysis_type == "business_summary":
        return sql, (preflight_days, cs, ce) * 3
    return sql, (preflight_days, cs, ce)


def build_backup_query(
    analysis_type: str,
    *,
    current_start: date,
    current_end: date,
    previous_start: date,
    lookback_days: int = 60,
) -> tuple[str, tuple[Any, ...]]:
    """Return parameterized PostgreSQL-safe backup query for the given analysis_type."""
    cs, ce, ps = current_start.isoformat(), current_end.isoformat(), previous_start.isoformat()

    if analysis_type == "finance":
        sql = (
            "SELECT "
            "  CASE WHEN wita_date BETWEEN %s AND %s THEN 'current' ELSE 'previous' END AS period_label, "
            "  type, category, payment_method, "
            "  SUM(tx_count)::int AS total_tx, "
            "  ROUND(SUM(total_amount)::numeric, 2) AS total_amount "
            "FROM public.fn_ai_daily_financial_summary(%s) "
            "WHERE wita_date BETWEEN %s AND %s "
            "GROUP BY period_label, type, category, payment_method "
            "ORDER BY period_label DESC, total_amount DESC "
            "LIMIT 50"
        )
        return sql, (cs, ce, lookback_days, ps, ce)

    if analysis_type == "stock_waste":
        sql = (
            "SELECT "
            "  CASE WHEN wita_date BETWEEN %s AND %s THEN 'current' ELSE 'previous' END AS period_label, "
            "  ingredient_name, base_unit, "
            "  ROUND(SUM(in_qty)::numeric, 3) AS in_qty, "
            "  ROUND(SUM(used_qty)::numeric, 3) AS used_qty, "
            "  ROUND(SUM(wasted_qty)::numeric, 3) AS wasted_qty, "
            "  ROUND(SUM(used_value_rp)::numeric, 2) AS used_value_rp, "
            "  ROUND(SUM(wasted_value_rp)::numeric, 2) AS wasted_value_rp "
            "FROM public.fn_ai_daily_stock_flow(%s) "
            "WHERE wita_date BETWEEN %s AND %s "
            "GROUP BY period_label, ingredient_name, base_unit "
            "ORDER BY period_label DESC, wasted_value_rp DESC, used_value_rp DESC "
            "LIMIT 50"
        )
        return sql, (cs, ce, lookback_days, ps, ce)

    sql = (
        "WITH combined AS ("
        "  SELECT "
        "    CASE WHEN wita_date BETWEEN %s AND %s THEN 'current' ELSE 'previous' END AS period_label, "
        "    ('finance_' || type) AS domain, "
        "    category AS item_label, "
        "    SUM(tx_count)::numeric AS qty, "
        "    ROUND(SUM(total_amount)::numeric, 2) AS value_rp "
        "  FROM public.fn_ai_daily_financial_summary(%s) "
        "  WHERE wita_date BETWEEN %s AND %s "
        "  GROUP BY period_label, domain, category "
        "  UNION ALL "
        "  SELECT "
        "    CASE WHEN wita_date BETWEEN %s AND %s THEN 'current' ELSE 'previous' END AS period_label, "
        "    'stock_waste' AS domain, "
        "    ingredient_name AS item_label, "
        "    ROUND(SUM(wasted_qty)::numeric, 3) AS qty, "
        "    ROUND(SUM(wasted_value_rp)::numeric, 2) AS value_rp "
        "  FROM public.fn_ai_daily_stock_flow(%s) "
        "  WHERE wita_date BETWEEN %s AND %s "
        "  GROUP BY period_label, ingredient_name "
        "  UNION ALL "
        "  SELECT "
        "    CASE WHEN wita_date BETWEEN %s AND %s THEN 'current' ELSE 'previous' END AS period_label, "
        "    'menu_sales' AS domain, "
        "    menu_name AS item_label, "
        "    ROUND(SUM(total_portions)::numeric, 3) AS qty, "
        "    ROUND(SUM(total_revenue)::numeric, 2) AS value_rp "
        "  FROM public.fn_ai_daily_menu_sales(%s) "
        "  WHERE wita_date BETWEEN %s AND %s "
        "  GROUP BY period_label, menu_name "
        ") "
        "SELECT period_label, domain, item_label, qty, value_rp "
        "FROM combined "
        "ORDER BY period_label DESC, domain ASC, value_rp DESC "
        "LIMIT 60"
    )
    return sql, (cs, ce, lookback_days, ps, ce) * 3
