import sqlglot
from sqlglot import exp


ALLOWED_VIEW_COLUMNS: dict[str, set[str]] = {
    "fn_ai_daily_financial_summary": {
        "wita_date",
        "type",
        "category",
        "payment_method",
        "source",
        "tx_count",
        "total_amount",
        "avg_amount",
    },
    "fn_ai_daily_stock_flow": {
        "wita_date",
        "ingredient_id",
        "ingredient_name",
        "category",
        "base_unit",
        "in_qty",
        "used_qty",
        "wasted_qty",
        "in_value_rp",
        "used_value_rp",
        "wasted_value_rp",
        "has_missing_unit_cost",
    },
    "fn_ai_daily_menu_sales": {
        "wita_date",
        "menu_id",
        "menu_name",
        "menu_category",
        "service_type",
        "tx_count",
        "total_portions",
        "total_revenue",
    },
    "fn_ai_stock_status": {
        "ingredient_id",
        "ingredient_name",
        "category",
        "base_unit",
        "usable_stock",
        "min_stock_alert",
        "default_unit_cost",
        "expiring_soon_qty",
        "expired_unwasted_qty",
        "nearest_expiry_date",
        "stock_status",
    },
}

ZERO_ARG_FUNCTIONS: set[str] = {"fn_ai_stock_status"}

VIEW_SCOPE_BY_ANALYSIS: dict[str, set[str]] = {
    "finance": {"fn_ai_daily_financial_summary"},
    "stock_waste": {"fn_ai_daily_stock_flow"},
    "business_summary": {
        "fn_ai_daily_financial_summary",
        "fn_ai_daily_stock_flow",
        "fn_ai_daily_menu_sales",
    },
    "chat_finance": {"fn_ai_daily_financial_summary", "fn_ai_daily_menu_sales"},
    "chat_stock": {"fn_ai_stock_status", "fn_ai_daily_stock_flow"},
    "chat_all": {
        "fn_ai_daily_financial_summary",
        "fn_ai_daily_menu_sales",
        "fn_ai_stock_status",
        "fn_ai_daily_stock_flow",
    },
}

DEFAULT_ALLOWED_VIEWS: set[str] = set(ALLOWED_VIEW_COLUMNS.keys())

FORBIDDEN_NODES = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Drop,
    exp.Alter,
    exp.Create,
    exp.Command,
    exp.Grant,
    exp.Copy,
    exp.TruncateTable,
    exp.Merge,
    exp.Set,
    exp.Transaction,
)

FORBIDDEN_FUNCS = {
    "pg_sleep",
    "pg_read_file",
    "pg_read_binary_file",
    "pg_ls_dir",
    "lo_import",
    "lo_export",
    "dblink",
    "dblink_exec",
    "current_setting",
    "set_config",
    "pg_terminate_backend",
    "pg_cancel_backend",
    "inet_client_addr",
    "version",
}


def validate_and_prepare_sql(
    raw_sql: str,
    *,
    allowed_views: set[str] | None = None,
    max_limit: int = 200,
    min_days: int = 1,
    max_days: int = 365,
) -> tuple[bool, str, str]:
    """Validate SQL AST against read-only fn_ai_daily_* allowlist rules and enforce LIMIT."""
    sql_text = (raw_sql or "").strip()
    if not sql_text:
        return False, "", "SQL kosong"

    views_scope = {v.lower() for v in (allowed_views or DEFAULT_ALLOWED_VIEWS)}

    try:
        stmts = [s for s in sqlglot.parse(sql_text, read="postgres") if s is not None]
    except Exception as exc:
        return False, "", f"Parse error: {exc}"

    if len(stmts) != 1 or not isinstance(stmts[0], exp.Select):
        return False, "", "Harus tepat 1 statement SELECT"

    tree = stmts[0]
    ctes = {c.alias_or_name.lower() for c in tree.find_all(exp.CTE) if c.alias_or_name}
    select_aliases = {a.alias.lower() for a in tree.find_all(exp.Alias) if a.alias}

    referenced_views: set[str] = set()
    alias_to_view: dict[str, str] = {}

    for node in tree.walk():
        if isinstance(node, FORBIDDEN_NODES):
            return False, "", f"Operasi terlarang: {type(node).__name__}"

        fn = (
            node.name.lower()
            if isinstance(node, exp.Anonymous)
            else (node.sql_name().lower() if isinstance(node, exp.Func) else "")
        )
        if fn in FORBIDDEN_FUNCS:
            return False, "", f"Fungsi terlarang: {fn}"

        if fn in ALLOWED_VIEW_COLUMNS and not isinstance(node.parent, exp.Table):
            return False, "", f"Fungsi {fn} hanya boleh dipanggil pada klausa FROM"

        if isinstance(node, exp.Star) and not isinstance(node.parent, exp.Count):
            return False, "", "Dilarang SELECT * atau t.*; pilih kolom eksplisit"

        if isinstance(node, exp.Table):
            schema_name = (node.db or "").lower()
            if isinstance(node.this, (exp.Anonymous, exp.Func)):
                source_name = (
                    node.this.name
                    if isinstance(node.this, exp.Anonymous)
                    else node.this.sql_name()
                ).lower()
                if schema_name and schema_name != "public":
                    return False, "", f"Schema di luar allowlist: {node.db}"
                if source_name not in views_scope:
                    return False, "", f"Fungsi di luar allowlist: {source_name}"

                args = list(node.this.expressions or [])
                if source_name in ZERO_ARG_FUNCTIONS:
                    if len(args) != 0:
                        return False, "", f"Fungsi {source_name} tidak menerima argumen"
                else:
                    if len(args) != 1 or not isinstance(args[0], exp.Literal) or not args[0].is_int:
                        return False, "", f"Argumen {source_name} harus tepat 1 literal integer"
                    days_arg = int(args[0].this)
                    if days_arg < min_days or days_arg > max_days:
                        return False, "", f"Argumen hari {source_name} harus antara {min_days} dan {max_days}"

                referenced_views.add(source_name)
                alias_to_view[source_name] = source_name
                if node.alias:
                    alias_to_view[node.alias.lower()] = source_name
                continue

            if schema_name and schema_name != "public":
                return False, "", f"Schema di luar allowlist: {node.db}"
            tbl_name = node.name.lower()
            if schema_name or tbl_name not in ctes:
                return False, "", f"Tabel di luar allowlist: {node.name}"

    if not referenced_views:
        return False, "", "Query harus merujuk minimal 1 fungsi data yang diizinkan"

    allowed_cols_union: set[str] = set()
    for view_name in referenced_views:
        allowed_cols_union |= ALLOWED_VIEW_COLUMNS.get(view_name, set())

    for col in tree.find_all(exp.Column):
        col_name = col.name.lower()
        if not col_name:
            continue
        if col.table:
            tbl_ref = col.table.lower()
            if tbl_ref in ctes:
                continue
            target_view = alias_to_view.get(tbl_ref)
            if not target_view:
                return False, "", f"Referensi tabel tidak dikenal: {col.table}"
            if col_name not in ALLOWED_VIEW_COLUMNS.get(target_view, set()):
                return False, "", f"Kolom tidak valid pada {target_view}: {col.name}"
        elif col_name not in allowed_cols_union and col_name not in select_aliases:
            return False, "", f"Kolom di luar allowlist: {col.name}"

    lim = tree.args.get("limit")
    needs_limit = (
        lim is None
        or not isinstance(lim.expression, exp.Literal)
        or not lim.expression.is_int
        or int(lim.expression.this) <= 0
        or int(lim.expression.this) > max_limit
    )
    if needs_limit:
        tree = tree.limit(max_limit)

    return True, tree.sql(dialect="postgres"), "OK"
