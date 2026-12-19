import sys
from pathlib import Path

AI_ROOT = Path(__file__).resolve().parents[1]
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.guardrails.sql_ast import VIEW_SCOPE_BY_ANALYSIS, validate_and_prepare_sql  # noqa: E402


def test_allows_valid_aggregate_query_and_injects_limit():
    sql = (
        "SELECT payment_method, SUM(tx_count) AS total_tx, ROUND(SUM(total_amount)::numeric, 2) AS total_rp "
        "FROM public.fn_ai_daily_financial_summary(14) "
        "WHERE wita_date BETWEEN '2026-12-06' AND '2026-12-12' "
        "GROUP BY payment_method"
    )
    ok, safe_sql, msg = validate_and_prepare_sql(
        sql,
        allowed_views=VIEW_SCOPE_BY_ANALYSIS["finance"],
        min_days=14,
    )
    assert ok is True
    assert msg == "OK"
    assert "LIMIT 200" in safe_sql


def test_allows_count_star_with_explicit_columns_and_has_missing_unit_cost():
    sql = (
        "SELECT s.wita_date, COUNT(*) AS n, BOOL_OR(s.has_missing_unit_cost) AS missing_cost, "
        "SUM(s.wasted_value_rp) AS rp FROM public.fn_ai_daily_stock_flow(30) AS s "
        "GROUP BY s.wita_date LIMIT 10"
    )
    ok, safe_sql, _ = validate_and_prepare_sql(sql, allowed_views=VIEW_SCOPE_BY_ANALYSIS["stock_waste"])
    assert ok is True
    assert "LIMIT 10" in safe_sql


def test_blocks_select_star_and_qualified_star_and_cte_star():
    for bad_sql in [
        "SELECT * FROM public.fn_ai_daily_financial_summary(14) LIMIT 5",
        "SELECT f.* FROM public.fn_ai_daily_financial_summary(14) AS f LIMIT 5",
        "WITH c AS (SELECT * FROM public.fn_ai_daily_financial_summary(14)) SELECT wita_date FROM c LIMIT 5",
    ]:
        ok, _, reason = validate_and_prepare_sql(bad_sql)
        assert ok is False
        assert "Dilarang SELECT *" in reason


def test_blocks_dml_ddl_stacked_and_union_top_level():
    for bad_sql in [
        "DROP TABLE fn_ai_daily_financial_summary",
        "DELETE FROM financial_records WHERE 1=1",
        "INSERT INTO financial_records (wita_date) VALUES ('2026-12-01')",
        "UPDATE financial_records SET amount = 0",
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary(14) LIMIT 1; DROP TABLE users;",
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary(14) UNION SELECT email FROM users",
        "WITH d AS (DELETE FROM financial_records RETURNING id) SELECT id FROM d",
    ]:
        ok, _, _ = validate_and_prepare_sql(bad_sql)
        assert ok is False


def test_blocks_revoked_views_raw_tables_bad_schemas_and_functions():
    for bad_sql in [
        "SELECT id, email FROM users LIMIT 5",
        "SELECT wita_date FROM v_daily_financial_summary LIMIT 5",
        "SELECT wita_date FROM public.v_daily_stock_flow LIMIT 5",
        "SELECT wita_date FROM public_other.fn_ai_daily_financial_summary(14) LIMIT 5",
        "SELECT wita_date FROM public.fn_ai_daily_stock_flow(14) LIMIT 5",  # blocked under finance scope
        "SELECT pg_sleep(5), wita_date FROM public.fn_ai_daily_financial_summary(14) LIMIT 1",
        "SELECT current_setting('is_superuser') FROM public.fn_ai_daily_financial_summary(14) LIMIT 1",
        "SELECT pg_read_file('/etc/passwd') FROM public.fn_ai_daily_financial_summary(14) LIMIT 1",
        "SELECT fn_ai_daily_financial_summary(14) FROM public.fn_ai_daily_financial_summary(14) LIMIT 1",
    ]:
        ok, _, _ = validate_and_prepare_sql(bad_sql, allowed_views=VIEW_SCOPE_BY_ANALYSIS["finance"])
        assert ok is False


def test_blocks_invalid_function_days_arguments():
    for bad_sql in [
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary() LIMIT 5",
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary('14') LIMIT 5",
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary(-5) LIMIT 5",
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary(0) LIMIT 5",
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary(366) LIMIT 5",
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary(14, 1) LIMIT 5",
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary(pg_sleep(1)) LIMIT 5",
        "SELECT wita_date FROM public.fn_ai_daily_financial_summary(30) LIMIT 5",  # below min_days=60
    ]:
        ok, _, _ = validate_and_prepare_sql(
            bad_sql,
            allowed_views=VIEW_SCOPE_BY_ANALYSIS["finance"],
            min_days=60,
        )
        assert ok is False


def test_blocks_hallucinated_columns_and_clamps_bad_limits():
    ok_col, _, reason_col = validate_and_prepare_sql(
        "SELECT created_at, SUM(amount) AS rp FROM public.fn_ai_daily_financial_summary(14) GROUP BY created_at LIMIT 10",
        allowed_views=VIEW_SCOPE_BY_ANALYSIS["finance"],
    )
    assert ok_col is False
    assert "Kolom" in reason_col

    ok_lim, safe_lim, _ = validate_and_prepare_sql(
        "SELECT wita_date, SUM(total_amount) AS rp FROM public.fn_ai_daily_financial_summary(14) GROUP BY wita_date LIMIT 9999",
        allowed_views=VIEW_SCOPE_BY_ANALYSIS["finance"],
    )
    assert ok_lim is True
    assert "LIMIT 200" in safe_lim

    ok_zero, safe_zero, _ = validate_and_prepare_sql(
        "SELECT wita_date, SUM(total_amount) AS rp FROM public.fn_ai_daily_financial_summary(14) GROUP BY wita_date LIMIT 0",
        allowed_views=VIEW_SCOPE_BY_ANALYSIS["finance"],
    )
    assert ok_zero is True
    assert "LIMIT 200" in safe_zero


def test_allows_zero_arg_stock_status_and_blocks_bad_args_or_columns():
    ok, safe_sql, msg = validate_and_prepare_sql(
        "SELECT ingredient_name, usable_stock, expiring_soon_qty, stock_status "
        "FROM public.fn_ai_stock_status() WHERE stock_status IN ('OUT_OF_STOCK', 'LOW') LIMIT 25",
        allowed_views=VIEW_SCOPE_BY_ANALYSIS["chat_stock"],
        max_limit=100,
    )
    assert ok is True
    assert msg == "OK"
    assert "fn_ai_stock_status()" in safe_sql.lower()

    ok_arg, _, reason_arg = validate_and_prepare_sql(
        "SELECT ingredient_name FROM public.fn_ai_stock_status(14) LIMIT 10",
        allowed_views=VIEW_SCOPE_BY_ANALYSIS["chat_stock"],
    )
    assert ok_arg is False
    assert "tidak menerima argumen" in reason_arg

    ok_col, _, _ = validate_and_prepare_sql(
        "SELECT secret_col FROM public.fn_ai_stock_status() LIMIT 10",
        allowed_views=VIEW_SCOPE_BY_ANALYSIS["chat_stock"],
    )
    assert ok_col is False
