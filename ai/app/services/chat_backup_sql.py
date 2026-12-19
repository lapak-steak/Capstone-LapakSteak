from datetime import date, timedelta
from typing import Any


def build_chat_backup_queries(
    domains: list[str],
    *,
    anchor_date: date,
    lookback_days: int = 14,
) -> list[tuple[str, str, str, tuple[Any, ...]]]:
    """Return parameterized read-only fallback queries for the requested chat domains."""
    days = max(1, min(365, int(lookback_days)))
    half = max(1, days // 2)
    cur_start = (anchor_date - timedelta(days=half - 1)).isoformat()
    cur_end = anchor_date.isoformat()
    queries: list[tuple[str, str, str, tuple[Any, ...]]] = []

    if "sql_finance" in domains:
        queries.append(
            (
                "sql_finance",
                "fn_ai_daily_financial_summary",
                (
                    "SELECT "
                    "  CASE WHEN wita_date BETWEEN %s AND %s THEN 'current' ELSE 'previous' END AS period_label, "
                    "  type, category, payment_method, "
                    "  SUM(tx_count)::int AS total_tx, "
                    "  ROUND(SUM(total_amount)::numeric, 2) AS total_amount "
                    "FROM public.fn_ai_daily_financial_summary(%s) "
                    "GROUP BY period_label, type, category, payment_method "
                    "ORDER BY period_label DESC, total_amount DESC "
                    "LIMIT 30"
                ),
                (cur_start, cur_end, days),
            )
        )

    if "sql_menu_sales" in domains:
        queries.append(
            (
                "sql_menu_sales",
                "fn_ai_daily_menu_sales",
                (
                    "SELECT menu_name, menu_category, service_type, "
                    "  SUM(tx_count)::int AS total_tx, "
                    "  SUM(total_portions)::int AS total_portions, "
                    "  ROUND(SUM(total_revenue)::numeric, 2) AS total_revenue "
                    "FROM public.fn_ai_daily_menu_sales(%s) "
                    "GROUP BY menu_name, menu_category, service_type "
                    "ORDER BY total_portions DESC, total_revenue DESC "
                    "LIMIT 25"
                ),
                (days,),
            )
        )

    if "sql_stock_status" in domains:
        queries.append(
            (
                "sql_stock_status",
                "fn_ai_stock_status",
                (
                    "SELECT ingredient_name, category, base_unit, usable_stock, min_stock_alert, "
                    "  default_unit_cost, expiring_soon_qty, expired_unwasted_qty, "
                    "  nearest_expiry_date, stock_status "
                    "FROM public.fn_ai_stock_status() "
                    "ORDER BY CASE stock_status WHEN 'OUT_OF_STOCK' THEN 0 WHEN 'LOW' THEN 1 ELSE 2 END, "
                    "  expiring_soon_qty DESC, expired_unwasted_qty DESC, ingredient_name ASC "
                    "LIMIT 30"
                ),
                (),
            )
        )

    if "sql_stock_flow" in domains:
        queries.append(
            (
                "sql_stock_flow",
                "fn_ai_daily_stock_flow",
                (
                    "SELECT ingredient_name, base_unit, "
                    "  ROUND(SUM(in_qty)::numeric, 3) AS in_qty, "
                    "  ROUND(SUM(used_qty)::numeric, 3) AS used_qty, "
                    "  ROUND(SUM(wasted_qty)::numeric, 3) AS wasted_qty, "
                    "  ROUND(SUM(used_value_rp)::numeric, 2) AS used_value_rp, "
                    "  ROUND(SUM(wasted_value_rp)::numeric, 2) AS wasted_value_rp, "
                    "  BOOL_OR(has_missing_unit_cost) AS has_missing_unit_cost "
                    "FROM public.fn_ai_daily_stock_flow(%s) "
                    "GROUP BY ingredient_name, base_unit "
                    "ORDER BY wasted_value_rp DESC, used_value_rp DESC "
                    "LIMIT 25"
                ),
                (days,),
            )
        )

    return queries
