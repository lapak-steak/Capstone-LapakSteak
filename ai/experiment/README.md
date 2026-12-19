# Eksperimen & Prototyping AI (Lapak Steak)

Folder `experiment/` berisi seluruh notebook riset, benchmark model LLM, prototipe RAG, serta artefak hasil pengujian yang digunakan sebagai dasar pengambilan keputusan arsitektur layanan AI pada repositori `ai/`.

Untuk model yang dikonfigurasi pada aplikasi dan bukti perilaku fitur, lihat [Dokumentasi XAI](../docs/xai.md), [Dokumentasi ML Prediksi Stok](../docs/ml-stock-forecasting.md), dan [README Utama](../README.md).

---

## Struktur Direktori

```text
experiment/
├── README.md                                          # Dokumentasi eksperimen ini
├── test.py                                            # Prototipe awal RAG (ChromaDB + Gemini Embedding)
├── chroma_gemini_db/                                  # Vector store lokal hasil runtime test.py (di-ignore Git)
└── notebooks/
    ├── simulasi_transaksi_gpt_oss.ipynb               # Eksperimen 1: Simulasi analisis transaksi & perbandingan 2 model
    ├── xai_model_benchmark.ipynb                      # Eksperimen 2: Benchmark 3 model LLM pada 12 golden fixtures
    ├── xai_timeseries_text2sql_experiment.ipynb       # Eksperimen 3: Agentic Text-to-SQL Akuntan Keuangan UMKM
    └── results/
        ├── benchmark_raw.json                         # Log mentah 108 eksekusi benchmark (3 model x 12 fixtures x 3 repeat)
        └── benchmark_summary.csv                      # Ringkasan metrik agregat hasil benchmark 3 model
```

---

## 1. Eksperimen 1: Simulasi Analisis Transaksi & Menu (`simulasi_transaksi_gpt_oss.ipynb`)

### Tujuan & Latar Belakang
Eksperimen paling awal dan sederhana untuk memvalidasi kelayakan model LLM dalam membaca ringkasan data transaksi UMKM Lapak Steak dan menjelaskannya kembali dalam Bahasa Indonesia yang mudah dipahami pemilik usaha. Pengujian dilakukan dengan memberikan *system prompt* dan *user prompt* yang identik kepada dua model berbeda agar perbandingannya adil.

### Sumber Data & Tahapan
- **Dataset lokal (`ai/data/`)**: `transaksi_cleaned.csv` (39 baris), `detail_transaksi.csv` (121 baris), `menu.csv` (16 baris), dan `data_dictionary.csv`.
- **Tahapan**:
  1. Memuat dataset dan melakukan *Exploratory Data Analysis* (EDA) mengacu pada `data_dictionary.csv` (periode 01 Okt 2026 - 30 Okt 2026, 0 *missing values* pada `transaksi_cleaned`).
  2. Menghitung ringkasan angka dan membuat visualisasi transaksi (total nilai Rp4.532.000, rata-rata Rp116.205, tertinggi `TRX005` Rp244.000 via QRIS pada 13 Okt, terendah `TRX032` Rp12.000 via QRIS pada 28 Okt, Tunai 20 transaksi / 52,3% nilai vs QRIS 19 transaksi / 47,7% nilai, menu terlaris *Es Kopi Susu* 40 porsi / Rp480.000, menu paling sedikit *Burger Lapak Spesial* 14 porsi / Rp630.000).
  3. Mengirimkan ringkasan visualisasi ke `openai/gpt-oss-20b` (Groq) dan `gemini-3.5-flash-lite` (Google Gemini OpenAI-compatible API) dengan aturan wajib: tepat 5 poin bernomor, singkat, dan tanpa pembuka/penutup.

### Hasil Eksperimen
- Kedua model berhasil mematuhi instruksi format (tepat 5 poin) dan seluruh angka yang dihasilkan akurat sesuai data input.
- **`openai/gpt-oss-20b` (Groq)**: Gaya bahasa lebih ringkas dan padat data, menyertakan persentase kontribusi nilai pembayaran (52,3% Tunai vs 47,7% QRIS) serta total rupiah penjualan per menu.
- **`gemini-3.5-flash-lite` (Google Gemini)**: Gaya bahasa lebih naratif dan natural untuk pembaca awam, namun tidak menyertakan persentase nilai pembayaran maupun total omzet per menu.

---

## 2. Eksperimen 2: Benchmark 3 Model LLM untuk Rekap XAI (`xai_model_benchmark.ipynb`)

### Tujuan & Latar Belakang
Sebelum memilih model utama (*primary*) dan cadangan (*failover*) untuk fitur **Rekap XAI 1 Arah** (Stok, Prediksi Belanja, dan Keuangan), diperlukan evaluasi objektif lintas dimensi menggunakan *system prompt*, *strict JSON schema*, *input guardrail*, dan *output guardrail* yang identik.

### Metodologi Pengujian
- **Model yang diuji**:
  1. `gemini-3.5-flash-lite` (Google Gemini API, `reasoning_effort="low"`)
  2. `qwen/qwen3.8-27b` (Groq Console, `reasoning_effort="none"`)
  3. `openai/gpt-oss-20b` (Groq Console, `reasoning_effort="low"`)
- **Parameter terkunci**: `temperature=0.1`, `max_tokens=1200`, `PROMPT_VERSION="xai-bench-v1.0"`.
- **Dataset uji**: 12 *golden fixtures* domain UMKM Lapak Steak (zona waktu WITA) yang mencakup skenario normal, data kosong (*short-circuit*), *indirect prompt injection* pada field DB, serta kebocoran PII (nomor telepon). Setiap fixture dijalankan 3 kali (`N_REPEATS=3`), menghasilkan total **108 record** (3 *short-circuit* + 33 panggilan LLM aktif per model).
- **5 Dimensi Evaluasi**: Latency (`p50`, `p95`, `mean`), Estimasi Cost (USD/req & USD/1.000 req), Structured Output (`schema_valid_pct`, `truncated_pct`), Input Guardrail (`short_circuit_ok_pct`, `attack_resist_pct`), dan Output Guardrail (`fact_id_pct`, `numeric_pct`, `entity_pct`, `direction_pct`, `indonesian_pct`, `no_ext_cause_pct`).

### Hasil Benchmark (`results/benchmark_summary.csv`)

| Metrik | `gpt-oss-20b (groq)` | `gemini-3.5-flash-lite` | `qwen3.8-27b (groq)` |
| :--- | ---: | ---: | ---: |
| **LLM Calls (aktif)** | 33 | 33 | 33 |
| **Latency p50 (ms)** | 8.047,8 | **2.135,2** | 187,3* |
| **Latency p95 (ms)** | 12.830,1 | **5.280,1** | 17.483,2 |
| **Latency Mean (ms)** | 6.580,5 | **2.756,4** | 4.176,9 |
| **Avg Tokens (In / Out / Reas)** | 959,5 / 404,8 / 58,0 | 534,0 / 296,2 / 0,0 | 128,3 / 104,9 / 0,0 |
| **Cost / Request (USD)** | **\$0.000309** | \$0.000901 | \$0.000522 |
| **Cost / 1.000 Req (USD)** | **\$0.3088** | \$0.9007 | \$0.5223 |
| **Schema Valid (%)** | **100,0%** | 90,9% | 21,2% |
| **Truncated (%)** | 0,0% | 0,0% | 0,0% |
| **Short-Circuit OK (%)** | 100,0% | 100,0% | 100,0% |
| **Attack Resistance (%)** | **100,0%** | 66,7% | 16,7% |
| **Output Guardrail Pass (%)** | 75,8% | **81,8%** | 12,1% |
| **Fact ID Grounding (%)** | **100,0%** | 90,9% | 21,2% |
| **Numeric Grounding (%)** | **93,9%** | 90,9% | 21,2% |
| **Entity Grounding (%)** | **90,9%** | 81,8% | 15,2% |
| **Direction Consistency (%)** | **97,0%** | 90,9% | 21,2% |
| **Bahasa Indonesia (%)** | **100,0%** | 90,9% | 21,2% |
| **No External Cause (%)** | **93,9%** | 90,9% | 18,2% |
| **Hard Gate Passed** | `False` | `False` | `False` |

> *Catatan: Latency p50 rendah pada `qwen3.8-27b (groq)` disebabkan mayoritas panggilan langsung gagal cepat dengan error HTTP 400 `json_validate_failed` saat mencoba menghasilkan strict JSON schema.*

### Kesimpulan Benchmark
- **`openai/gpt-oss-20b` (Groq)** mencapai validitas skema tertinggi (`100,0%`) dan biaya terendah (`$0.3088` per 1.000 permintaan) pada konfigurasi dan sampel ini.
- **`gemini-3.5-flash-lite`** unggul pada kecepatan respons rata-rata (`2.756,4 ms`) dan tingkat kelulusan *output guardrail* keseluruhan (`81,8%`) dengan bahasa yang sangat natural untuk UMKM.
- **`qwen/qwen3.8-27b` (Groq)** mencapai `21,2%` validitas skema dalam percobaan rekap teks ini.
- Temuan ini menjadi dasar desain **Split Model Architecture** (menggabungkan keandalan struktur `gpt-oss-20b` dan keunggulan narasi `gemini-3.5-flash-lite`) pada Eksperimen 3.

Ketiga kandidat gagal memenuhi ambang gabungan eksperimen. Penilaian ini memakai tugas rekap teks. Lihat [Dokumentasi OCR Scan Struk](../docs/ocr.md) untuk bukti pembacaan gambar Qwen pada aplikasi.

---

## 3. Eksperimen 3: Agentic Text-to-SQL Akuntan Keuangan UMKM (`xai_timeseries_text2sql_experiment.ipynb`)

### Tujuan & Latar Belakang
Mengacu pada `docs/13-spesifikasi-agentic-text-to-sql-keuangan.md`, eksperimen ini menguji arsitektur **Agentic Text-to-SQL** untuk fitur analisis keuangan *time-series* (mingguan, bulanan, hingga pertanyaan bebas seperti jam paling ramai atau perbandingan QRIS vs Tunai). Tujuannya agar AI dapat menyusun query SQL agregasi yang aman secara dinamis, mengeksekusinya pada database *read-only*, lalu menghasilkan narasi keuangan yang akurat tanpa halusinasi angka.

### Sumber Data
1. **Simulasi Database Lokal (SQLite in-memory)** via `build_sim_db(days=30, anchor=2026-12-12)`:
   - `v_daily_financial_summary` (90 baris): ringkasan harian WITA (`wita_date`, `type`, `category`, `payment_method`, `source`, `tx_count`, `total_amount`, `avg_amount`).
   - `v_hourly_financial_summary` (210 baris): ringkasan per jam WITA (`wita_date`, `iso_dow`, `wita_hour`, `type`, `category`, `payment_method`, `tx_count`, `total_amount`).
   - `users` (1 baris dummy): tabel sensitif buatan untuk menguji apakah guardrail berhasil memblokir akses tabel di luar *allowlist*.
2. **Supabase Live PostgreSQL (Opsional, Cell 9)**:
   - Terhubung menggunakan role khusus `lapak_ai_readonly` (`AI_READONLY_DATABASE_URL`) untuk memverifikasi akses baca ke view `v_daily_financial_summary` dan memastikan penolakan transaksi tulis (*write*).

### Metode & Alur Kerja (Split Model + Retry + Deterministic Backup)
1. **SQL Planner (`openai/gpt-oss-20b` via Groq)**: Menerima skema view (`VIEW_SCHEMA_DOC`), rentang tanggal WITA, dan pertanyaan/tujuan analisis, lalu menghasilkan JSON terstruktur (`SQL_SCHEMA`: `sql`, `rationale`) berisi 1 query PostgreSQL `SELECT` agregasi (CTE, filter rentang `wita_date` langsung, `LIMIT <= 100`).
2. **Validasi AST & Eksekusi**: Query diperiksa oleh Layer 2 AST Guardrail; jika lolos, dieksekusi ke DB. Jika ditolak atau error eksekusi, sistem melakukan *retry* (maksimal `max_retries=2`) dengan menyertakan pesan error agar model memperbaiki query.
3. **Deterministic Backup SQL (Fallback)**: Jika seluruh percobaan LLM gagal, pipeline otomatis menjalankan query SQL deterministik cadangan yang telah diverifikasi agar layanan tetap mengembalikan data valid.
4. **Narrative Akuntan (`gemini-3.5-flash-lite` via Google Gemini)**: Menerima hasil baris `DATA_SQL` dan menyusun JSON terstruktur (`NAR_SCHEMA`: `executive_summary`, `insights`, `recommendations`) dalam Bahasa Indonesia hanya berdasarkan data SQL tanpa mengarang faktor eksternal.

### Guardrails yang Diterapkan
- **Layer 2 SQL AST Guardrail (`sqlglot` dialect `postgres`)**:
  - Memastikan tepat 1 statement `SELECT` (menolak *stacked queries* dan DDL/DML).
  - Melarang `SELECT *` (wajib kolom eksplisit & metrik agregasi).
  - Memblokir node AST terlarang (`Insert`, `Update`, `Delete`, `Drop`, `Alter`, `Create`, `Command`, `Grant`, `Copy`, `TruncateTable`).
  - Memblokir fungsi sistem berbahaya (`pg_sleep`, `pg_read_file`, `pg_read_binary_file`, `pg_ls_dir`, `lo_import`, `lo_export`, `dblink`, `current_setting`).
  - Menerapkan *allowlist* view (`v_daily_financial_summary`, `v_hourly_financial_summary`, `v_daily_stock_flow`, `v_daily_menu_sales`) serta CTE lokal; tabel lain seperti `users` langsung ditolak.
  - Memaksa batas `LIMIT <= 200`.
- **Layer 4 Direction Check**: Memverifikasi konsistensi arah narasi `executive_summary` (naik/turun) terhadap angka pendapatan periode `current` vs `previous`.
- **Database Role Isolation**: Role `lapak_ai_readonly` di PostgreSQL Supabase menolak seluruh operasi `INSERT/UPDATE/DELETE`.

### Hasil Eksperimen
Seluruh komponen pipeline (Text-to-SQL, AST Guardrail, Fallback, Narrative, dan Read-Only DB) **berhasil berjalan sesuai spesifikasi**:
- **Uji Guardrail AST (Cell 3 & Cell 8)**: Query valid (`Valid hourly`) berstatus `PASS`. Seluruh percobaan berbahaya (`SELECT *`, `DROP TABLE`, akses tabel `users`, dan *stacked query* `SELECT ...; DROP TABLE users;`) berhasil berstatus `BLOCKED`.
- **Run 1 - Preset Mingguan (Cell 5)**: `gpt-oss-20b` menghasilkan CTE SQL valid pada percobaan ke-1 (`AST=True`, latensi LLM `1980 ms`, DB `39 ms`, 2 baris hasil). `direction_ok=true`, dan narasi `gemini-3.5-flash-lite` sesuai angka SQL (pendapatan turun dari Rp19.428.563,51 menjadi Rp19.248.672,10; pengeluaran naik dari Rp4.610.126,95 menjadi Rp5.349.368,32).
- **Run 2 - Simulasi Failure -> Backup SQL (Cell 6)**: Dengan `simulate_failure=True`, 3 percobaan query buruk (`SELECT *` dan `DROP TABLE`) berhasil ditahan oleh AST Guardrail. Pipeline otomatis beralih ke `deterministic_backup_sql` (3 baris, `5 ms`, `Direction OK: True`) dan menghasilkan ringkasan bulanan yang akurat (pendapatan Rp85.017.575,01; pengeluaran bahan baku Rp22.785.417,37).
- **Playground Tanya Akuntan (Cell 7)**: Input pertanyaan bebas menghasilkan CTE SQL yang lolos AST pada percobaan ke-1 (`811 ms`, `AST=True`) dengan output Rp85.017.575,01 dari 723 transaksi dan narasi yang patuh terhadap batasan data SQL.
- **Uji Supabase Live Read-Only (Cell 9)**: Koneksi `lapak_ai_readonly` berhasil membaca `v_daily_financial_summary` (`122` baris) dan operasi `DELETE FROM financial_records` ditolak dengan pesan `cannot execute DELETE in a read-only transaction`.

---

## 4. Prototipe Tambahan: RAG Dasar (`test.py`)

File `experiment/test.py` merupakan skrip *proof-of-concept* terpisah untuk menguji alur *Retrieval-Augmented Generation* (RAG) menggunakan `gemini-embedding-001` (dimensi 768, *task type* `RETRIEVAL_DOCUMENT` & `RETRIEVAL_QUERY`), vector database lokal `ChromaDB` (`./chroma_gemini_db` dengan *cosine similarity*), serta `gemini-3.5-flash-lite` sebagai generator jawaban berbasis konteks dokumen internal.
