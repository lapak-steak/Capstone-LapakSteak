# Kontrak Internal Express ↔ FastAPI (`/internal/v1/...`) — Tim A26-CS033

> **Status:** Draf v1.0 (terbuka untuk penyesuaian sebelum *contract freeze*).
> **Sifat:** Privat antar-server (**Express.js ↔ FastAPI Python 3.13**). Browser/Front-End **dilarang** memanggil FastAPI langsung (`SEC-04`).
> **Terkait:** `erd.md` (v1.2) dan `openapi.yaml` (`/api/v1/ai/...`).

---

## 1. Dua Aturan Main Integrasi

1. **Satu Pintu dari Front-End (lewat Express):**
   - FE hanya memanggil Express (`/api/v1/ai/predict`, `/api/v1/ai/xai-recap`, `/api/v1/ai/ocr`, `/api/v1/jobs/:job_id`).
   - Auth JWT, hak akses `owner`, *rate-limit*, **Smart Cache**, *circuit breaker*, dan *statistical fallback* semua ditangani Express.
   - Di FastAPI: cukup set `CORS allow_origins=[]` dan jangan ekspos port publik ke browser.

2. **Satu Pintu Tulis Database (`WRITE`) di Express:**
   - **Default (Disarankan — *Stateless*):** FastAPI tidak perlu koneksi database. Express mengirim data stok/histori lewat JSON di bawah, lalu Express yang menyimpan hasilnya ke Supabase.
   - **Opsi Cadangan:** Jika FastAPI butuh membaca histori panjang sendiri, diberi koneksi database **`READ-ONLY` (`SELECT` saja)**. Seluruh `INSERT/UPDATE/DELETE` dan migrasi tetap 1 pintu di Express agar FIFO dan struktur tabel tidak bentrok.

---

## 2. Konvensi Koneksi, Keamanan, & Timeout

| Pengaturan | Ketentuan |
| :--- | :--- |
| **Base URL Internal** | Lokal: `http://127.0.0.1:8000` • Docker/Cloud: `http://ai-service:8000` |
| **Header Wajib** | `X-Internal-Api-Key` (min. 32 karakter; kosong/salah → `401`), `X-Request-Id` (UUID v4), `Content-Type: application/json` |
| **Timeout (Express → FastAPI)** | `/health`: **2 dtk** • `/predict` & `/xai-recap`: **25 dtk** • `/ocr`: **30 dtk** |
| **Jika FastAPI Gagal / Lambat** | 3× gagal/timeout beruntun → Express buka *circuit breaker* 60 dtk dan jalankan **Statistical Fallback** otomatis agar aplikasi tidak error `500` (`AI-03`) |
| **Zona Waktu & Angka** | **`Asia/Makassar` (WITA, UTC+8)**; kuantitas maks. 3 desimal (`kg`), uang Rupiah maks. 2 desimal |

---

## 3. Daftar Endpoint FastAPI (`/internal/v1/...`)

### 3.1 `GET /internal/v1/health` — Cek Status Layanan
Dipanggil oleh `GET /ready` milik Express (timeout 2 detik).

```json
{
  "status": "ok",
  "service": "lapak-steak-ai",
  "model_loaded": true,
  "timestamp": "2026-11-23T22:00:00+08:00"
}
```

---

### 3.2 `POST /internal/v1/predict` — Prediksi Belanja Harian *(Wajib MVP)*
Express hanya memanggil ini jika **Smart Cache** kosong atau ada mutasi stok baru.

Express menjalankan ML untuk target besok di Asia/Makassar. `history_through` adalah tanggal hari lengkap terakhir, yaitu H−2. Histori berisi maksimal 56 hari aktual hingga tanggal tersebut. Hari tanpa catatan tidak dikirim sebagai nol, dan entri di luar jendela diabaikan. Bahan B01–B05 dalam kg dapat memakai ML bila historinya cukup. Gunakan `ds_code` dari pemetaan UUID dan kirim `default_unit_cost: null` jika harga belum tersedia. Kontrak lama tanpa cutoff tetap diterima dan memakai fallback.

Stok sekarang menjumlahkan sisa batch yang valid saat permintaan dibuat. `expiring_soon_qty` menjumlahkan sisa batch dari kelompok tersebut yang kedaluwarsa pada atau sebelum pukul 00.00 WITA tanggal target. Saran beli menggunakan stok layak, ambang minimum, prediksi dan safety stock, lalu dibulatkan ke atas per 0,5 kg atau satu pcs.

**Request (Express → FastAPI):**
```json
{
  "target_date": "2026-11-24",
  "timezone": "Asia/Makassar",
  "history_through": "2026-11-22",
  "ingredients": [
    {
      "ingredient_id": "11111111-1111-4111-8111-111111111111",
      "name": "Kentang Kupas",
      "base_unit": "kg",
      "ds_code": "B02",
      "default_unit_cost": null,
      "shelf_life_days": 7,
      "min_stock_threshold": 3.0,
      "current_stock": 2.5,
      "expiring_soon_qty": 1.0,
      "daily_history": [
        { "date": "2026-11-17", "used_qty": 4.2, "wasted_qty": 0.0, "in_qty": 10.0 },
        { "date": "2026-11-18", "used_qty": 5.1, "wasted_qty": 0.2, "in_qty": 0.0 }
      ]
    }
  ]
}
```

**Response `200 OK` (FastAPI → Express):**
```json
{
  "target_date": "2026-11-24",
  "recommendations": [
    {
      "ingredient_id": "11111111-1111-4111-8111-111111111111",
      "ingredient_name": "Kentang Kupas",
      "base_unit": "kg",
      "predicted_usage": 5.8,
      "recommended_buy_qty": 4.5,
      "prediction_source": "ai_model",
      "fallback_reason": null,
      "reasoning": "Pemakaian 7 hari terakhir naik; stok layak di bawah batas aman."
    }
  ],
  "metadata": {
    "model_name": "forest-3",
    "provider": "local-ml",
    "model_version": "stock-wita-h-minus-2-v1-forest-3-44d419cfc7",
    "latency_ms": 185,
    "ml_items": 1,
    "fallback_items": 0
  }
}
```
> **Aturan:** `predicted_usage` & `recommended_buy_qty` wajib `>= 0` (tidak boleh negatif/`NaN`). Field `metadata` wajib ada untuk dicatat ke tabel `ai_recommendations_history`.

Contoh request di atas hanya memperlihatkan dua hari. Payload tersebut menghasilkan fallback karena histori aktual belum cukup. Respons ML memperlihatkan bentuk hasil ketika data lengkap. Bila artefak hilang atau tidak kompatibel, FastAPI mengembalikan 503 `STOCK_MODEL_UNAVAILABLE` dan Express menjalankan fallback. Gunakan `model_loaded` dan `stock_model_version` dari health untuk kesiapan stok. Kolom `xai_provider_configured` melaporkan konfigurasi provider XAI secara terpisah.

---

### 3.3 `POST /internal/v1/xai-recap` — Rekap XAI 1 Arah *(Wajib MVP — Bukan Chatbot)*
Layanan **1 arah**: Express kirim ringkasan stok aktual, batch FIFO, waste 7 hari, & hasil prediksi; FastAPI balas ringkasan eksekutif dan penjelasan alasannya (*Explainable AI*).

**Request (Express → FastAPI):**
```json
{
  "target_date": "2026-11-24",
  "ingredient_id": null,
  "context": {
    "timezone": "Asia/Makassar",
    "current_date_wita": "2026-11-23",
    "budget_summary": {
      "total_items_to_buy": 1,
      "priced_items_count": 1,
      "unpriced_items_count": 0,
      "total_estimated_budget": 81000.00,
      "has_unpriced_items": false
    },
    "low_stock_ingredients": [
      { "ingredient_id": "11111111-1111-4111-8111-111111111111", "name": "Kentang Kupas", "current_stock": 2.5, "min_stock_threshold": 3.0, "base_unit": "kg", "unit_cost": 18000.00, "unit_cost_source": "ingredients.default_unit_cost" }
    ],
    "expiring_batches": [
      { "ingredient_id": "22222222-2222-4222-8222-222222222222", "ingredient_name": "Buncis Segar", "remaining_qty": 1.2, "base_unit": "kg", "remaining_days": 1, "expiry_status": "WARNING" }
    ],
    "recent_waste_7d": [
      { "ingredient_id": "33333333-3333-4333-8333-333333333333", "ingredient_name": "Tomat Segar", "wasted_qty": 0.6, "base_unit": "kg" }
    ],
    "predictions": [
      {
        "ingredient_id": "11111111-1111-4111-8111-111111111111",
        "ingredient_name": "Kentang Kupas",
        "base_unit": "kg",
        "predicted_usage": 5.8,
        "recommended_buy_qty": 4.5,
        "unit_cost": 18000.00,
        "estimated_subtotal": 81000.00,
        "price_available": true,
        "trend_pct": 15
      }
    ]
  }
}
```
> Jika `ingredient_id` diisi UUID, fokuskan `explanations` ke bahan tersebut; jika `null`, buat rekap menyeluruh. Jika `ingredients.default_unit_cost` kosong (`null`), Express mengirim `unit_cost: null`, `estimated_subtotal: null`, dan `price_available: false` (null-price guard).

**Response `200 OK` (FastAPI → Express):**
```json
{
  "executive_summary": "Disarankan beli Kentang Kupas (+4.5 kg) untuk besok dengan estimasi anggaran Rp81.000. Prioritaskan pakai Buncis Segar (sisa 1.2 kg, batas simpan 1 hari lagi) hari ini.",
  "budget_overview": {
    "total_items_to_buy": 1,
    "total_estimated_budget": 81000.00,
    "has_unpriced_items": false,
    "note": "Estimasi anggaran dihitung dari harga satuan acuan bahan baku."
  },
  "shopping_bullets": [
    {
      "ingredient_id": "11111111-1111-4111-8111-111111111111",
      "ingredient_name": "Kentang Kupas",
      "recommended_buy_qty": 4.5,
      "base_unit": "kg",
      "unit_cost": 18000.00,
      "estimated_subtotal": 81000.00,
      "price_available": true,
      "bullet_text": "Kentang Kupas: beli 4,5 kg x Rp18.000/kg = Rp81.000 — perkiraan pemakaian 5,8 kg (tren naik +15%)."
    }
  ],
  "priority_actions": [
    {
      "priority": "high",
      "title": "Pakai Buncis Segar lebih dulu hari ini",
      "detail": "Sisa 1.2 kg mendekati batas simpan (1 hari lagi).",
      "ingredient_id": "22222222-2222-4222-8222-222222222222"
    }
  ],
  "explanations": [
    {
      "ingredient_id": "11111111-1111-4111-8111-111111111111",
      "ingredient_name": "Kentang Kupas",
      "base_unit": "kg",
      "recommended_buy_qty": 4.5,
      "narrative": "Kebutuhan besok diperkirakan 5.8 kg (tren naik +15%), sedangkan stok layak saat ini hanya 2.5 kg (di bawah batas aman 3.0 kg).",
      "factors": [
        { "factor_name": "Tren pemakaian 7 hari", "impact": "+15%", "direction": "increase", "detail": "Pemakaian 3 hari terakhir meningkat." },
        { "factor_name": "Stok di bawah batas aman", "impact": "2.5 / 3.0 kg", "direction": "increase", "detail": "Di bawah batas minimum 3.0 kg." }
      ]
    }
  ],
  "guardrail_triggered": false,
  "guardrail_reason": null,
  "referenced_ingredients": ["Buncis Segar", "Kentang Kupas"],
  "metadata": {
    "model_name": "gemini-2.5-flash",
    "provider": "google",
    "prompt_version": "xai-v1.0",
    "latency_ms": 1180
  }
}
```
> **Aturan *Guardrail* (`AI-02`):** Seluruh nama bahan & angka **wajib bersumber dari `context`** (dilarang mengarang). Jika input kosong/anomali atau output melenceng, set `guardrail_triggered: true` dengan `guardrail_reason`: `"ungrounded_claim"` | `"out_of_domain"` | `"insufficient_context"`.

---

### 3.3b `POST /internal/v1/xai/finance` — XAI Keuangan Harian *(Batch 1 — Stateless JSON)*
Layanan **1 arah**: Express mengirim ringkasan `financial_records` pada `target_date` WITA dan baseline rata-rata harian 7 hari sebelumnya (`baseline_7d`); FastAPI membalas laporan staf keuangan virtual (`headline`, `staff_report_summary`, `highlights`, `notes_for_owner`, `data_status`, `guardrail_triggered`, `guardrail_reason`, `metadata`).

- Jika tidak ada transaksi pada `target_date` (`data_status: "empty"`) atau `baseline_7d.active_days_count < 2` (`data_status: "sparse"`), FastAPI melakukan short-circuit tanpa memanggil LLM dengan `guardrail_triggered: true` dan `guardrail_reason: "insufficient_context"`.

---

### 3.4 `POST /internal/v1/ocr` — Baca Foto Struk *(Opsional Fase I — Foto-Only)*
Dipanggil di latar belakang oleh Express (`202 Accepted` + `job_id`). **Hanya menerima foto** (`image/jpeg`, `image/png`, `image/webp`, maks. 5 MB); **PDF tidak didukung (`OCR-02 = N/A`)**.

**Request (Express → FastAPI):**
```json
{
  "job_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  "receipt_id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  "mime_type": "image/jpeg",
  "image_url": "https://<project>.supabase.co/storage/v1/object/sign/receipts/uuid.jpg?token=...",
  "known_ingredients": [
    { "id": "11111111-1111-4111-8111-111111111111", "name": "Kentang Kupas", "base_unit": "kg" }
  ]
}
```
> *Catatan:* Pengiriman foto bisa memakai `image_url` (Signed URL ≤ 5 menit, default) **atau** `image_base64` sesuai kenyamanan tim Gen AI.

**Response `200 OK` (FastAPI → Express):**
```json
{
  "receipt_id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  "receipt_date": "2026-11-23",
  "items": [
    {
      "raw_name": "Kentang Lokal",
      "matched_ingredient_id": "11111111-1111-4111-8111-111111111111",
      "matched_name": "Kentang Kupas",
      "qty": 5.0,
      "unit": "kg",
      "unit_price": 18000,
      "subtotal": 90000,
      "confidence": 0.94
    }
  ],
  "total_amount": 90000,
  "needs_manual_review": false,
  "metadata": {
    "model_name": "vision-ocr-v1",
    "provider": "google",
    "latency_ms": 2840
  }
}
```
> **Penting:** FastAPI tidak langsung menyimpan ke tabel stok/keuangan. Express menampilkan hasil ini ke pemilik dulu untuk dikonfirmasi via `POST /api/v1/ai/ocr/{receipt_id}/confirm`.

---

## 4. Format Error Standar (FastAPI → Express)

```json
{
  "code": "OCR_UNREADABLE",
  "message": "Foto struk buram atau tidak terbaca.",
  "details": []
}
```

| HTTP | `code` | Reaksi Express |
| :-: | :--- | :--- |
| `400` | `INVALID_INPUT` | Payload tidak valid |
| `401` | `INVALID_INTERNAL_KEY` | `X-Internal-Api-Key` salah/kosong |
| `422` | `OCR_UNREADABLE` | Foto buram (`OCR-04`); status diset `failed` (boleh unggah ulang) |
| `422` | `INSUFFICIENT_HISTORY` | Histori kurang → Express jalankan *statistical fallback* |
| `429` | `UPSTREAM_RATE_LIMIT` | Kuota AI habis → Express jalankan fallback / balas `429` |
| `500`/`503` | `MODEL_UNAVAILABLE` / `INTERNAL_AI_ERROR` | Express hitung *circuit breaker* & jalankan fallback (`AI-03`) |

---

## 5. Yang Bebas Disesuaikan Sebelum *Contract Freeze*

1. Pola akses data: tetap *stateless* terima JSON (default) atau butuh akses DB `READ-ONLY`?
2. Input OCR: lebih nyaman `image_url` (default) atau `image_base64`?
3. Field tambahan di `/predict`, `/xai-recap`, atau `/ocr` setelah menerima dataset dari tim Data Science.
