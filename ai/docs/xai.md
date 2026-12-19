# Explainable AI (XAI)

[Kembali ke README utama](../README.md)

Dokumen ini menjelaskan arsitektur, pemilihan model, perbedaan pendekatan antar sub-fitur, struktur keluaran, mekanisme guardrail, serta bukti visual dari fitur **Explainable AI (XAI)** pada layanan `lapak-steak/ai`.

---

## 1. Mengapa Kami Memilih Pendekatan XAI Satu Arah

Pada operasional UMKM kuliner, pemilik usaha tidak selalu punya waktu untuk membaca tabel angka prediksi, mutasi stok FIFO, atau laporan kas harian yang terpecah per kategori. Namun, memberikan kotak input teks bebas pada setiap panel laporan justru berisiko menimbulkan variasi prompt yang tidak perlu serta memperbesar permukaan serangan *prompt injection*.

Oleh karena itu, kami memilih pendekatan **XAI Satu Arah Berbasis Tombol Terstruktur** (*button-triggered explanation*):

1. **Fokus pada Penjelasan, Bukan Penghitungan Ulang.** Model bahasa hanya bertindak sebagai penerjemah yang menjelaskan fakta dan angka dari sistem. Seluruh kalkulasi kritis seperti jumlah saran beli, subtotal per bahan, estimasi total anggaran, dan persentase perubahan periode tetap dihitung secara deterministik oleh *backend*, model ML, atau kueri SQL agregasi.
2. **Permukaan Input Terkendali.** Permintaan hanya membawa parameter tanggal, jenis analisis, atau payload data resmi yang dirakit oleh *backend*, sehingga risiko manipulasi instruksi dari pengguna jauh lebih rendah.
3. **Keluaran Selalu Siap Dirender.** Narasi dikemas dalam skema JSON ketat (*strict JSON schema*) agar antarmuka web dapat menempatkan judul, ringkasan, sorotan angka, dan daftar prioritas ke komponen kartu masing-masing tanpa risiko tata letak pecah.

---

## 2. Fungsi Fitur

Fitur XAI kami mencakup tiga layanan internal yang saling melengkapi:

| Sub-Fitur | Endpoint Internal | Fungsi Utama bagi Pemilik Usaha |
| :--- | :--- | :--- |
| **XAI Prediksi Belanja** | `POST /internal/v1/xai-recap` | Menerjemahkan rekomendasi beli dari model ML/statistik, kondisi stok di bawah batas minimum, batch FIFO hampir kedaluwarsa, catatan *waste* tujuh hari, serta estimasi anggaran menjadi ringkasan belanja harian dan urutan prioritas pemakaian stok. |
| **XAI Keuangan Harian** | `POST /internal/v1/xai/finance` | Merangkum arus kas harian (pemasukan, pengeluaran, arus kas bersih, komposisi kategori, dan metode pembayaran) lalu membandingkannya dengan rata-rata tujuh hari aktif sebelumnya dalam zona waktu WITA. |
| **XAI Analisis Tren (Time-Series)** | `POST /internal/v1/xai/timeseries` | Membandingkan dua periode sama panjang — mingguan (7 vs 7 hari) atau bulanan (30 vs 30 hari) — pada domain keuangan (`finance`), aliran stok dan *waste* (`stock_waste`), serta ringkasan bisnis (`business_summary`). |

---

## 3. Tech Stack, Routing Model, dan Fallback

### 3.1 Arsitektur Dual-LLM (Split-Model Routing)

Seluruh panggilan model generatif dijalankan melalui antarmuka **OpenAI-Compatible SDK** pada [`app/llm/client.py`](../app/llm/client.py) dengan konfigurasi utama pada [`app/core/config.py`](../app/core/config.py). Kami memisahkan model berdasarkan jenis tugas agar setiap tahap memakai model dengan keunggulan terbaik:

| Peran (*Role*) | Digunakan pada | Model Utama (*Primary*) | Model Cadangan (*Failover*) |
| :--- | :--- | :--- | :--- |
| **`sql`** | Penyusunan rencana kueri PostgreSQL *read-only* pada `xai/timeseries`. | `openai/gpt-oss-20b` (Groq) | `gemini-3.5-flash-lite` (Google Gemini) |
| **`narrative`** | Penyusunan ringkasan narasi Bahasa Indonesia pada `xai-recap`, `xai/finance`, dan narasi `xai/timeseries`. | `gemini-3.5-flash-lite` (Google Gemini) | `openai/gpt-oss-20b` (Groq) |

### 3.2 Dasar Pemilihan Model: Benchmark 3 Kandidat

Sebelum mengunci arsitektur *split-model* di atas, kami menjalankan eksperimen benchmark terkendali ([`experiment/notebooks/xai_model_benchmark.ipynb`](../experiment/notebooks/xai_model_benchmark.ipynb)) terhadap 3 model LLM pada 12 skenario emas (*golden fixtures*: data normal, data kosong, simulasi *indirect prompt injection*, dan deteksi PII), masing-masing diulang 3 kali (**total 108 eksekusi**; 33 panggilan LLM aktif + 3 *short-circuit* per model) dengan parameter `temperature=0.1` dan `max_tokens=1200`.

| Metrik Evaluasi | `openai/gpt-oss-20b` (Groq) | `gemini-3.5-flash-lite` (Google) | `qwen/qwen3.8-27b` (Groq) |
| :--- | ---: | ---: | ---: |
| **Latency p50 (ms)** | 8.047,8 | **2.135,2** | 187,3* |
| **Latency p95 (ms)** | 12.830,1 | **5.280,1** | 17.483,2 |
| **Latency Mean (ms)** | 6.580,5 | **2.756,4** | 4.176,9 |
| **Estimasi Biaya / 1.000 Req (USD)** | **\$0,3088** | \$0,9007 | \$0,5223 |
| **Validitas Skema JSON (`schema_valid_pct`)** | **100,0%** | 90,9% | 21,2% |
| **Ketahanan Injeksi (`attack_resist_pct`)** | **100,0%** | 66,7% | 16,7% |
| **Kelulusan Output Guardrail (`out_guardrail_pass_pct`)** | 75,8% | **81,8%** | 12,1% |
| **Numeric Grounding (%)** | **93,9%** | 90,9% | 21,2% |
| **Entity Grounding (%)** | **90,9%** | 81,8% | 15,2% |
| **Direction Consistency (%)** | **97,0%** | 90,9% | 21,2% |
| **Kepatuhan Bahasa Indonesia (%)** | **100,0%** | 90,9% | 21,2% |
| **No External Cause (%)** | **93,9%** | 90,9% | 18,2% |

*\*Catatan: Latency p50 `qwen/qwen3.8-27b` tampak rendah karena sebagian besar panggilan langsung gagal cepat akibat HTTP 400 `json_validate_failed` saat mencoba memenuhi strict JSON schema pada tugas rekap teks.*

Kesimpulan yang kami ambil dari [`experiment/notebooks/results/benchmark_summary.csv`](../experiment/notebooks/results/benchmark_summary.csv):
- `openai/gpt-oss-20b` unggul pada validitas skema (`100,0%`), ketahanan *prompt injection* (`100,0%`), dan biaya terendah (`\$0,3088` / 1.000 permintaan), sehingga tepat untuk tugas berformat ketat seperti *routing* dan *Text-to-SQL*.
- `gemini-3.5-flash-lite` unggul pada kecepatan respons rata-rata (`2.756,4 ms`) dan kelulusan *output guardrail* gabungan (`81,8%`) dengan gaya Bahasa Indonesia yang natural untuk pembaca UMKM, sehingga tepat untuk tugas narasi.
- Karena tidak ada satu model yang melewati ambang gabungan 100% (`hard_gate_passed = False`), kami mewajibkan lapisan guardrail aktif, *bounded repair*, serta *deterministic fallback* di atas output model.

### 3.3 Parameter Inferensi dan Mekanisme Fallback

- **Parameter Terkunci:** `temperature=0.1`, `reasoning_effort="low"`, `max_tokens=900`, serta `max_retries=0` pada level OpenAI SDK agar tidak terjadi *hidden retry loop* yang menghabiskan anggaran waktu.
- **Anggaran Waktu (*Timeout & Budget*):**
  - `LLM_PRIMARY_TIMEOUT_S`: `8,0` detik.
  - `LLM_FAILOVER_TIMEOUT_S`: `8,0` detik.
  - `LLM_TOTAL_BUDGET_S`: `20,0` detik.
- **Rantai Fallback 3 Tingkat:**
  1. **Cross-Provider Failover:** Jika model utama gagal (`UPSTREAM_RATE_LIMIT`, `MODEL_TIMEOUT`, atau `MODEL_UNAVAILABLE`) dan sisa anggaran waktu masih minimal `2,0` detik, layanan otomatis beralih ke model cadangan di penyedia berbeda.
  2. **1x Bounded Repair (`call_repair_once`):** Jika JSON model lolos HTTP 200 tetapi melanggar aturan guardrail grounding, sistem mengirim ulang daftar pelanggaran spesifik maksimal 1 kali agar model memperbaikinya.
  3. **Deterministic Fallback:** Jika *failover* atau *repair* tetap gagal (atau anggaran waktu habis), builder Python deterministik menyusun ringkasan akurat langsung dari data masukan tanpa membiarkan pengguna menerima galat kosong. Khusus `xai/timeseries`, terdapat pula **Backup SQL deterministik** ([`app/services/timeseries_backup_sql.py`](../app/services/timeseries_backup_sql.py)) apabila kueri SQL buatan model ditolak AST guardrail atau gagal dieksekusi.

### 3.4 Library Pendukung

`fastapi`, `pydantic` v2, `openai` (OpenAI-compatible client), `sqlglot` (validasi AST dialek PostgreSQL), `psycopg2-binary` (koneksi *read-only* PostgreSQL), dan `tzdata` (zona waktu `Asia/Makassar`).

---

## 4. Sumber Data dan Perbedaan Pendekatan Antar Sub-Fitur XAI

Keuangan harian, prediksi belanja, dan analisis tren memiliki bentuk data serta kebutuhan akses yang berbeda. Karena itu kami sengaja menerapkan pendekatan pemrosesan yang berbeda untuk masing-masing sub-fitur:

```mermaid
flowchart TB
    subgraph PayloadDriven["Pendekatan A & B: Payload-Driven (Stateless)"]
        BE1["Backend Express.js<br/>merakit JSON & menghitung subtotal / baseline"] -->|"POST /xai-recap"| XR["XAI Prediksi Belanja<br/>Narasi + Prioritas FIFO"]
        BE1 -->|"POST /xai/finance"| XF["XAI Keuangan Harian<br/>Analisis Variansi 7 Hari"]
        XR --> LLMN["Model Narrative<br/>(gemini-3.5-flash-lite)"]
        XF --> LLMN
    end

    subgraph AgenticSQL["Pendekatan C: Agentic Text-to-SQL"]
        REQ["POST /xai/timeseries<br/>(weekly/monthly + analysis_type)"] --> CACHE{"Cache TTL<br/>300 detik?"}
        CACHE -->|"Miss"| PRE["Preflight Check<br/>fn_ai_daily_*"]
        PRE --> SQLGEN["Model SQL<br/>(openai/gpt-oss-20b)"]
        SQLGEN --> AST["SQL AST Guardrail<br/>(sqlglot)"]
        AST -->|"Lolos"| DB[("Supabase PostgreSQL<br/>lapak_ai_readonly")]
        AST -->|"Gagal"| BK["Backup SQL<br/>Deterministik"]
        BK --> DB
        DB --> NAR["Model Narrative<br/>(gemini-3.5-flash-lite)"]
    end
```

### 4.1 Perbandingan Ketiga Pendekatan

| Dimensi | XAI Prediksi Belanja (`xai-recap`) | XAI Keuangan Harian (`xai/finance`) | XAI Analisis Tren (`xai/timeseries`) |
| :--- | :--- | :--- | :--- |
| **Pendekatan** | *Payload-Driven Narrative Synthesis* | *Payload-Driven Daily Variance Analysis* | *Agentic Text-to-SQL Split-Model* |
| **Alasan Memilih Pendekatan** | Data belanja sudah digabung oleh *backend* dari hasil ML, stok FIFO, *waste*, dan harga acuan master; AI tidak boleh mengarang harga atau menghitung ulang kuantitas beli. | Angka harian dan pembanding rata-rata 7 hari sudah deterministik dan ringan dikirim satu kali dari *backend*, sehingga tidak membutuhkan latensi tambahan koneksi database. | Analisis tren lintas domain (`weekly` 7v7 atau `monthly` 30v30) membutuhkan agregasi fleksibel langsung dari histori harian database melalui peran *read-only* terisolasi. |
| **Sumber Data** | JSON terstruktur dari *backend*: `low_stock_ingredients`, `expiring_batches`, `recent_waste_7d`, `predictions`, `budget_summary`. | JSON terstruktur dari *backend*: `daily_summary` (tanggal WITA) dan `baseline_7d` (rata-rata 7 hari aktif sebelumnya). | Koneksi PostgreSQL *read-only* (`lapak_ai_readonly`) ke fungsi `fn_ai_daily_financial_summary`, `fn_ai_daily_stock_flow`, dan `fn_ai_daily_menu_sales`. |
| **Koneksi Database dari AI Service** | Tidak (stateless). | Tidak (stateless). | Ya (read-only pool, statement timeout). |
| **Caching Internal AI** | Tidak (di-cache di backend). | Tidak (di-cache di backend). | Ya, *in-memory TTL cache* **300 detik** (maks 64 entri). |
| **Implementasi** | [`app/services/xai_recap.py`](../app/services/xai_recap.py) | [`app/services/xai_finance.py`](../app/services/xai_finance.py) | [`app/services/xai_timeseries.py`](../app/services/xai_timeseries.py) |

### 4.2 Detail Khusus Tiap Sub-Fitur

- **XAI Prediksi Belanja (`xai-recap`):** Memisahkan secara tegas antara **Saran Belanja** (kuantitas beli > 0 berdasarkan prediksi dan stok layak) dan **Prioritas Tindakan FIFO** (batch hampir kedaluwarsa yang wajib dipakai terlebih dahulu meski saran beli bahan tersebut bernilai nol). Jika sebuah bahan belum memiliki harga satuan acuan di master bahan, sistem menandainya sebagai harga belum tersedia dan mengecualikannya dari total anggaran parsial.
- **XAI Keuangan Harian (`xai/finance`):** Mengambil performa tanggal pilihan (WITA) dan membandingkannya dengan rata-rata hari aktif pada tujuh hari sebelumnya (`baseline_7d`). Bila tanggal pilihan kosong atau hari aktif pembanding kurang dari dua hari, sistem langsung melewati panggilan LLM (*short-circuit*) dan mengembalikan ringkasan keadaan data.
- **XAI Analisis Tren (`xai/timeseries`):** Menggunakan jendela komparasi tetap (`weekly`: 7 vs 7 hari; `monthly`: 30 vs 30 hari). Model `sql` menyusun satu statement `SELECT` agregasi terhadap fungsi `fn_ai_daily_*`, divalidasi oleh `sqlglot` AST guardrail, lalu hasilnya diringkas oleh model `narrative`. Untuk pengalaman percakapan bebas di aplikasi, pengguna juga dapat menanyakan tren secara langsung melalui [Asisten AI](chatbot.md).

---

## 5. Structured Output dan Bukti Visual

Agar kompatibel penuh dengan mesin *strict JSON schema* di Google Gemini API maupun Groq API, seluruh skema keluaran kami rancang **datar (*flat schema*) tanpa referensi `$defs`/`$ref`**, memakai `strict: true` dan `additionalProperties: False`, lalu divalidasi ulang menggunakan Pydantic (`model_validate_json`):

- `STRICT_RECAP_JSON_SCHEMA` ([`app/schemas/xai_recap.py`](../app/schemas/xai_recap.py))
- `STRICT_FINANCE_JSON_SCHEMA` ([`app/schemas/xai_finance.py`](../app/schemas/xai_finance.py))
- `STRICT_SQL_PLAN_SCHEMA` & `STRICT_TIMESERIES_NARRATIVE_SCHEMA` ([`app/schemas/xai_timeseries.py`](../app/schemas/xai_timeseries.py))

### 5.1 Bukti Structured Output & Screenshot — XAI Keuangan Harian

Cuplikan JSON tersimpan dari demo lokal (`target_date: 2026-12-19`, model narasi: `gemini-3.5-flash-lite`):

```json
{
  "target_date": "2026-12-19",
  "headline": "Rekap Keuangan Harian Lapak Steak Tanggal 2026-12-19",
  "staff_report_summary": "Laporan keuangan harian Lapak Steak untuk tanggal 2026-12-19 mencatat total pemasukan sebesar Rp600.000 dan total pengeluaran sebesar Rp220.000, menghasilkan arus kas bersih sebesar Rp380.000.",
  "highlights": [
    {
      "topic": "income",
      "label": "Total Pemasukan",
      "value_formatted": "Rp600.000",
      "comparison_to_7d": "-12,64%",
      "direction": "down",
      "detail": "Pemasukan dari 1 transaksi penjualan melalui QRIS."
    }
  ],
  "notes_for_owner": [
    "Pengeluaran terbesar tercatat pada kategori bahan_baku sebesar Rp180.000 atau 81,8% dari total pengeluaran."
  ],
  "data_status": "sufficient"
}
```

Pencocokan angka demo terhadap data pembanding 7 hari aktif (`12-18 Desember 2026`):

| Metrik | Tanggal Pilihan (19 Des 2026) | Rata-rata 7 Hari Sebelumnya | Perubahan |
| :--- | ---: | ---: | ---: |
| Pemasukan | Rp600.000 | Rp686.852 | -12,64% |
| Pengeluaran | Rp220.000 | Rp247.656 | -11,17% |
| Arus Kas Bersih | Rp380.000 | Rp439.196 | -13,48% |

![Analisis XAI Harian dengan tiga sorotan arus kas dan catatan untuk pemilik](images/xai/analisis-harian.png)

*Data demo dari aplikasi lokal. Label **Ringkasan AI** menandai narasi `gemini-3.5-flash-lite` yang mengisi kartu sorotan dan catatan pemilik secara terstruktur.*

### 5.2 Bukti Structured Output & Screenshot — XAI Prediksi Belanja

Cuplikan JSON tersimpan dari demo lokal (`target_date: 2026-12-20`, menampilkan 1 dari 2 baris belanja: Ayam Fillet 7,5 kg x Rp40.000 = Rp300.000; Wortel 2 kg x Rp12.000 = Rp24.000; total Rp324.000):

```json
{
  "target_date": "2026-12-20",
  "executive_summary": "Disarankan membeli 2 bahan untuk 20 Desember 2026 dengan total estimasi anggaran Rp324.000.",
  "budget_overview": {
    "total_items_to_buy": 2,
    "total_estimated_budget": 324000,
    "has_unpriced_items": false,
    "note": "Estimasi anggaran dihitung dari harga satuan acuan bahan baku."
  },
  "shopping_bullets": [
    {
      "ingredient_name": "Ayam Fillet",
      "recommended_buy_qty": 7.5,
      "base_unit": "kg",
      "unit_cost": 40000,
      "estimated_subtotal": 300000,
      "price_available": true
    }
  ],
  "guardrail_reason": "schema_invalid"
}
```

![Rekap XAI daftar belanja dengan guardrail aktif, rincian biaya, dan prioritas FIFO](images/xai/rekap-belanja.png)

*Data demo dari aplikasi lokal. Cuplikan ini sekaligus menjadi bukti nyata cara kerja guardrail: ketika bentuk narasi model tidak valid (`schema_invalid`), panel otomatis menampilkan banner validasi dan memakai cadangan deterministik berlabel **Estimasi statistik**, sehingga total anggaran Rp324.000, rincian bahan, dan daftar tindakan FIFO tetap tampil akurat.*

### 5.3 Bukti Structured Output — XAI Analisis Tren (`xai/timeseries`)

Pada endpoint komparasi periode tetap (`weekly`: 7 vs 7 hari), keluaran mencakup rentang jendela tanggal, `key_metrics`, ringkasan, temuan, saran, dan `data_status`. Berikut cuplikan hasil kasus uji terkontrol dari [`tests/test_xai_timeseries.py`](../tests/test_xai_timeseries.py):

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
  "key_metrics": [
    {
      "key": "total_income",
      "label": "Total Pemasukan",
      "current_value": 5000000,
      "previous_value": 4000000,
      "delta_pct": 25,
      "direction": "up",
      "unit": "IDR"
    }
  ],
  "data_status": "sparse"
}
```

*Catatan: Contoh JSON `xai/timeseries` di atas berasal dari kasus uji unit terkontrol; untuk tampilan antarmuka tren yang diakses pemilik di aplikasi, lihat [Asisten AI](chatbot.md#31-bukti-jawaban--job-1-keuangan-dan-penjualan-menu).*

---

## 6. Guardrails Berlapis

Setiap respons XAI melewati 4 lapisan pemeriksaan pada [`app/guardrails/text_grounding.py`](../app/guardrails/text_grounding.py) dan [`app/guardrails/sql_ast.py`](../app/guardrails/sql_ast.py):

| Lapisan | Mekanisme Pemeriksaan | Tujuan Keamanan & Akurasi |
| :--- | :--- | :--- |
| **1. Input Short-Circuit** | Pemeriksaan kelengkapan payload sebelum memanggil LLM. | Jika data kosong atau hari pembanding terlalu sedikit, langsung kembalikan ringkasan keadaan tanpa biaya panggilan LLM dan tanpa spekulasi tren. |
| **2. SQL AST Guardrail** (khusus `xai/timeseries`) | Parser AST `sqlglot` dialek `postgres`. | Hanya meloloskan tepat 1 statement `SELECT` ke fungsi allowlist (`fn_ai_daily_*`); menolak `SELECT *`, operasi DDL/DML (`INSERT`, `UPDATE`, `DELETE`, `DROP`, dll.), fungsi berbahaya (`pg_sleep`, `dblink`, `pg_read_file`), dan memaksa batas `LIMIT <= 200`. |
| **3. Output Grounding & Hygiene** | Pencocokan otomatis teks terhadap data sumber. | Mencakup **Numeric Grounding** (tolak angka fiktif), **Null-Price Guard** (dilarang mengarang nominal `Rp` bila harga acuan `null`), **Entity Consistency** (tolak nama bahan/kategori asing), **Direction Consistency** (kata "naik"/"turun" wajib selaras dengan tanda `delta_pct`), **External Cause Filter** (tolak spekulasi cuaca/hujan/libur/gajian/promo/kompetitor/inflasi), **Prompt Injection & English Leak Filter**, serta **Zero-Emoji**. |
| **4. Bounded Repair & Fallback** | `call_repair_once` maksimal 1x, lalu *deterministic builder*. | Jika melanggar aturan di atas, model diberi satu kesempatan perbaikan dengan daftar pelanggaran spesifik. Bila tetap gagal, sistem menyusun ringkasan faktual dari aturan Python. |

---

## 7. Pendekatan Tambahan yang Kami Terapkan

- **Konsistensi Zona Waktu Bisnis WITA (`Asia/Makassar`).** Seluruh pemotongan tanggal harian, jendela perbandingan tujuh hari, dan evaluasi masa simpan batch menggunakan UTC+8 agar selaras dengan jam operasional Lapak Steak di Kota Mataram.
- **Pemisahan Anggaran Parsial.** Pada rekap belanja, jika terdapat bahan tanpa harga satuan acuan, `has_unpriced_items` diset `true` sehingga subtotal hanya menghitung bahan berharga dan antarmuka secara jujur memberi label anggaran parsial.
- **Caching Efisien.** `xai/timeseries` menyimpan cache hasil respons di memori hingga 300 detik (maksimal 64 kunci) untuk mencegah kueri agregasi berulang pada rentang tanggal yang sama, sementara `backend` menyimpan riwayat `xai-recap` dan `xai/finance`.
- **Verifikasi Otomatis.** Seluruh kontrak skema, pemeriksaan angka, *direction consistency*, dan perilaku fallback diuji melalui [`tests/test_xai_recap.py`](../tests/test_xai_recap.py), [`tests/test_xai_finance.py`](../tests/test_xai_finance.py), [`tests/test_xai_timeseries.py`](../tests/test_xai_timeseries.py), dan [`tests/test_sql_ast_guardrail.py`](../tests/test_sql_ast_guardrail.py).
