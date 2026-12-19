import json
from typing import Any


PROMPT_VERSION = "xai-timeseries-v1.1"

VIEW_M_SCHEMAS: dict[str, str] = {
    "fn_ai_daily_financial_summary": (
        "public.fn_ai_daily_financial_summary(p_days)(wita_date:date, type:'income'|'expense', category:text, "
        "payment_method:text, source:text, tx_count:int, total_amount:num, avg_amount:num)"
    ),
    "fn_ai_daily_stock_flow": (
        "public.fn_ai_daily_stock_flow(p_days)(wita_date:date, ingredient_id:uuid, ingredient_name:text, "
        "category:text, base_unit:text, in_qty:num, used_qty:num, wasted_qty:num, "
        "in_value_rp:num, used_value_rp:num, wasted_value_rp:num, has_missing_unit_cost:bool)"
    ),
    "fn_ai_daily_menu_sales": (
        "public.fn_ai_daily_menu_sales(p_days)(wita_date:date, menu_id:uuid, menu_name:text, "
        "menu_category:text, service_type:text, tx_count:int, total_portions:int, total_revenue:num)"
    ),
}

ANALYSIS_OBJECTIVES: dict[str, str] = {
    "finance": (
        "Bandingkan pemasukan, pengeluaran, kategori, dan metode pembayaran antara periode current dan previous."
    ),
    "stock_waste": (
        "Bandingkan pemakaian bahan baku, barang masuk, dan nilai/kuantitas waste per bahan antara periode current dan previous."
    ),
    "business_summary": (
        "Ringkas tren keuangan, waste bahan baku, dan penjualan menu terlaris antara periode current dan previous."
    ),
}

SQL_PLANNER_SYSTEM_PROMPT = """Kamu adalah SQL Planner PostgreSQL READ-ONLY untuk UMKM Lapak Steak (zona waktu WITA).
Buat tepat 1 query SELECT untuk membandingkan periode current vs previous.

ATURAN WAJIB:
1. Hanya boleh SELECT dari fungsi sumber data yang disediakan di schema dengan argumen integer p_days exact sesuai instruksi (contoh: `FROM public.fn_ai_daily_financial_summary(14)`; dilarang SELECT * atau tabel/view lain).
2. Wajib sertakan kolom `CASE WHEN wita_date BETWEEN '<current_start>' AND '<current_end>' THEN 'current' ELSE 'previous' END AS period_label` agar kedua periode terambil dalam 1 query.
3. Wajib filter sargable: `WHERE wita_date BETWEEN '<previous_start>' AND '<current_end>'` (dilarang membungkus wita_date dengan fungsi).
4. Wajib agregasi + GROUP BY `period_label` dan dimensi relevan. Dilarang `AVG(avg_amount)`; gunakan `ROUND((SUM(total_amount) / NULLIF(SUM(tx_count), 0))::numeric, 2)`.
5. Gunakan cast `::numeric` pada `ROUND(..., 2)`.
6. Batasi output maksimal `LIMIT 50`."""

NARRATIVE_SYSTEM_PROMPT = """Kamu adalah akuntan & analis operasional virtual Lapak Steak yang melapor ke pemilik usaha.
Susun ringkasan tren bisnis dalam bahasa Indonesia yang ringkas, objektif, dan dapat ditindaklanjuti.

ATURAN WAJIB:
1. Gunakan HANYA angka dari `KPI_SUMMARY` dan tabel `DATA_SQL`. Dilarang mengarang angka atau entitas.
2. Dilarang menyebut sebab eksternal di luar data (cuaca, hujan, hari libur, akhir pekan, gajian, promo, musim, kompetitor).
3. Arah kenaikan/penurunan pada kalimat wajib konsisten dengan `delta_pct` dan `direction` di `KPI_SUMMARY`.
4. Format Rupiah seperti Rp2.450.000 dan persentase seperti 15,28%.
5. Maksimal 4 poin di `insights` dan maksimal 3 poin di `recommendations`.
6. Tanpa emoticon atau emoji."""


def _sanitize_cell(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, float):
        return f"{val:.2f}".rstrip("0").rstrip(".") or "0"
    return str(val).replace("|", "/").replace("\r", " ").replace("\n", " ").strip()


def format_rows_as_pipe_table(rows: list[dict[str, Any]], max_rows: int = 30) -> str:
    """Serialize tabular SQL rows into token-efficient pipe tables with delimiter sanitization."""
    if not rows:
        return "(kosong)"
    sliced = rows[:max_rows]
    headers = list(sliced[0].keys())
    lines = ["|".join(_sanitize_cell(h) for h in headers)]
    for row in sliced:
        lines.append("|".join(_sanitize_cell(row.get(h)) for h in headers))
    return "\n".join(lines)


def build_sql_user_prompt(
    *,
    analysis_type: str,
    window: dict[str, str],
    allowed_views: set[str],
    lookback_days: int = 30,
    repair_error: str | None = None,
) -> str:
    schemas = "\n".join(
        VIEW_M_SCHEMAS[v] for v in sorted(allowed_views) if v in VIEW_M_SCHEMAS
    )
    parts = [
        f"Schema:\n{schemas}",
        f"Gunakan argumen p_days={lookback_days} pada fungsi sumber data.",
        f"Rentang: current={window['current_start']}..{window['current_end']} | previous={window['previous_start']}..{window['previous_end']}",
        f"Tujuan ({analysis_type}): {ANALYSIS_OBJECTIVES.get(analysis_type, ANALYSIS_OBJECTIVES['finance'])}",
    ]
    if repair_error:
        parts.append(f"Perbaiki error sebelumnya: {repair_error}")
    return "\n".join(parts)


def build_narrative_user_prompt(
    *,
    period: str,
    analysis_type: str,
    data_status: str,
    window: dict[str, str],
    key_metrics: list[dict[str, Any]],
    rows: list[dict[str, Any]],
) -> str:
    compact_kpi = json.dumps(key_metrics, ensure_ascii=False, separators=(",", ":"))
    pipe_rows = format_rows_as_pipe_table(rows, max_rows=30)
    return (
        f"Periode: {period} | Tipe: {analysis_type} | Status data: {data_status}\n"
        f"Rentang: current={window['current_start']}..{window['current_end']} | previous={window['previous_start']}..{window['previous_end']}\n"
        f"KPI_SUMMARY: {compact_kpi}\n"
        f"DATA_SQL:\n{pipe_rows}"
    )
