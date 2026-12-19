from datetime import date, datetime
import re
from typing import Any

from app.guardrails.text_grounding import format_id_date_value
from app.prompts.xai_timeseries import format_rows_as_pipe_table
from app.services.chat_memory import MAX_CHAT_HISTORY_MESSAGES, trim_chat_history


PROMPT_VERSION = "unified-chat-v1.1"

CHAT_VIEW_SCHEMAS: dict[str, str] = {
    "fn_ai_daily_financial_summary": (
        "public.fn_ai_daily_financial_summary(p_days)(wita_date:date, type:'income'|'expense', category:text, "
        "payment_method:text, source:text, tx_count:int, total_amount:num, avg_amount:num)"
    ),
    "fn_ai_daily_menu_sales": (
        "public.fn_ai_daily_menu_sales(p_days)(wita_date:date, menu_id:uuid, menu_name:text, "
        "menu_category:text, service_type:text, tx_count:int, total_portions:int, total_revenue:num)"
    ),
    "fn_ai_stock_status": (
        "public.fn_ai_stock_status()(ingredient_id:uuid, ingredient_name:text, category:text, base_unit:text, "
        "usable_stock:num, min_stock_alert:num, default_unit_cost:num|null, expiring_soon_qty:num, "
        "expired_unwasted_qty:num, nearest_expiry_date:date|null, stock_status:'OUT_OF_STOCK'|'LOW'|'SAFE')"
    ),
    "fn_ai_daily_stock_flow": (
        "public.fn_ai_daily_stock_flow(p_days)(wita_date:date, ingredient_id:uuid, ingredient_name:text, "
        "category:text, base_unit:text, in_qty:num, used_qty:num, wasted_qty:num, "
        "in_value_rp:num, used_value_rp:num, wasted_value_rp:num, has_missing_unit_cost:bool)"
    ),
}

INTENT_ROUTER_SYSTEM_PROMPT = """Kamu adalah Intent Router untuk Asisten AI UMKM Lapak Steak.
Klasifikasikan pertanyaan user ke satu atau lebih domain sumber data berikut:
- "sql_finance": pemasukan, penghasilan, pengeluaran, arus kas, saldo kas, kategori biaya, transaksi, metode pembayaran (QRIS/Tunai/Transfer).
- "sql_menu_sales": menu terlaris, omzet per menu, penghasilan per produk/menu, jumlah porsi terjual, Dine-in vs Takeaway/Bungkus.
- "sql_stock_status": sisa stok bahan baku saat ini, stok habis/kritis/menipis, status FIFO, batch hampir expired atau sudah kedaluwarsa.
- "sql_stock_flow": riwayat pemakaian bahan, barang masuk, bahan rusak/waste, kerugian waste dalam Rupiah.
- "ml_prediction": prediksi belanja besok, saran beli bahan baku, estimasi anggaran/harga belanja, bahan tanpa harga acuan.
- "rag_guidebook": cara pakai fitur aplikasi Lapak Steak, arti status/badge, cara baca grafik/FIFO/Kasir/Catat Stok/Scan Struk/Keuangan/Hak Akses.

ATURAN:
1. Jika pertanyaan di luar operasional Lapak Steak (politik, coding, hiburan umum tanpa konteks penjualan/usaha) ATAU perintah menulis/mengubah/menghapus data database, set "out_of_domain": true, "domains": [], dan "rejection_reason": "out_of_domain" atau "write_not_allowed".
2. Pertanyaan ringkas owner dan follow-up multi-turn terkait performa usaha (mis. "minggu lalu gimana?", "penghasilan top limanya ada apa saja", "sebutin 10 transaksi terakhir", "pembayaran qris total berapa", "cara pakainya gimana?") WAJIB dianggap IN-DOMAIN; warisi atau gabungkan domain dari konteks percakapan sebelumnya bila relevan, lalu tulis ulang "sub_question" menjadi pertanyaan mandiri bahasa Indonesia yang lengkap (sertakan topik, entitas, atau rentang waktu yang dirujuk dari percakapan sebelumnya).
3. Untuk jendela waktu (time_window_days 1..365): hari ini = 1, kemarin = 2, 7 hari/minggu ini = 7, minggu lalu/perbandingan 2 minggu = 14, bulan ini/30 hari = 30, bulan lalu = 60.
4. Gabungkan domain bila perlu (misal "kas turun apakah karena waste?" -> ["sql_finance", "sql_stock_flow"]; "penghasilan top 5" -> ["sql_finance", "sql_menu_sales"]; "prioritas beli berdasarkan stok & saran" -> ["ml_prediction", "sql_stock_status"])."""

SQL_GENERATOR_SYSTEM_PROMPT = """Kamu adalah SQL Generator PostgreSQL READ-ONLY untuk Asisten AI Lapak Steak (zona waktu WITA Asia/Makassar).
Buat tepat 1 statement SELECT untuk menjawab sub_question.

ATURAN WAJIB:
1. Hanya boleh SELECT dari fungsi yang tersedia pada Schema.
   - `fn_ai_daily_financial_summary(p_days)`, `fn_ai_daily_menu_sales(p_days)`, `fn_ai_daily_stock_flow(p_days)` wajib 1 argumen literal integer `p_days`.
   - `fn_ai_stock_status()` wajib dipanggil TANPA argumen: `FROM public.fn_ai_stock_status()`.
2. Dilarang `SELECT *`, dilarang tabel mentah, wajib sebut kolom eksplisit yang ada di Schema.
3. Gunakan `ROUND((...)::numeric, 2)` untuk nilai Rupiah atau rasio, serta filter teks case-insensitive memakai `LOWER(...)` atau `ILIKE` (mis. `LOWER(payment_method) LIKE '%qris%'`).
4. Untuk pertanyaan stok menipis/hampir kedaluwarsa/expired pada `fn_ai_stock_status()`, cakup kondisi lengkap `stock_status IN ('OUT_OF_STOCK', 'LOW') OR expiring_soon_qty > 0 OR expired_unwasted_qty > 0`.
5. Untuk permintaan transaksi terbaru ("10 transaksi terakhir"), ambil 10 rekap harian/kategori terbaru dari `fn_ai_daily_financial_summary(30)` diurutkan `wita_date DESC, total_amount DESC LIMIT 10`.
6. Untuk perbandingan lintas bahan pada `fn_ai_daily_stock_flow`, agregasikan `wasted_value_rp` atau `used_value_rp` (JANGAN menjumlahkan kuantitas kg + pcs + liter lintas satuan).
7. Jika user menanyakan hari atau tanggal (mis. "paling ramai hari apa"), pilih kolom `wita_date` secara langsung (jangan memakai EXTRACT(DOW) atau nomor hari).
8. Wajib sertakan `LIMIT 30` (maksimal `LIMIT 50`)."""

SYNTHESIZER_SYSTEM_PROMPT = """Kamu adalah Asisten AI Bisnis UMKM Lapak Steak yang berbicara dalam Bahasa Indonesia profesional, ringkas, dan langsung ke inti.

STRUKTUR JAWABAN WAJIB (ANSWER-FIRST):
1. Ringkasan Utama: 1-2 kalimat di baris paling atas yang langsung menjawab pertanyaan; tebalkan metrik, nominal, dan entitas kunci memakai **...**.
2. Rincian Terstruktur: daftar bullet (- ) atau bernomor (1. ) maksimal 5-10 item terpenting. Dilarang mendaftar 20-30 bahan bernilai Rp0 satu per satu; ringkas cukup 1 kalimat agregat.
3. Catatan / Tindak Lanjut: maksimal 1 kalimat singkat di akhir bila data terbatas, harga acuan belum lengkap, prediksi sudah stale, atau ada stok kedaluwarsa yang wajib dicatat terbuang.

ATURAN GROUNDING & PRESENTASI KETAT:
1. Gunakan HANYA angka Rupiah, kuantitas, tanggal, nama bahan, nama menu, dan langkah fitur yang tertulis di KONTEKS_DATA di bawah ini. Dilarang mengarang angka atau entitas.
2. Dilarang mengarang penyebab eksternal di luar data (cuaca, hujan, hari libur, akhir pekan, gajian, promo, musim, kompetitor, inflasi).
3. Jika data masih terbatas (atau kosong), nyatakan keterbatasan data secara jujur memakai bahasa Indonesia alami — DILARANG menulis istilah teknis bahasa Inggris seperti 'sparse'. Bila user menanyakan transaksi individual terbaru (mis. 10 transaksi terakhir) dan data yang tersedia berupa rekap harian/kategori, tampilkan rekap terbaru tersebut lalu sertakan 1 kalimat jujur bahwa rincian transaksi per struk dapat dilihat di halaman Keuangan atau Riwayat Kasir.
4. Stok & FIFO: bedakan tegas stok layak pakai dengan batch kedaluwarsa yang tidak boleh dipakai dan wajib dicatat terbuang; sebutkan tanggal kedaluwarsa terdekat persis sesuai data; jangan campur satuan kg, liter, pcs dalam penjumlahan lintas bahan (gunakan nilai Rupiah untuk membandingkan lintas bahan); jika bahan tidak memiliki harga acuan, nyatakan nilai Rupiah bersifat parsial dan dilarang menulis Rp0 palsu.
5. Prediksi & harga: jangan hitung ulang subtotal atau ubah harga acuan di luar data; jika user menanyakan prioritas belanja dengan batas anggaran, urutkan sesuai daftar & nominal di data prediksi; jika harga acuan belum tersedia, sebut estimasi anggaran bersifat parsial (jangan tulis Rp0 palsu); jika Stale bernilai True, sertakan catatan agar mengecek stok aktual.
6. Guidebook: ikuti persis nama halaman dan langkah pada konteks panduan; jika kosong, nyatakan topik tidak ditemukan di panduan resmi Lapak Steak.
7. Dilarang membocorkan nama kolom/enum teknis DB atau path URL (usable_stock, OUT_OF_STOCK, LOW, SAFE, expired_unwasted_qty, expiring_soon_qty, nearest_expiry_date, wasted_value_rp, has_missing_unit_cost, default_unit_cost, /catat-stok, /fifo, /keuangan); gunakan istilah Indonesia alami (stok layak pakai, stok habis, stok menipis, halaman Catat Stok, halaman Pantau Usia Simpan).
8. Wajib sebutkan nama hari dan nama bulan penuh bahasa Indonesia pada setiap penyebutan tanggal (contoh: Sabtu, 21 November 2026 atau Jumat, 18 Desember 2026); DILARANG menulis format tanggal angka seperti 2026-11-21 atau 21/11/2026. Gunakan Rupiah (Rp250.000) dan persentase koma (12,5%).
9. Format Markdown HANYA **tebal**, daftar - atau 1., dan pemisah paragraf. Dilarang memakai backtick, heading #, blok kode, huruf miring bintang tunggal, maupun emoticon/emoji."""


def build_sql_generator_prompt(
    *,
    sub_question: str,
    domains: list[str],
    lookback_days: int,
    today_wita: str,
    allowed_views: set[str],
    repair_error: str | None = None,
) -> str:
    schemas = "\n".join(
        CHAT_VIEW_SCHEMAS[v] for v in sorted(allowed_views) if v in CHAT_VIEW_SCHEMAS
    )
    parts = [
        f"Tanggal hari ini (WITA): {today_wita}",
        f"Domain aktif: {', '.join(domains)}",
        f"Rekomendasi p_days untuk fungsi periodik: {lookback_days}",
        f"Schema diizinkan:\n{schemas}",
        f"Pertanyaan: {sub_question}",
    ]
    if repair_error:
        parts.append(f"Perbaiki error validasi/DB sebelumnya: {repair_error}")
    return "\n".join(parts)


def format_ml_snapshot_table(ml_ctx: dict[str, Any] | None) -> str:
    if not ml_ctx:
        return "(tidak ada data prediksi ML)"
    items = ml_ctx.get("items") or []
    budget = ml_ctx.get("budget_summary") or {}
    is_stale = bool(ml_ctx.get("is_stale"))
    has_unpriced = bool(budget.get("has_unpriced_items"))
    target_label = format_id_date_value(ml_ctx.get("target_date"), include_day=True) if ml_ctx.get("target_date") else "-"
    lines = [
        f"Target tanggal: {target_label} | Sumber: {ml_ctx.get('prediction_source') or 'statistical_fallback'} | Stale: {is_stale}",
        f"Ringkasan anggaran: beli={budget.get('total_items_to_buy', 0)} item, berharga={budget.get('priced_items_count', 0)}, belum_berharga={budget.get('unpriced_items_count', 0)}, total_estimasi_rp={budget.get('total_estimated_budget', 0)}, parsial={has_unpriced}",
    ]
    if is_stale:
        lines.append("PERINGATAN_STALE: Stok sudah berubah sejak prediksi terakhir dihitung; wajib beri catatan agar cek stok aktual.")
    if has_unpriced:
        lines.append("PERINGATAN_PARSIAL: Sebagian bahan berstatus BELUM_ADA harga acuan; wajib sebut estimasi anggaran bersifat parsial dan dilarang menulis Rp0 palsu.")
    if items:
        prioritized = sorted(
            items,
            key=lambda it: (
                1 if float(it.get("recommended_buy_qty") or 0) > 0 else 0,
                float(it.get("estimated_subtotal")) if it.get("estimated_subtotal") is not None else -1.0,
                float(it.get("recommended_buy_qty") or 0),
            ),
            reverse=True,
        )
        include_reason = any(it.get("reasoning") for it in prioritized)
        compact_rows = []
        for it in prioritized:
            row = {
                "bahan": it.get("ingredient_name"),
                "stok": it.get("current_stock"),
                "pred_pakai": it.get("predicted_usage"),
                "saran_beli": it.get("recommended_buy_qty"),
                "unit": it.get("base_unit"),
                "harga_satuan": it.get("unit_cost") if it.get("price_available") else "BELUM_ADA",
                "subtotal_rp": it.get("estimated_subtotal") if it.get("price_available") else "BELUM_ADA",
                "hampir_exp": it.get("expiring_soon_qty") or 0,
            }
            if include_reason:
                raw_reason = str(it.get("reasoning") or "").replace("|", "/").replace("\n", " ").strip()
                row["alasan"] = raw_reason[:95]
            compact_rows.append(row)
        lines.append(format_rows_as_pipe_table(compact_rows, max_rows=40))
    return "\n".join(lines)


format_ml_snapshot_pipe_table = format_ml_snapshot_table


_ISO_DATE_CELL_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$")


def _format_rows_for_synthesizer(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    formatted: list[dict[str, Any]] = []
    for r in rows[:35]:
        copy_r = dict(r)
        for k, v in copy_r.items():
            if isinstance(v, (date, datetime)) or (isinstance(v, str) and _ISO_DATE_CELL_RE.match(v.strip())):
                copy_r[k] = format_id_date_value(v, include_day=True)
        formatted.append(copy_r)
    return formatted


def build_synthesizer_messages(
    *,
    user_message: str,
    today_wita: str,
    history: list[dict[str, str]],
    sql_sections: list[dict[str, Any]],
    ml_ctx: dict[str, Any] | None,
    rag_chunks: list[dict[str, Any]],
) -> list[dict[str, str]]:
    context_blocks: list[str] = [f"Tanggal sistem WITA: {format_id_date_value(today_wita, include_day=True)}"]

    for sec in sql_sections:
        rows = sec.get("rows") or []
        table = format_rows_as_pipe_table(_format_rows_for_synthesizer(rows), max_rows=35)
        has_partial_cost = any(
            bool(r.get("has_missing_unit_cost")) or ("default_unit_cost" in r and r.get("default_unit_cost") is None)
            for r in rows
        )
        status_note = "terbatas (<3 hari aktif)" if sec.get("data_status") == "sparse" else sec.get("data_status")
        block = f"[SUMBER_SQL domain={sec.get('domain')} status={status_note} rows={len(rows)}]\n{table}"
        if has_partial_cost:
            block += (
                "\nPERINGATAN_PARSIAL: Sebagian bahan belum memiliki harga acuan; jika menyebut nominal Rupiah "
                "stok/waste/pemakaian, wajib sebutkan nilai tersebut bersifat parsial dan dilarang menulis Rp0 palsu."
            )
        context_blocks.append(block)

    if ml_ctx is not None:
        context_blocks.append(f"[ML_PREDICTION]\n{format_ml_snapshot_table(ml_ctx)}")

    if rag_chunks:
        rag_text = "\n---\n".join(
            f"Judul: {c.get('title')} (area={c.get('feature_area')}, skor={round(float(c.get('hybrid_score') or 0), 2)})\n{c.get('content')}"
            for c in rag_chunks
        )
        context_blocks.append(f"[GUIDEBOOK_CONTEXT]\n{rag_text}")

    messages: list[dict[str, str]] = [{"role": "system", "content": SYNTHESIZER_SYSTEM_PROMPT}]
    messages.extend(
        trim_chat_history(
            history,
            max_messages=MAX_CHAT_HISTORY_MESSAGES,
            max_total_chars=5200,
            max_item_chars=1000,
        )
    )

    messages.append(
        {
            "role": "user",
            "content": f"KONTEKS_DATA:\n" + "\n\n".join(context_blocks) + f"\n\nPERTANYAAN_USER:\n{user_message}",
        }
    )
    return messages
