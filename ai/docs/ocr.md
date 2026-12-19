# OCR Scan Struk Belanja

[Kembali ke README utama](../README.md)

Dokumen ini menjelaskan latar belakang, arsitektur pemrosesan dua tahap, pemilihan model dan library, kontrak keluaran terstruktur, mekanisme guardrail, serta bukti visual dari fitur **OCR Scan Struk Belanja** (`POST /internal/v1/ocr`).

---

## 1. Alasan Kami Membangun Fitur Ini

Pencatatan stok masuk harian di UMKM kuliner sering terhambat karena pemilik atau staf harus mengetik ulang setiap item dari nota pasar atau struk belanja secara manual (nama bahan, jumlah, satuan, dan harga). Proses manual ini memakan waktu dan rentan kesalahan input yang pada akhirnya merusak akurasi sisa stok maupun laporan pengeluaran.

Fitur **OCR Scan Struk** kami buat untuk memudahkan pemilik menginput stok masuk menggunakan foto *invoice* atau struk belanja. Alih-alih langsung menuliskan hasil bacaan AI ke database tanpa pengawasan, kami menerapkan pendekatan **Two-Step Pipeline + Human-in-the-Loop Confirmation**:

1. **Memisahkan Pembacaan Visual dari Pencocokan Master Bahan.** Foto struk memberi tahu *apa yang tercetak* (sering penuh singkatan pasar seperti `aym flt`, `kntg kps`, atau `bwg bmb`), sedangkan daftar bahan resmi di database menentukan *nama bahan mana yang sah* untuk dicatat ke stok. Memisahkan kedua tahap membuat hasil lebih akurat dan tidak mudah berhalusinasi.
2. **Konfirmasi Manusia Sebelum Pencatatan.** Hasil OCR selalu berhenti sebagai **draf**. Mutasi stok masuk dan pencatatan pengeluaran keuangan baru tersimpan setelah pengguna memeriksa, memperbaiki baris yang kurang sesuai (bila ada), lalu menekan tombol **Konfirmasi struk**.

---

## 2. Alur Pemrosesan End-to-End

```mermaid
flowchart LR
    U["Pengguna<br/>Unggah JPG / PNG / WebP (maks 5 MB)"] --> BE["Backend Express<br/>Validasi upload"]
    BE --> PRE["Image Prep (Pillow)<br/>Magic bytes, EXIF, RGB,<br/>Downscale adaptif"]
    PRE --> VIS["Step 1: Vision Extraction<br/>qwen/qwen3.8-27b (Groq)<br/>failover: gemini-3.5-flash-lite"]
    VIS --> DET["Step 2A: Filter & Pencocokan<br/>Deterministik (ABBREVIATION_MAP<br/>+ SequenceMatcher)"]
    DET -->|"Item masih ambigu<br/>& sisa budget >= 3 detik"| MAT["Step 2B: LLM Matcher<br/>openai/gpt-oss-20b (Groq)<br/>failover: gemini-3.5-flash-lite"]
    DET -->|"Sudah cocok"| REC["Rekonsiliasi Satuan, Harga,<br/>Subtotal & Flag Review"]
    MAT --> REC
    REC --> DRAFT["Draf di Layar Tinjauan<br/>(Belum mengubah DB)"]
    DRAFT -->|"Pengguna tekan Konfirmasi struk"| DB[("Catat Stok Masuk &<br/>Pengeluaran Keuangan")]
```

Implementasi lengkap alur ini berada pada [`app/services/ocr.py`](../app/services/ocr.py) dengan endpoint router [`app/routers/ocr.py`](../app/routers/ocr.py).

---

## 3. Model AI, Tech Stack, dan Library

### 3.1 Model yang Digunakan

| Tahap Pipeline | Peran (*Role*) | Model Utama (*Primary*) | Model Cadangan (*Failover*) | Parameter & Budget |
| :--- | :--- | :--- | :--- | :--- |
| **Step 1: Ekstraksi Visual Struk** | `ocr_vision` | `qwen/qwen3.8-27b` (Groq Vision) | `gemini-3.5-flash-lite` (Google Gemini Vision) | `temperature=0.0`, `max_tokens=1600`, timeout utama `16,0s`, failover `10,0s`, total budget `27,0s`. |
| **Step 2B: Pencocokan Bahan Ambigu** | `ocr_matcher` | `openai/gpt-oss-20b` (Groq) | `gemini-3.5-flash-lite` (Google Gemini) | Hanya dipanggil bila pencocokan deterministik gagal dan sisa anggaran waktu >= `3,0s`; `max_tokens=900`. |

Catatan konfigurasi dari [`app/llm/client.py`](../app/llm/client.py):
- Untuk model Qwen di Groq, parameter `reasoning_effort` diset `"none"` agar respons visual cepat dan fokus pada ekstraksi JSON.
- Pada ekstraksi visual, kami memakai `temperature=0.0` agar pembacaan angka, tanggal, dan nama item konsisten dan tidak mengarang teks yang tidak tercetak.

### 3.2 Library dan Komponen Teknis

| Library / Modul | Peran Spesifik dalam Pipeline OCR |
| :--- | :--- |
| **FastAPI & Pydantic v2** | Endpoint internal `POST /internal/v1/ocr`, validasi payload `OcrRequest`, dan validasi ketat keluaran `VisionExtractionOutput`, `OcrMatchBatchOutput`, serta `OcrResponse`. |
| **Pillow (`PIL`)** | Verifikasi integritas gambar (`Image.verify()`), koreksi orientasi kamera HP (`ImageOps.exif_transpose`), konversi mode warna RGBA/LA/P ke RGB latar putih, serta kompresi dan *downscaling* adaptif (`2048 -> 1600 -> 1280` piksel; kualitas JPEG `88 -> 78 -> 70`) agar payload base64 tetap di bawah batas Groq (`3.400.000` karakter). |
| **OpenAI Python SDK** | Antarmuka terstandar untuk memanggil endpoint multimodal Groq dan Google Gemini dengan `response_format: json_schema`. |
| **HTTPX** | Pengunduhan gambar apabila request memakai `image_url` HTTPS publik (timeout `5,0` detik, `follow_redirects=False`). |
| **`difflib.SequenceMatcher` & Regex (Stdlib)** | Pencocokan string deterministik tahap 2A yang menggabungkan *sequence ratio*, *Dice token overlap*, dan kamus ekspansi singkatan pasar (`ABBREVIATION_MAP`: `aym -> ayam`, `flt -> fillet`, `kntg -> kentang`, `kps -> kupas`, `bcs -> buncis`, `wrt -> wortel`, `tmt -> tomat`, `bwg -> bawang`, dll.). |
| **ZoneInfo (`tzdata`)** | Validasi tanggal struk terhadap hari berjalan zona waktu WITA (`Asia/Makassar`). |

---

## 4. Guardrails, Normalisasi, dan Kondisi Gagal

Karena foto struk berasal dari dunia nyata (dapat buram, terlipat, berisi teks promosi, atau memiliki format satuan beragam), kami menerapkan beberapa lapis pengaman di dalam `app/services/ocr.py`:

| Kategori Guardrail | Mekanisme yang Diterapkan | Dampak / Respons |
| :--- | :--- | :--- |
| **Validasi Berkas & Magic Bytes** | Memeriksa ukuran berkas (`1 byte` hingga `5 MB`) dan mencocokkan *magic bytes* asli (`JPEG`, `PNG`, `WEBP`) terhadap `mime_type` deklarasi. | Berkas palsu, rusak, atau melebihi batas ditolak dengan HTTP `400 INVALID_INPUT`. |
| **Proteksi SSRF** | Jika input memakai `image_url`, fungsi `_is_safe_https_url` hanya mengizinkan HTTPS publik; menolak `localhost`, `127.0.0.1`, `::1`, `.local`, IP privat, loopback, dan *link-local*, serta menonaktifkan redirect. | Mencegah penyalahgunaan layanan AI untuk memindai jaringan internal. |
| **Sanitasi Prompt Injection dari Gambar** | Teks `raw_name` hasil bacaan visual disaring melalui `find_prompt_injection` (`_sanitize_raw_name`). Jika terdeteksi pola injeksi, pola dihapus dan item **dikeluarkan dari pemanggilan LLM matcher**. | Mencegah teks instruksi berbahaya yang sengaja dicetak di atas struk memengaruhi pencocokan model. |
| **Penyaringan Baris Non-Bahan** | Pola `NON_INGREDIENT_RE` dan flag `is_non_ingredient` membuang baris seperti plastik, kresek, ongkir, parkir, biaya admin, PPN/pajak, diskon, subtotal, grand total, tunai, kembalian, QRIS, dan debit. | Draf stok hanya berisi item bahan baku relevan. |
| **Validasi Tanggal Struk (WITA)** | `_parse_valid_receipt_date` memvalidasi format ISO `YYYY-MM-DD` dan menolak tanggal di masa depan (`parsed > today_wita`). | Jika tanggal tidak valid atau berada di masa depan, nilai dikembalikan `null` untuk diisi pengguna. |
| **Normalisasi & Konversi Satuan Tertanam** | `UNIT_ALIASES` menyeragamkan alias (`gr/gram -> g`, `ltr/lt -> l`, `bks/pouch -> pack`, `btl/buah/butir -> pcs`). Jika item terbaca sebagai satuan kemasan (`pack`/`pcs`) namun nama struk mengandung ukuran metrik (mis. `2 kg` atau `500 g`) dan satuan dasar bahan adalah metrik, sistem menghitung ulang kuantitas otomatis. | Mengurangi kesalahan konversi satuan saat stok masuk dicatat. |
| **Rekonsiliasi Aritmetika** | `_reconcile_amounts` menjadikan `subtotal` tercetak sebagai acuan utama. Jika `qty * unit_price` berselisih lebih dari toleransi `max(Rp1, 1%)`, `unit_price` dihitung ulang dari `subtotal / qty`. | Memastikan total pengeluaran konsisten dengan nominal tercetak di struk. |
| **Penanda Wajib Tinjau (`needs_manual_review`)** | Otomatis diset `true` apabila: (1) bahan tidak cocok dengan master, (2) skor `confidence < 0.75`, (3) `subtotal <= 0`, (4) satuan tidak kompatibel dengan satuan dasar bahan, atau (5) selisih `printed_total` vs total hasil penjumlahan item melebihi `max(Rp1.000, 5%)`. | Menandai draf agar pengguna memeriksa ulang sebelum menekan konfirmasi. |
| **Penanganan Error Terkendali** | Bila gambar bukan struk, buram, atau tidak ada item terbaca: HTTP `422 OCR_UNREADABLE`. Bila melewati kuota penyedia: HTTP `429 UPSTREAM_RATE_LIMIT`. Bila model tidak tersedia: HTTP `503 MODEL_UNAVAILABLE`. | Aplikasi menampilkan pesan jelas dan mengarahkan pengguna mengambil foto ulang atau input manual. |

---

## 5. Structured Output dan Bukti Visual

Kedua panggilan model OCR diwajibkan mengikuti *strict JSON schema* pada [`app/schemas/ocr.py`](../app/schemas/ocr.py): `STRICT_VISION_OCR_JSON_SCHEMA` (mengembalikan `is_receipt`, `readable`, `receipt_date`, `printed_total`, dan array `items`) serta `STRICT_OCR_MATCH_JSON_SCHEMA` (memetakan indeks item ambigu ke `matched_ingredient_id` resmi dari database beserta `normalized_qty`, `normalized_unit`, dan `confidence`).

### 5.1 Contoh Keluaran JSON Tersimpan (Demo Lokal)

Berikut cuplikan hasil `OcrResponse` dari pengujian demo lokal (`model_name: qwen/qwen3.8-27b`, dua baris dipetakan ke `Ayam Fillet` dan `Wortel`, total Rp92.000):

```json
{
  "receipt_date": "2026-12-19",
  "items": [
    {
      "raw_name": "Ayam Fillet",
      "matched_name": "Ayam Fillet",
      "qty": 2,
      "unit": "kg",
      "unit_price": 40000,
      "subtotal": 80000,
      "confidence": 0.98
    },
    {
      "raw_name": "Wortel",
      "matched_name": "Wortel",
      "qty": 1,
      "unit": "kg",
      "unit_price": 12000,
      "subtotal": 12000,
      "confidence": 0.98
    }
  ],
  "total_amount": 92000,
  "needs_manual_review": false
}
```

### 5.2 Input Foto Struk dan Tampilan Layar Tinjauan

| Input Foto Struk (Data Sintetis Demo) | Hasil Ekstraksi pada Layar Peninjauan |
| :---: | :---: |
| ![Input foto struk belanja demo](images/ocr/struk-demo.png) | ![Layar tinjauan hasil Scan Struk dengan total Rp92.000](images/ocr/tinjau-hasil-scan.png) |

*Demo pada aplikasi lokal menggunakan data struk sintetis. Hasil ekstraksi menampilkan dua baris bahan (`Ayam Fillet` 2 kg x Rp40.000 dan `Wortel` 1 kg x Rp12.000) dengan total Rp92.000 sebelum konfirmasi. Mutasi stok baru dibuat apabila pengguna menekan tombol **Konfirmasi struk**.*

---

## 6. Pengujian Otomatis

Seluruh tahap validasi gambar, normalisasi satuan, filter baris non-bahan, pencocokan deterministik, pemanggilan *matcher* ambigu, sanitasi *prompt injection*, *cross-provider failover*, dan kondisi struk buram diuji pada [`tests/test_ocr.py`](../tests/test_ocr.py).
