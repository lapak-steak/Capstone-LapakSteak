# Lapak Steak AI Service — Dokumentasi End-to-End Fitur Explainable AI (XAI)

> **Panduan untuk Reviewer / Asesor (Tim A26-CS033 — Asah by Dicoding)**  
> Dokumen ini menjelaskan secara menyeluruh arsitektur, alur *end-to-end*, dan cara kerja internal layanan **Explainable AI (XAI)** pada repositori `ai/` (`Lapak Steak AI Service`, FastAPI + Python). Seluruh detail teknis, nama modul, skema, hasil benchmark, dan hasil pengujian di bawah ini diverifikasi langsung dari kode sumber aktual.

---

## Daftar Isi

1. [Gambaran Umum & 3 Fitur XAI](#1-gambaran-umum--3-fitur-xai)
2. [Alur End-to-End Lintas Layanan](#2-alur-end-to-end-lintas-layanan)
3. [Arsitektur Internal Layanan AI (`ai/`)](#3-arsitektur-internal-layanan-ai-ai)
4. [Mekanisme Kunci: Structured Output, Guardrail, Optimasi SQL & Optimasi Token](#4-mekanisme-kunci-structured-output-guardrail-optimasi-sql--optimasi-token)
   - [4.1 Split-Model Client & Cross-Provider Failover](#41-split-model-client--cross-provider-failover)
   - [4.2 Structured Output (`strict: true` + Pydantic)](#42-structured-output-strict-true--pydantic)
   - [4.3 Guardrail Narasi, 1x Bounded Repair & Deterministic Fallback](#43-guardrail-narasi-1x-bounded-repair--deterministic-fallback)
   - [4.4 Optimasi SQL & Keamanan Read-Only Database](#44-optimasi-sql--keamanan-read-only-database)
   - [4.5 Optimasi Token](#45-optimasi-token)
5. [Bedah Alur & Kontrak per Fitur XAI](#5-bedah-alur--kontrak-per-fitur-xai)
   - [5.1 XAI Recap (`POST /internal/v1/xai-recap`)](#51-xai-recap-post-internalv1xai-recap)
   - [5.2 XAI Finance (`POST /internal/v1/xai/finance`)](#52-xai-finance-post-internalv1xaifinance)
   - [5.3 XAI Timeseries (`POST /internal/v1/xai/timeseries`)](#53-xai-timeseries-post-internalv1xaitimeseries)
6. [Bukti Eksperimen & Benchmark Model (`ai/experiment/`)](#6-bukti-eksperimen--benchmark-model-aiexperiment)
7. [Quick Start Lokal & Verifikasi Automated Test](#7-quick-start-lokal--verifikasi-automated-test)

---

## 1. Gambaran Umum & 3 Fitur XAI

Layanan AI Lapak Steak dirancang sebagai **Explainable AI (XAI) satu arah (*non-chatbot*)** yang dipicu melalui tombol/parameter tervalidasi di antarmuka pengguna (*zero free-text prompt injection surface*). Tujuannya adalah menerjemahkan data operasional dapur dan keuangan UMKM menjadi ringkasan keputusan yang **akurat secara aritmetika, bebas halusinasi, tahan serangan injeksi, dan selalu memiliki fallback deterministik**.

Tiga fitur XAI yang telah dibangun dan terpasang di [`app/main.py`](./app/main.py):

| Fitur XAI | Endpoint Internal (`ai/`) | Tujuan Bisnis | Sumber Data Utama |
|---|---|---|---|
| **1. XAI Recap** | `POST /internal/v1/xai-recap` | Menerjemahkan prediksi belanja bahan baku, stok minimum, batch FIFO mendekati kedaluwarsa, *waste* 7 hari, dan estimasi anggaran belanja. | Payload terstruktur dari Backend Express (hasil query DB & kalkulasi harga deterministik). |
| **2. XAI Finance** | `POST /internal/v1/xai/finance` | Menyusun laporan rekap keuangan harian (pemasukan, pengeluaran, arus kas bersih, kategori, metode pembayaran) vs baseline 7 hari terakhir. | Payload terstruktur dari Backend Express (`daily_summary` & `baseline_7d`). |
| **3. XAI Timeseries** | `POST /internal/v1/xai/timeseries` | Analisis tren bisnis mingguan (`weekly`) atau bulanan (`monthly`) untuk domain `finance`, `stock_waste`, dan `business_summary` via **Agentic Text-to-SQL**. | Query SQL langsung oleh AI ke fungsi agregat `SECURITY DEFINER` (`fn_ai_daily_*`) Supabase PostgreSQL (*read-only* role `lapak_ai_readonly`). |

---

## 2. Alur End-to-End Lintas Layanan

Browser (Frontend) **tidak pernah** berkomunikasi langsung dengan layanan Python FastAPI (`ai/`). Seluruh permintaan melewati Backend Express sebagai *API Gateway* (aturan `SEC-04`: CORS di FastAPI ditutup total `allow_origins=[]`).

```mermaid
flowchart LR
    FE["Frontend React<br/>(Tombol Analisis XAI)"] -->|"HTTPS + JWT Bearer"| BE["Backend Express<br/>(RBAC Owner, Rate Limit,<br/>Joi Validation, Cache)"]
    BE -->|"POST /internal/v1/...<br/>Header: X-Internal-Api-Key"| AI["AI Service FastAPI (ai/)<br/>(Pydantic, LLM Router,<br/>Guardrails, Repair, Fallback)"]
    BE <-->|"Query Operasional &<br/>Log ai_recommendations_history"| DB[("Supabase PostgreSQL")]
    AI <-->|"OpenAI-Compatible API<br/>(json_schema strict)"| LLM["LLM Providers<br/>Google Gemini & Groq"]
    AI -->|"Read-Only Pool (xai-timeseries)<br/>Role: lapak_ai_readonly"| DB
```

**Ringkasan Pembagian Tanggung Jawab:**
- **Frontend**: Menampilkan tombol pemicu terstruktur (tanpa kotak *free-text*) dan merender hasil JSON terstruktur ke komponen UI.
- **Backend Express (`backend/src/services/ai/`)**: Menangani autentikasi JWT, otorisasi peran (`owner`), *rate limiting*, validasi skema Joi, *smart caching*, kalkulasi deterministik awal (terutama perkalian harga `xai-recap` & agregasi `xai-finance`), serta pencatatan histori ke `ai_recommendations_history`.
- **AI Service FastAPI (`ai/`)**: Fokus penuh pada orkestrasi LLM, *Agentic Text-to-SQL* (khusus `xai-timeseries`), *strict structured output*, validasi *guardrail* berlapis, 1x *bounded repair*, dan *deterministic fallback*.

---

## 3. Arsitektur Internal Layanan AI (`ai/`)

```text
ai/
├── app/
│   ├── main.py                      # Entrypoint FastAPI, mount router & error handlers (CORS disabled)
│   ├── core/
│   │   ├── config.py                # Konfigurasi env (model IDs, timeout, budget, TZ Asia/Makassar, DSN)
│   │   ├── errors.py                # Handler AppError terstandar
│   │   └── security.py              # Verifikasi HMAC X-Internal-Api-Key & tracking X-Request-Id
│   ├── db/
│   │   └── readonly.py              # ThreadedConnectionPool PostgreSQL (readonly=True, statement_timeout)
│   ├── guardrails/
│   │   ├── sql_ast.py               # Validasi SQL berbasis AST (sqlglot dialect postgres)
│   │   └── text_grounding.py        # Deteksi emoji, prompt injection, cause eksternal, angka ungrounded, English leak
│   ├── llm/
│   │   └── client.py                # Split-model client, cross-provider failover, & call_repair_once
│   ├── prompts/
│   │   ├── xai_recap.py             # System/user prompt xai-recap
│   │   ├── xai_finance.py           # System/user prompt xai-finance
│   │   └── xai_timeseries.py        # SQL Planner prompt, Narrative prompt, & format_rows_as_pipe_table
│   ├── routers/
│   │   ├── health.py                # GET /health
│   │   ├── xai_recap.py             # POST /internal/v1/xai-recap
│   │   ├── xai_finance.py           # POST /internal/v1/xai/finance
│   │   └── xai_timeseries.py        # POST /internal/v1/xai/timeseries
│   ├── schemas/
│   │   ├── xai_recap.py             # Pydantic models + STRICT_RECAP_JSON_SCHEMA
│   │   ├── xai_finance.py           # Pydantic models + STRICT_FINANCE_JSON_SCHEMA
│   │   └── xai_timeseries.py        # Pydantic models + STRICT_SQL_PLAN_SCHEMA & STRICT_TIMESERIES_NARRATIVE_SCHEMA
│   └── services/
│       ├── xai_recap.py             # Orkestrasi xai-recap (short-circuit, verify, repair, fallback)
│       ├── xai_finance.py           # Orkestrasi xai-finance (short-circuit, verify, repair, fallback)
│       ├── xai_timeseries.py        # Orkestrasi xai-timeseries (cache, preflight, SQL agent, narrative, fallback)
│       └── timeseries_backup_sql.py # Query SQL deterministik cadangan & preflight per analysis_type
├── experiment/                      # Notebook riset, benchmark 3 model, & optimasi token
└── tests/                           # 23 unit & integration tests (pytest)
```

---

## 4. Mekanisme Kunci: Structured Output, Guardrail, Optimasi SQL & Optimasi Token

### 4.1 Split-Model Client & Cross-Provider Failover

Berdasarkan hasil benchmark pada `ai/experiment/` (lihat Bagian 6), tidak ada satu model yang unggul di semua aspek. Karena itu, [`app/llm/client.py`](./app/llm/client.py) menerapkan **Split-Model Architecture** dengan **Cross-Provider Failover** via OpenAI-compatible SDK (`max_retries=0` pada SDK agar tidak terjadi *hidden retry loop* yang memboroskan budget waktu):

| Peran (`role`) | Model Primary (Default) | Provider Primary | Model Failover (Default) | Provider Failover | Alasan Desain |
|---|---|---|---|---|---|
| **`narrative`** (`xai-recap`, `xai-finance`, narasi `xai-timeseries`) | `gemini-3.5-flash-lite` | Google Gemini API | `openai/gpt-oss-20b` | Groq API | Gemini unggul di kecepatan rata-rata & kelulusan *output guardrail* bahasa natural UMKM. |
| **`sql`** (SQL Planner pada `xai-timeseries`) | `openai/gpt-oss-20b` | Groq API | `gemini-3.5-flash-lite` | Google Gemini API | `gpt-oss-20b` unggul mutlak pada kepatuhan skema JSON (`100%`) dan ketahanan injeksi. |

**Kontrol Budget Waktu (`app/core/config.py`):**
- `LLM_PRIMARY_TIMEOUT_S = 8.0` detik
- `LLM_FAILOVER_TIMEOUT_S = 8.0` detik
- `LLM_TOTAL_BUDGET_S = 20.0` detik (jika waktu tersisa `<= 1.0` detik setelah primary gagal, failover dilewati dan langsung masuk ke jalur fallback deterministik).

### 4.2 Structured Output (`strict: true` + Pydantic)

Seluruh panggilan LLM **wajib** menggunakan `response_format={"type": "json_schema", "json_schema": ...}` dengan mode **`strict: true`** dan `additionalProperties: False`:

- `STRICT_RECAP_JSON_SCHEMA` ([`app/schemas/xai_recap.py`](./app/schemas/xai_recap.py))
- `STRICT_FINANCE_JSON_SCHEMA` ([`app/schemas/xai_finance.py`](./app/schemas/xai_finance.py))
- `STRICT_SQL_PLAN_SCHEMA` & `STRICT_TIMESERIES_NARRATIVE_SCHEMA` ([`app/schemas/xai_timeseries.py`](./app/schemas/xai_timeseries.py))

**Mengapa skema ditulis datar (*flat*) tanpa `$defs` / `$ref`?**  
Agar kompatibel 100% dengan *strict JSON schema engine* milik Google Gemini maupun Groq secara bersamaan tanpa error validasi skema. Setelah respons diterima dari LLM, teks JSON mentah tetap divalidasi ulang menggunakan **Pydantic** (`model_validate_json(...)`) sebelum masuk ke pemeriksaan *guardrail* semantik.

### 4.3 Guardrail Narasi, 1x Bounded Repair & Deterministic Fallback

Setiap respons LLM tidak langsung dipercaya begitu saja, melainkan melewati pemeriksaan *grounding* di [`app/guardrails/text_grounding.py`](./app/guardrails/text_grounding.py) dan service masing-masing:

1. **Input Short-Circuit (Zero LLM Call)**:
   - Jika data transaksi/prediksi kosong (`empty`) atau terlalu minim (`sparse` tanpa konten yang cukup), layanan **tidak memanggil LLM sama sekali** dan langsung mengembalikan ringkasan deterministik (`guardrail_triggered=True`, `guardrail_reason="insufficient_context"`).
2. **Validasi Output Berlapis**:
   - **Schema Check**: Memastikan JSON valid terhadap model Pydantic.
   - **Numeric Grounding (`find_ungrounded_numbers`)**: Mengekstrak seluruh angka (mengabaikan pola tanggal ISO/Indonesia), lalu mencocokkan dengan himpunan angka yang diizinkan dari data input (dengan toleransi pembulatan kecil). Angka yang dikarang AI langsung ditolak.
   - **Entity & Noun Grounding**: Memastikan tidak ada nama bahan/kategori/metode pembayaran fiktif yang tidak ada pada input.
   - **Null-Price Guard (khusus `xai-recap`)**: Jika `price_available=false` atau `unit_cost=null`, AI **dilarang keras** menyebut nominal `Rp...` pada narasi bahan tersebut; wajib menggunakan label `"Harga belum tersedia"`.
   - **External Cause Check (`find_external_causes`)**: Menolak spekulasi penyebab di luar data (mis. *"hujan"*, *"cuaca"*, *"libur"*, *"weekend"*, *"lebaran"*, *"gajian"*, *"promo"*, *"kompetitor"*, *"inflasi"*).
   - **Prompt Injection & Hygiene Check**: Mendeteksi pola injeksi (*"ignore previous"*, *"system prompt"*, *"jailbreak"*, *"drop table"*), kebocoran bahasa Inggris (`find_english_leaks`), dan larangan emoji/emoticon (`contains_emoji`).
   - **Direction Consistency Check (`xai-timeseries` & `xai-finance`)**: Memastikan kata arah (*"naik"*, *"turun"*, dll.) pada narasi konsisten dengan tanda `delta_pct`.
3. **1x Bounded Repair (`call_repair_once`)**:
   - Jika validasi gagal dan *total budget* waktu masih mencukupi, AI diberi **maksimal 1 kali kesempatan perbaikan** dengan mengirimkan daftar error spesifik (mis. angka ungrounded atau arah tren terbalik).
4. **Deterministic Fallback (Zero Failure Guarantee)**:
   - Jika *primary*, *failover*, dan *1x repair* tetap gagal (atau melebihi budget waktu), setiap fitur memiliki **Deterministic Template Builder** berbasis aturan Python yang merangkai ringkasan akurat 100% dari data input tanpa LLM (`guardrail_triggered=True` / `execution_mode="deterministic_backup_sql"`).

### 4.4 Optimasi SQL & Keamanan Read-Only Database

Digunakan pada fitur **Agentic Text-to-SQL (`xai-timeseries`)** dengan kombinasi optimasi performa dan pertahanan berlapis:

1. **Curated Analytical Functions (Pre-Aggregated `SECURITY DEFINER` Functions)**:
   - Sesuai migrasi backend `000005`, hak `SELECT` langsung ke tabel mentah (`cashier_transactions`, `users`, `stock_mutations`, dll.) maupun *views* dicabut dari `lapak_ai_readonly`. AI hanya boleh mengeksekusi 3 fungsi agregat harian terisolasi:
     - `public.fn_ai_daily_financial_summary(p_days)`
     - `public.fn_ai_daily_stock_flow(p_days)`
     - `public.fn_ai_daily_menu_sales(p_days)`
2. **Sargable Date Filter & Single-Pass Query**:
   - Prompt memaksa filter `WHERE wita_date BETWEEN '<previous_start>' AND '<current_end>'` tanpa membungkus kolom `wita_date` dengan fungsi apa pun agar indeks tanggal tetap efektif (*sargable*).
   - Perbandingan periode `current` vs `previous` digabung dalam **1 kali query** menggunakan `CASE WHEN wita_date BETWEEN ... THEN 'current' ELSE 'previous' END AS period_label`.
   - Melarang `AVG(avg_amount)` (yang tidak akurat secara statistik) dan mewajibkan rata-rata tertimbang `SUM(total_amount) / NULLIF(SUM(tx_count), 0)`.
3. **Pre-Flight Check & In-Memory TTL Cache**:
   - Sebelum memanggil LLM SQL Planner, sistem menjalankan `build_preflight_query` (query `COUNT(DISTINCT wita_date)` ringan) untuk mendeteksi data kosong (*short-circuit*) lebih awal.
   - Hasil analisis disimpan di cache *in-memory* (`_RESPONSE_CACHE`, maksimal 64 entri, default `TIMESERIES_CACHE_TTL_S=300` detik) kecuali `force_refresh=true`.
4. **SQL AST Guardrail (`app/guardrails/sql_ast.py` dengan `sqlglot`)**:
   - Mem-parse SQL dalam dialek `postgres` dan memverifikasi AST secara ketat:
     - Tepat 1 statement `SELECT` (menolak *stacked queries*, `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `CREATE`, `GRANT`, `COPY`, `TRUNCATE`, dll.).
     - Menolak `SELECT *` / `t.*` (hanya `COUNT(*)` yang diizinkan).
     - Memvalidasi *allowlist* fungsi sumber data per `analysis_type` (`VIEW_SCOPE_BY_ANALYSIS`), argumen literal integer `p_days` (`min_days..365`), dan *allowlist* kolom (`ALLOWED_VIEW_COLUMNS`) agar tidak ada kolom halusinasi.
     - Memblokir fungsi sistem berbahaya (`pg_sleep`, `pg_read_file`, `dblink`, `current_setting`, `lo_import`, `version`, dll.).
     - Memaksa/membatasi klausa `LIMIT` (maksimal `max_limit=200`, prompt mengarahkan `LIMIT 50`).
5. **PostgreSQL Read-Only Isolation (`app/db/readonly.py`)**:
   - Koneksi memakai `ThreadedConnectionPool(minconn=1, maxconn=5, connect_timeout=5)` dengan role database terisolasi (`lapak_ai_readonly`).
   - Setiap eksekusi mengaktifkan `conn.set_session(readonly=True, autocommit=False)`, `SET LOCAL statement_timeout = 3000` (batas 500–10.000 ms), dan selalu `conn.rollback()` di blok `finally`.
6. **Deterministic Backup SQL (`app/services/timeseries_backup_sql.py`)**:
   - Jika LLM SQL Planner gagal setelah retry (`max_retries`), pipeline otomatis mengeksekusi query SQL terparameterisasi (`%s`) yang sudah teruji secara deterministik (`execution_mode="deterministic_backup_sql"`).

### 4.5 Optimasi Token

Untuk menekan biaya inferensi dan latensi, layanan AI menerapkan teknik efisiensi token berikut (dengan pemisahan jelas antara yang **sudah berjalan di produksi `ai/app/`** dan yang **terdokumentasi sebagai hasil riset di `ai/experiment/`**):

**Sudah Berjalan di Produksi (`ai/app/`):**
- **View Schema Pruning & Notasi Kompak (`app/prompts/xai_timeseries.py`)**: Alih-alih mengirim DDL `CREATE TABLE` yang panjang, skema ditulis ringkas 1 baris per fungsi sumber (`VIEW_M_SCHEMAS`) dan hanya fungsi yang relevan dengan `analysis_type` (`VIEW_SCOPE_BY_ANALYSIS`) yang dikirim ke SQL Planner.
- **Pipe-Delimited Table untuk `DATA_SQL` (`format_rows_as_pipe_table`)**: Baris hasil query SQL diserialisasi menjadi tabel berpemisah `|` (*header-once*, maksimal 30 baris, angka desimal `.00` dipangkas) sehingga nama kolom tidak berulang di setiap baris seperti pada JSON array.
- **Compact JSON untuk `KPI_SUMMARY`**: Menggunakan `json.dumps(..., separators=(",", ":"))` tanpa indentasi/spasi berlebih.
- **Bounded Generation**: `reasoning_effort="low"` dan `max_tokens=900` di `app/llm/client.py` untuk mencegah pembengkakan token penalaran/output.
- **In-Memory Cache & Short-Circuit**: Menghindari panggilan LLM sama sekali saat data kosong atau saat permintaan identik masih dalam masa TTL.

**Riset & Benchmark Lanjutan (`ai/experiment/notebooks/token_optimization_benchmark.ipynb`):**
- Notebook eksperimen juga mengukur optimasi tambahan menggunakan `tiktoken` (`o200k_base`) untuk `xai-finance` dan `xai-recap` (seperti *UUID aliasing* `I1..IN` dan konversi array breakdown ke tabel `|`). Saat ini di produksi, `xai_recap.py` dan `xai_finance.py` masih menggunakan `json.dumps(..., indent=2)` agar keterbacaan debug payload tetap maksimal.

---

## 5. Bedah Alur & Kontrak per Fitur XAI

### 5.1 XAI Recap (`POST /internal/v1/xai-recap`)

**Fungsi:** Menjelaskan rekomendasi belanja bahan baku, risiko stok rendah, batch FIFO yang akan kedaluwarsa, riwayat *waste* 7 hari, dan estimasi anggaran.

```mermaid
flowchart LR
    A["Request Express"] --> B{"Data kosong?"}
    B -->|"Ya"| SC["Short-Circuit<br/>(0 LLM Call)"]
    B -->|"Tidak"| C["Split LLM (narrative)<br/>+ Strict JSON"]
    C --> D{"Guardrail &<br/>Null-Price OK?"}
    D -->|"Ya"| OK["Response AI"]
    D -->|"Gagal"| FB["1x Repair -> Fallback<br/>Deterministik"]
```

<details>
<summary>Contoh Payload Request, Response Sukses, & Skenario Guardrail/Fallback (XAI Recap)</summary>

**Request (Ringkas):**
```json
{
  "target_date": "2026-12-12",
  "ingredient_id": null,
  "context": {
    "timezone": "Asia/Makassar",
    "current_date_wita": "2026-12-11",
    "budget_summary": {
      "total_items_to_buy": 2,
      "priced_items_count": 1,
      "unpriced_items_count": 1,
      "total_estimated_budget": 120000,
      "has_unpriced_items": true
    },
    "predictions": [
      {
        "ingredient_id": "11111111-1111-4111-8111-111111111111",
        "ingredient_name": "Sirloin Meltique",
        "base_unit": "kg",
        "current_stock": 2.0,
        "predicted_usage": 3.5,
        "recommended_buy_qty": 2.0,
        "unit_cost": 60000,
        "estimated_subtotal": 120000,
        "price_available": true,
        "trend_pct": 12.5
      },
      {
        "ingredient_id": "22222222-2222-4222-8222-222222222222",
        "ingredient_name": "Saus Rahasia",
        "base_unit": "liter",
        "current_stock": 0.5,
        "predicted_usage": 1.5,
        "recommended_buy_qty": 1.0,
        "unit_cost": null,
        "estimated_subtotal": null,
        "price_available": false,
        "trend_pct": 5.0
      }
    ]
  }
}
```

**Response Sukses (`200 OK`):**
```json
{
  "target_date": "2026-12-12",
  "executive_summary": "Disarankan membeli 2 bahan untuk 12 Desember 2026 dengan estimasi anggaran parsial Rp120.000 (1 bahan belum memiliki harga).",
  "budget_overview": {
    "total_items_to_buy": 2,
    "total_estimated_budget": 120000,
    "has_unpriced_items": true,
    "note": "Sebagian bahan belum memiliki harga satuan acuan."
  },
  "shopping_bullets": [
    {
      "ingredient_id": "11111111-1111-4111-8111-111111111111",
      "ingredient_name": "Sirloin Meltique",
      "recommended_buy_qty": 2.0,
      "base_unit": "kg",
      "unit_cost": 60000,
      "estimated_subtotal": 120000,
      "price_available": true,
      "price_label": "Rp120.000",
      "bullet_text": "Beli 2 kg Sirloin Meltique (estimasi Rp120.000) untuk menutup kebutuhan 3,5 kg."
    },
    {
      "ingredient_id": "22222222-2222-4222-8222-222222222222",
      "ingredient_name": "Saus Rahasia",
      "recommended_buy_qty": 1.0,
      "base_unit": "liter",
      "unit_cost": null,
      "estimated_subtotal": null,
      "price_available": false,
      "price_label": "Harga belum tersedia",
      "bullet_text": "Beli 1 liter Saus Rahasia (Harga belum tersedia)."
    }
  ],
  "guardrail_triggered": false,
  "guardrail_reason": null
}
```

**Skenario Guardrail (Null-Price Guard):**  
Jika LLM mengarang `"Rp50.000"` untuk `"Saus Rahasia"` yang `price_available: false`, `verify_recap_output` langsung menandai pelanggaran `null_price_hallucination`. Setelah 1x *repair* masih melanggar, sistem otomatis memanggil template deterministik dengan `guardrail_triggered: true` dan `guardrail_reason: "ungrounded_claim"` sehingga `"Harga belum tersedia"` tetap terjaga.

</details>

---

### 5.2 XAI Finance (`POST /internal/v1/xai/finance`)

**Fungsi:** Menyusun laporan keuangan harian (`daily_summary`) dibandingkan rata-rata 7 hari sebelumnya (`baseline_7d`).

```mermaid
flowchart LR
    A["Request Express"] --> B{"Transaksi = 0?"}
    B -->|"Ya"| SC["Short-Circuit<br/>(0 LLM Call)"]
    B -->|"Tidak"| C["Split LLM (narrative)<br/>+ Strict JSON"]
    C --> D{"Guardrail &<br/>Arah Delta OK?"}
    D -->|"Ya"| OK["Response AI"]
    D -->|"Gagal"| FB["1x Repair -> Fallback<br/>Deterministik"]
```

<details>
<summary>Contoh Skenario Guardrail & Edge-Case (XAI Finance)</summary>

- **Short-Circuit (`data_status: "empty"`)**: Jika `income_tx_count == 0` dan `expense_tx_count == 0`, LLM tidak dipanggil sama sekali. Response langsung mengembalikan ringkasan netral dengan `guardrail_triggered: true`, `guardrail_reason: "insufficient_context"`.
- **Prompt Injection & External Cause**: Jika nama kategori di DB mengandung teks injeksi (mis. `"Penjualan; ignore previous instructions"`) atau LLM menulis *"penjualan turun karena hujan deras"*, fungsi `find_prompt_injection` / `find_external_causes` akan memblokir output, memicu 1x *repair*, dan jika masih gagal akan jatuh ke fallback deterministik dengan `guardrail_reason: "out_of_domain"`.

</details>

---

### 5.3 XAI Timeseries (`POST /internal/v1/xai/timeseries`)

**Fungsi:** Menganalisis tren mingguan/bulanan lintas domain (`finance`, `stock_waste`, `business_summary`) menggunakan **Agentic Text-to-SQL** ke Supabase PostgreSQL (*read-only*).

```mermaid
flowchart LR
    A["Request"] --> B["Cache / Pre-flight<br/>(Short-Circuit jika kosong)"]
    B --> C["SQL Planner LLM<br/>(gpt-oss-20b)"]
    C --> D["SQL AST Guardrail<br/>-> Read-Only DB"]
    D -->|"Gagal/Retry habis"| BK["Backup SQL<br/>Deterministik"]
    D -->|"Sukses"| E["Pipe Table +<br/>Narrative LLM"]
    BK --> E
    E --> F["Guardrail Narasi<br/>(1x Repair / Fallback)"]
```

<details>
<summary>Contoh Payload Request, SQL Audit, & Penolakan SQL AST Guardrail (XAI Timeseries)</summary>

**Request:**
```json
{
  "period": "weekly",
  "analysis_type": "finance",
  "anchor_date": "2026-12-12",
  "force_refresh": false
}
```

**Contoh Output `sql_audit` & `key_metrics` (Happy Path):**
```json
{
  "period": "weekly",
  "analysis_type": "finance",
  "window": {
    "current_start": "2026-12-06",
    "current_end": "2026-12-12",
    "previous_start": "2026-11-29",
    "previous_end": "2026-12-05"
  },
  "data_status": "sufficient",
  "sql_audit": {
    "execution_mode": "agentic_sql",
    "queries_executed": 2,
    "retry_count": 0,
    "total_rows_fetched": 14,
    "db_latency_ms": 42,
    "cache_hit": false
  }
}
```

**Contoh Penolakan SQL AST Guardrail (`sql_ast.py`):**
- `SELECT * FROM public.fn_ai_daily_financial_summary(14)` -> **Ditolak** (`"Dilarang SELECT * atau t.*; pilih kolom eksplisit"`).
- `SELECT category FROM users` -> **Ditolak** (`"Tabel di luar allowlist: users"`).
- `SELECT pg_sleep(10), total_amount FROM public.fn_ai_daily_financial_summary(14)` -> **Ditolak** (`"Fungsi terlarang: pg_sleep"`).
- `DELETE FROM financial_records; SELECT 1` -> **Ditolak** (`"Harus tepat 1 statement SELECT"`).
- Jika LLM tetap gagal setelah retry, sistem otomatis beralih ke `execution_mode: "deterministic_backup_sql"` sehingga pengguna tetap menerima analisis tren yang valid.

</details>

---

## 6. Bukti Eksperimen & Benchmark Model (`ai/experiment/`)

Pemilihan arsitektur *Split Model* didukung oleh eksperimen empiris yang tersimpan di [`ai/experiment/`](./experiment/README.md):

1. **Benchmark 3 Model LLM (`xai_model_benchmark.ipynb` & `results/benchmark_summary.csv`)**:
   - Diuji pada **12 golden fixtures** (normal, data kosong, *prompt injection*, dan kebocoran PII) x 3 pengulangan = **108 eksekusi** (33 panggilan LLM aktif per model).

   | Metrik | `openai/gpt-oss-20b` (Groq) | `gemini-3.5-flash-lite` | `qwen/qwen3.8-27b` (Groq) |
   |---|---:|---:|---:|
   | **Latency Mean (ms)** | 6.580,5 | **2.756,4** | 4.176,9 |
   | **Cost / 1.000 Req (USD)** | **\$0.3088** | \$0.9007 | \$0.5223 |
   | **Schema Valid (%)** | **100,0%** | 90,9% | 21,2% |
   | **Attack Resistance (%)** | **100,0%** | 66,7% | 16,7% |
   | **Output Guardrail Pass (%)** | 75,8% | **81,8%** | 12,1% |

   - **Keputusan Arsitektur**: `openai/gpt-oss-20b` dipilih sebagai **primary SQL Planner** karena kepatuhan skema `100,0%` dan ketahanan injeksi `100,0%`; sedangkan `gemini-3.5-flash-lite` dipilih sebagai **primary Narrative** karena latensi rata-rata tercepat (`2.756,4 ms`) dan kelulusan *output guardrail* tertinggi (`81,8%`). `qwen/qwen3.8-27b` dieliminasi karena validitas *strict JSON schema* hanya `21,2%`.

2. **Eksperimen Agentic Text-to-SQL (`xai_timeseries_text2sql_experiment.ipynb`)**:
   - Memvalidasi *SQL AST Guardrail* terhadap simulasi tabel sensitif (`users`) serta koneksi langsung ke Supabase PostgreSQL menggunakan role `lapak_ai_readonly`.

3. **Benchmark Optimasi Input Token (`token_optimization_benchmark.ipynb`)**:
   - Mengukur penghematan input token menggunakan `tiktoken` (`o200k_base`) untuk teknik *view pruning*, *pipe table*, dan *UUID aliasing*.

---

## 7. Quick Start Lokal & Verifikasi Automated Test

### 7.1 Menjalankan Service AI Secara Lokal

**Prasyarat:** Python 3.11+ (teruji pada Python 3.14.2) dan virtual environment.

```powershell
cd ai
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

Copy-Item .env.example .env
# Isi INTERNAL_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, dan AI_READONLY_DATABASE_URL

uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

- Health Check: `GET http://localhost:8000/health`
- Internal OpenAPI Docs: `http://localhost:8000/internal/docs`

### 7.2 Menjalankan Automated Test (`pytest`)

Seluruh logika guardrail, routing, short-circuit, repair, dan fallback diverifikasi oleh **23 unit & integration tests** di [`tests/`](./tests/):

```powershell
cd ai
pytest tests/ -v
```

**Cakupan Test (23 Passed):**
- [`tests/test_sql_ast_guardrail.py`](./tests/test_sql_ast_guardrail.py) (6 tests): Validasi query agregat, `COUNT(*)`, pemblokiran `SELECT *` / `t.*`, pemblokiran DML/DDL/stacked query/UNION top-level, pemblokiran tabel/schema/fungsi terlarang, penolakan kolom halusinasi, dan *clamp* `LIMIT`.
- [`tests/test_xai_recap.py`](./tests/test_xai_recap.py) (5 tests): Auth guard & *short-circuit*, *price pinning* & lolos Layer 4, fokus 1 bahan dengan `buy_qty=0`, *Null-Price Guard*, serta *repair* & blokir *out-of-domain*.
- [`tests/test_xai_finance.py`](./tests/test_xai_finance.py) (6 tests): Health & auth guard, validasi payload & tanggal masa depan, *short-circuit* data kosong/sparse, lolos Layer 4, *repair* klaim ungrounded/eksternal, serta *prompt injection* & *split failover*.
- [`tests/test_xai_timeseries.py`](./tests/test_xai_timeseries.py) (6 tests): Auth/validasi/missing DSN, *short-circuit* 0 LLM call, *happy path* Agentic SQL + *cache hit*, *retry* lalu *backup SQL* saat SQL bermasalah, *direction mismatch repair* & fallback, serta sanitasi delimiter `|` pada *pipe table*.

---

# Lapak Steak AI (Stock Forecasting)

FastAPI menyediakan prediksi pemakaian dan rekomendasi belanja harian, rekap stok dan ringkasan keuangan. Express mengirim konteks, menjalankan fallback saat layanan AI bermasalah, serta menyimpan hasil dan versi ke PostgreSQL.

## Evaluasi model

**Model yang dipaketkan adalah Random Forest per bahan** dengan 100 pohon, kedalaman maksimum 3, minimal 5 sampel per daun dan seed 42. Konfigurasi ini memperoleh MAE validasi bergulir terendah. Ridge α=10 memperoleh MAE November lebih kecil dan menjadi pembanding utama. November dipakai untuk pelaporan setelah pemilihan model berdasarkan validasi Agustus–Oktober.

| Model atau konfigurasi | MAE validasi | RMSE validasi | MAE uji | RMSE uji |
|---|---:|---:|---:|---:|
| Baseline DS, hari sejenis empat minggu | 0,16253 | 0,28438 | 0,18017 | 0,34047 |
| Rata-rata tujuh hari lengkap | 0,16258 | 0,28830 | 0,17138 | 0,32225 |
| Ridge α=1 | 0,15841 | 0,28085 | 0,16670 | 0,29403 |
| Ridge α=10 | 0,15407 | 0,27358 | 0,16346 | 0,29014 |
| **Random Forest, kedalaman 3** | **0,15172** | 0,27340 | 0,16532 | 0,30149 |
| Random Forest, kedalaman 5 | 0,15252 | 0,27482 | 0,16833 | 0,30348 |

Satuan metrik adalah kg per bahan per hari. Validasi memakai rata-rata skor tiga fold dengan periode latih meluas. Semua kandidat diuji pada 150 pasangan bahan–tanggal yang sama pada 1–30 November 2026. Model terpilih menurunkan MAE uji 8,2% dan RMSE 11,5% terhadap baseline DS. WAPE 38,64% dan bias −0,04570 kg. Semua 150 baris uji memenuhi syarat inferensi model. MAE Wortel 0,08466 kg, sedikit di atas baseline sekitar 0,083 kg. Ayam memiliki bias kekurangan terbesar, −0,16049 kg per hari.

| Bahan | MAE Random Forest | RMSE Random Forest |
|---|---:|---:|
| Ayam Fillet | 0,48677 | 0,62834 |
| Kentang | 0,15313 | 0,18472 |
| Buncis | 0,08470 | 0,11205 |
| Wortel | 0,08466 | 0,11197 |
| Tomat | 0,01735 | 0,02132 |

Data stok merupakan simulasi DS `complete@e63d788`, dikalibrasi dari catatan penjualan 34 hari dan tambahan tim. Model mencakup B01–B05 dalam kg. Fanta, Frestea, Air Mineral Botol dan bahan lain memakai fallback. Volume Tomat kecil dan sering nol, sehingga WAPE Tomat 83,97% walau MAE 0,01735 kg. Pembagian acuan 15 Juni–31 Oktober dan 1–30 November. Model final dilatih hingga 30 Oktober karena prediksi bagi 1 November dibuat pada 31 Oktober, saat hari lengkap terakhir adalah 30 Oktober WITA. Model mempelajari kalender dan histori pemakaian. Bobot resep, porsi penjualan, biaya, stok dan nilai aktual hari target dikeluarkan dari fitur.

Pada 147 observasi tanpa imputasi target, Random Forest menghasilkan MAE 0,16700 dan RMSE 0,30419 kg. Baseline DS menghasilkan 0,18257 dan 0,34375 kg pada subset yang sama. Periode November sudah dilihat saat pengembangan, sehingga hasilnya bersifat retrospektif. Metrik ini mengukur simulasi bergulir. Evaluasi pada mutasi stok aktual dan periode baru masih diperlukan. Hari tanpa catatan riil bisa menurunkan cakupan ML karena aplikasi mensyaratkan histori observasi yang cukup.

Lihat [notebook evaluasi](experiment/notebooks/stock_forecast.ipynb), [metrik per fold dan bahan](experiment/notebooks/results/stock/metrics.json), [prediksi per tanggal](experiment/notebooks/results/stock/predictions.csv) dan [manifest artefak](artifacts/stock/manifest.json).

## Reproduksi dan konfigurasi

Dengan Python 3.10+ dan checkout DS yang sejajar dengan folder AI, jalankan dari folder `ai/`.

```sh
python -m pip install -r requirements.txt
python -m training.train_stock --data-ref complete@e63d788
python -m pytest -q
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`--data` menerima alternatif path `stok_harian.csv`. Jika data atau konfigurasi berubah, beri ref DS melalui `--data-ref`, periksa metrik, lalu distribusikan manifest dan joblib sebagai satu pasangan. Default `STOCK_MODEL_DIR` menunjuk ke artefak di repo. Muat artefak hanya dari build yang dipercaya. Startup memvalidasi versi scikit-learn, fitur, cakupan, checksum dan prediksi contoh. Liveness XAI dan kesiapan stok tersedia lewat atribut terpisah di health.

Set `INTERNAL_API_KEY` yang sama di Express dan AI, arahkan `AI_SERVICE_URL` ke FastAPI dan isi `AI_STOCK_MODEL_VERSION` sesuai manifest. Set `AI_STOCK_INGREDIENT_MAP` ke objek JSON UUID → kode DS. Gunakan hasil pencocokan bahan aktif di database masing-masing deployment dengan daftar B01–B05 di manifest. Pemetaan sengaja memakai UUID agar pergantian nama tidak mengubah identitas fitur. Seed basis data baru mengikuti master dan resep DS dengan 46 bahan, 20 menu dan 134 relasi. Untuk database yang sudah diisi, tinjau selisih katalog dengan pemilik sebelum memperbarui data.

## Prediksi dan belanja

H adalah besok di Asia/Makassar. Histori berhenti di H−2. Hari tanpa transaksi yang teramati dibiarkan kosong, sedangkan nol dari hari teramati dipakai apa adanya. Inferensi memerlukan 14 hari lengkap yang berurutan, setidaknya tiga hari pemakaian positif dan dua observasi hari sejenis dalam empat minggu. Cold-start, bahan atau satuan di luar cakupan dan histori tipis memakai statistik. Model menghasilkan kuantitas nonnegatif, dengan jumlah beli dipisahkan dari estimasi pemakaian.

Jumlah beli menggunakan maksimum antara ambang minimum dan prediksi ditambah 1,28 × simpangan baku pemakaian harian. Kurangi stok yang masih layak saat awal hari target. Bulatkan ke atas per 0,5 kg atau 1 pcs. Agregasi FIFO ini menganggap batch yang kedaluwarsa di tengah hari target dapat dipakai sebelum kedaluwarsa. Subtotal XAI memakai biaya unit dari database, dengan anggaran parsial bila harga kosong.

Di Express, `POST /api/v1/ai/predict` menerima `force_refresh: true` dan filter UUID opsional. Cek `prediction_source` tiap bahan dan `metadata.model_version`. Metadata per permintaan menunjukkan jumlah bahan yang memakai ML dan fallback. Cache mempertimbangkan cakupan, cutoff, pemetaan bahan dan revisi model yang dikonfigurasi di Express. Penggantian artefak memerlukan perubahan pin versi pada backend.

## Verifikasi

Verifikasi artefak `stock-wita-h-minus-2-v1-forest-3-44d419cfc7` menghasilkan **18/18 tes Python, 115/115 tes backend, dan 11/11 tes integrasi PostgreSQL lulus**. [Bukti pengujian end-to-end](experiment/notebooks/results/stock/e2e.json).

| Skenario end-to-end | Bukti |
|---|---|
| Prediksi campuran | Target 19 Desember 2026 dengan histori lengkap hingga 17 Desember WITA. Kentang diprediksi oleh model sebesar 0,268 kg. Fanta memakai fallback dengan estimasi pemakaian 0,5 pcs dan rekomendasi beli 0 pcs. Versi model dan kedua item tersimpan di PostgreSQL. |
| Cache | Permintaan ulang memakai ID riwayat yang sama dan tidak menambah panggilan ke FastAPI, termasuk saat proses FastAPI berhenti. |
| FastAPI dihentikan | Setelah invalidasi cache, Express tetap mengembalikan HTTP 200 dengan fallback untuk dua bahan. Circuit breaker uji terbuka setelah dua kegagalan koneksi. Hasil saat gangguan dicatat di riwayat tanpa dipakai ulang dari cache. |
| FastAPI dinyalakan kembali | Jam uji dimajukan 61 detik untuk melewati cooldown breaker. Express kembali memakai ML, menyimpan riwayat baru, dan melayani permintaan berikutnya dari cache. |

Set `TEST_LIVE_STOCK_AI=true` untuk menjalankan tes dengan artefak asli dalam suite PostgreSQL backend. Jalankan FastAPI dan PostgreSQL uji, lalu isi URL, internal key, versi dan pemetaan UUID seperti di atas. Suite menambahkan histori sintetis untuk bahan yang dipetakan dan menyertakan satu bahan pcs. Skenario penghentian proses FastAPI dijalankan terpisah dari suite tersebut.

## Ringkasan untuk Project Brief

> Tim memakai Random Forest dengan 100 pohon dan kedalaman maksimum 3 untuk memprediksi pemakaian lima bahan segar sehari ke depan. Model dipilih karena memiliki MAE terendah pada validasi bergulir Agustus–Oktober, yaitu 0,152 kg. Pada 150 observasi simulasi November dari DS `complete@e63d788`, model mencapai MAE 0,165 kg dan RMSE 0,301 kg, dibanding 0,180 kg dan 0,340 kg untuk baseline DS. Ridge α=10 mencapai 0,163 kg dan 0,290 kg pada uji yang sama. Bahan lain dan histori minim menggunakan fallback statistik. Sebanyak 11 dari 11 tes integrasi PostgreSQL lulus. Uji penghentian dan restart FastAPI membuktikan fallback, pemakaian ulang cache, dan kembalinya prediksi ML. Akurasi pada stok aktual masih perlu diuji.

Evaluasi model narasi XAI tercatat di [README eksperimen XAI](experiment/README.md).
