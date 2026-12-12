# Panduan Agentic Coding: Fitur ML Prediksi Stok (`POST /internal/v1/predict`)

Dokumen ini adalah spesifikasi dan instruksi kerja untuk **tim ML (dan AI coding agent)** agar proses **pembuatan model ML**, **format output ML**, dan **integrasi ke layanan `ai/` (FastAPI)** selaras 100% dengan sistem `backend/` (Express) dan fitur XAI yang sudah berjalan di repositori `lapak-steak`.

> **Cara pakai untuk agentic coding:** Sertakan atau referensikan file ini sebagai konteks utama sebelum meminta coding agent membuat pipeline training, inference service, schema Pydantic, router FastAPI, atau unit test.

---

## 1. Posisi Fitur ML dalam Arsitektur Sistem

Alur end-to-end yang sudah terimplementasi di `backend/` dan `ai/`:

```text
Frontend (React)
   |  POST /api/v1/ai/predict
   v
Backend (Express.js - Satu Pintu Auth, Cache, DB Write, & Fallback)
   |  1. Cek Smart Cache di tabel `ai_recommendations_history`
   |  2. Jika miss / force_refresh=true -> query context 56 hari dari Supabase
   |  3. POST http://127.0.0.1:8000/internal/v1/predict (header: X-Internal-Api-Key)
   v
AI Service (FastAPI Python 3.13 - repo `ai/`)
   |  4. Validasi header internal + payload Pydantic
   |  5. Jalankan inferensi model ML (stateless dari JSON payload)
   |  6. Kembalikan JSON recommendations + metadata
   v
Backend (Express.js)
   |  7. Normalisasi angka -> simpan ke `ai_recommendations_history` (`source: "ai_model"`)
   |  8. Jika FastAPI gagal/timeout (25 dtk) -> circuit breaker + `statistical_fallback`
   |  9. Output prediksi ini juga menjadi input untuk fitur `POST /internal/v1/xai-recap`
```

### Aturan Arsitektur Wajib
1. **Stateless terhadap Database:** Layanan `ai/` **tidak** melakukan koneksi atau `INSERT/UPDATE/DELETE` ke Supabase. Semua data bahan baku, stok saat ini, batch hampir kadaluarsa, dan histori harian 56 hari dikirim langsung oleh Express lewat JSON request.
2. **Satu Pintu dari Express:** Browser tidak pernah memanggil FastAPI secara langsung (`CORS allow_origins=[]` sudah aktif di `ai/app/main.py`).
3. **Zero-Emoji & Minimal Diff:** Dilarang keras menaruh emoticon/emoji di dalam kode, komentar, log, ataupun string output/reasoning. Gunakan kode minimal, bersih, dan ikuti pola yang sudah ada di `ai/app/`.

---

## 2. Kontrak Input & Output (`/internal/v1/predict`)

Kontrak ini merujuk langsung pada implementasi nyata di `backend/src/services/ai/repositories/aiRepository.js` (`getPredictionIngredientsContext`) dan `backend/src/services/ai/controller/aiController.js` (`executePrediction`).

### 2.1 Header Wajib
Setiap request dari Express menyertakan:
- `Content-Type: application/json`
- `X-Internal-Api-Key`: diverifikasi menggunakan `Depends(verify_internal_request)` dari `app/core/security.py`.
- `X-Request-Id`: UUID v4 (echo kembali di header response `X-Request-Id`).

### 2.2 Request Payload (Express -> FastAPI)

Express mengirim payload untuk seluruh bahan baku aktif (`i.is_active = true`) atau subset sesuai `ingredient_ids`, dengan histori mutasi stok **56 hari terakhir (8 minggu)** dalam zona waktu **`Asia/Makassar` (WITA, UTC+8)**:

```json
{
  "target_date": "2026-11-24",
  "timezone": "Asia/Makassar",
  "ingredients": [
    {
      "ingredient_id": "11111111-1111-4111-8111-111111111111",
      "name": "Kentang Kupas",
      "base_unit": "kg",
      "shelf_life_days": 7,
      "min_stock_threshold": 3.0,
      "default_unit_cost": 18000.0,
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

**Catatan Penting tentang Data Input:**
- `daily_history` hanya berisi tanggal yang memiliki mutasi pada rentang `[target_date - 56 hari, target_date - 1 hari]` (bisa ada tanggal yang terlewat jika tidak ada transaksi/mutasi, atau array kosong `[]` untuk bahan baru). Model/preprocessing **wajib** melakukan reindexing/zero-fill tanggal yang kosong jika membutuhkan deret waktu kontinu.
- `default_unit_cost` bisa bernilai `null` jika harga master belum diisi. Field ini dikirim oleh Express; schema Pydantic di FastAPI harus menerima `float | None = None` agar tidak gagal validasi.
- `current_stock`: total `remaining_qty` dari batch yang belum kadaluarsa (`expired_at > NOW()`).
- `expiring_soon_qty`: total `remaining_qty` dari batch yang kadaluarsa pada rentang `(NOW(), target_date + 1 hari akhir WITA]`.

### 2.3 Response Payload (FastAPI -> Express, HTTP `200 OK`)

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
      "confidence": 0.86,
      "reasoning": "Pemakaian 7 hari terakhir naik; stok layak di bawah batas aman."
    }
  ],
  "metadata": {
    "model_name": "demand-model-v1",
    "provider": "local-ml",
    "model_version": "1.0.0",
    "latency_ms": 185
  }
}
```

**Aturan Ketat Output ML:**
1. **Kelengkapan Item:** Kembalikan 1 objek rekomendasi untuk setiap `ingredient_id` yang dikirim pada request `ingredients` (jangan hilangkan bahan yang `recommended_buy_qty = 0`, karena Express dan UI tetap menampilkan daftar prediksi pemakaiannya).
2. **Validitas Numerik:**
   - `predicted_usage >= 0` dan `recommended_buy_qty >= 0`.
   - Dilarang keras mengembalikan `NaN`, `Infinity`, `-Infinity`, atau angka negatif.
   - Pembulatan kuantitas maksimal **3 angka desimal** (`round(val, 3)`).
   - `confidence` berada pada rentang `[0.0, 1.0]` (atau `null` jika tidak tersedia).
3. **Field `reasoning`:** String ringkas berbahasa Indonesia yang jelas, berbasis angka/fakta dari input, tanpa emoji.
4. **Field `metadata`:** Wajib menyertakan `model_name`, `provider` (misal `"local-ml"`), `model_version`, dan `latency_ms` (integer >= 0). Nilai ini disimpan oleh Express ke kolom tabel `ai_recommendations_history`.

### 2.4 Format Error Standar

Jika terjadi error yang disengaja, gunakan `AppError` dari `app/core/errors.py` (format: `{"code": "...", "message": "...", "details": []}`):
- `400 INVALID_INPUT`: Otomatis ditangani `RequestValidationError` handler di `errors.py`.
- `401 INVALID_INTERNAL_KEY`: Otomatis ditangani `verify_internal_request`.
- `422 INSUFFICIENT_HISTORY`: Jika seluruh payload kosong/tidak dapat diproses (catatan: jika hanya sebagian bahan yang historinya tipis, jangan gagalkan seluruh request dengan 422; gunakan fallback per bahan agar bahan lain tetap mendapat prediksi ML).
- `500 INTERNAL_AI_ERROR` / `503 MODEL_UNAVAILABLE`: Jika artifact model gagal dimuat. Express akan menangkap error ini dan menjalankan `statisticalFallback.js` secara otomatis.

---

## 3. Pedoman Pembuatan Model ML (Training & Business Logic)

Agar model ML yang dibuat di notebook/eksperimen langsung siap pakai di produksi (`ai/`):

### 3.1 Target & Granularitas Prediksi
- **Target utama model ML:** Memprediksi **`predicted_usage`** (jumlah pemakaian bahan baku dalam `base_unit`) untuk `target_date` (1 hari target ke depan, H+1 atau tanggal yang diminta).
- **Fitur yang aman dipakai saat inference (wajib tersedia di payload request):**
  - Fitur kalender dari `target_date`: `day_of_week` (Senin-Minggu), `is_weekend`, `day_of_month`, `month`.
  - Fitur lag & rolling dari `daily_history.used_qty` (setelah zero-fill 56 hari): `lag_1`, `lag_7`, `rolling_mean_7d`, `rolling_mean_14d`, `rolling_mean_28d`, `rolling_std_7d`, `same_weekday_mean_4w`.
  - Fitur waste & restock: `wasted_qty` 7 hari terakhir, rasio waste terhadap pemakaian.
  - Fitur metadata bahan: `shelf_life_days`, `min_stock_threshold`, `base_unit` (atau encoding per `ingredient_id` / global model dengan fitur statistik).
  - **Peringatan Leakage:** Jangan melatih model dengan fitur yang tidak dikirim oleh Express saat inference (misal data cuaca eksternal atau detail transaksi kasir real-time yang tidak ada di payload `/internal/v1/predict`), kecuali Anda juga memperbarui kontrak Express.

### 3.2 Konversi `predicted_usage` -> `recommended_buy_qty` (Business Rule)
Prediksi pemakaian (`predicted_usage`) harus diterjemahkan menjadi saran belanja (`recommended_buy_qty`) dengan memperhitungkan kondisi stok FIFO saat ini agar selaras dengan `backend/src/utils/statisticalFallback.js`:

1. **Stok layak pakai:**
   `usable_stock = max(0.0, current_stock - expiring_soon_qty)`
   *(Stok yang akan kadaluarsa dalam 1 hari ke depan tidak dihitung sebagai stok aman untuk besok).*
2. **Safety stock & kebutuhan minimum:**
   Pertimbangkan `min_stock_threshold` dan variabilitas pemakaian (misal `safety_stock = z * std * sqrt(cycle)` dengan batas siklus aman `<= max(1, shelf_life_days - 1)` agar bahan cepat busuk tidak dibeli berlebihan).
3. **Saran belanja:**
   `raw_buy_qty = max(0.0, required_stock - usable_stock)`
   Bulatkan sesuai satuan (`kg`/`liter`: kelipatan wajar atau maks 3 desimal; `pcs`/`butir`/`bungkus`: bilangan bulat ke atas/terdekat jika perlu).

### 3.3 Penanganan Cold-Start & Histori Tipis
- Jika sebuah bahan baru ditambahkan dan `daily_history` kosong atau hari aktif `< 3`:
  - Jangan kembalikan error 500 atau `NaN`.
  - Gunakan rule fallback internal per-item (misalnya `same_weekday_mean` -> `active_mean` -> `0.25 * min_stock_threshold`) dengan `confidence` lebih rendah (misal `0.5`).
- Jika artifact model (`.joblib` / `.pkl` / `.json`) dimuat saat startup aplikasi, pastikan startup tetap cepat dan gagal dengan pesan jelas jika file artifact hilang, serta update status `model_loaded` di `/internal/v1/health` bila relevan.

---

## 4. Struktur Integrasi di Repo `ai/`

Ikuti struktur folder `ai/app/` yang sudah dipakai oleh fitur XAI (`xai_recap` dan `xai_finance`):

| Komponen | Lokasi File Target | Tanggung Jawab |
| :--- | :--- | :--- |
| **Artifact Model** | `ai/app/models/` (atau `ai/artifacts/`) | Menyimpan file model terlatih (misal `.joblib`/`.json`) dan metadata versi model. |
| **Pydantic Schemas** | `ai/app/schemas/predict.py` | Mendefinisikan `PredictRequest`, `IngredientPredictInput`, `DailyHistoryItem`, `PredictResponse`, `RecommendationItem`, `PredictMetadata`. |
| **Service / Inference** | `ai/app/services/predict.py` | Memuat model (singleton / `@lru_cache`), membangun fitur dari `daily_history`, menjalankan inferensi + fallback cold-start, menghitung `recommended_buy_qty`, memastikan tidak ada `NaN`/negatif. |
| **Router FastAPI** | `ai/app/routers/predict.py` | Mendefinisikan `APIRouter(prefix="/internal/v1", tags=["Predict"])` dengan endpoint `@router.post("/predict", response_model=PredictResponse)` dan `Depends(verify_internal_request)`. |
| **Registrasi App** | `ai/app/main.py` | Menambahkan `app.include_router(predict_router)` pada `create_app()`. |
| **Dependencies** | `ai/requirements.txt` | Tambahkan library ML yang benar-benar dipakai saat inference saja (misal `scikit-learn`, `numpy`, `joblib`, `lightgbm`). Hindari dependency berat yang hanya untuk notebook eksplorasi (seperti `matplotlib`, `seaborn`, `jupyter`). |
| **Unit & Contract Test** | `ai/tests/test_predict.py` | Menguji endpoint via `fastapi.testclient.TestClient`. |

---

## 5. Sinkronisasi dengan Fitur Lain (XAI & Backend)

1. **Dampak ke `/internal/v1/xai-recap`:**
   Express (`buildRecapPredictionsAndBudget`) akan membaca `recommendations` hasil `/internal/v1/predict` yang tersimpan di cache DB, menghitung `estimated_subtotal = recommended_buy_qty * default_unit_cost`, lalu mengirimkannya ke `/internal/v1/xai-recap`. Pastikan `ingredient_id`, `predicted_usage`, dan `recommended_buy_qty` konsisten dan akurat.
2. **Timeout Budget:**
   Express membatasi timeout `/internal/v1/predict` selama **25 detik** (`AI_TIMEOUT_MS`). Targetkan latency inferensi `< 500 ms` untuk ~20-100 bahan baku agar tidak pernah memicu circuit breaker.
3. **Env & Config:**
   Jika membutuhkan path model atau parameter konfigurasi baru, tambahkan ke `ai/app/core/config.py` (`Settings`) dan `ai/.env.example` dengan nilai default yang aman.

---

## 6. Checklist Verifikasi Agentic Coding (Definition of Done)

Sebelum menganggap integrasi ML selesai, AI coding agent / developer **wajib** memastikan dan menjalankan hal berikut:

- [ ] **Schema & Auth:** Request tanpa `X-Internal-Api-Key` atau key salah mengembalikan HTTP `401` dengan `code: "INVALID_INTERNAL_KEY"`.
- [ ] **Payload Realism:** Test menerima payload persis seperti yang dikirim Express (termasuk field `default_unit_cost: null`, `daily_history: []`, dan tanggal bolong).
- [ ] **Output Invariants:**
  - Jumlah item di `recommendations` sama dengan jumlah `ingredients` di request.
  - Semua `predicted_usage >= 0` dan `recommended_buy_qty >= 0` (tidak ada `NaN` atau `null`).
  - `metadata` berisi `model_name`, `provider`, `model_version`, `latency_ms`.
- [ ] **Cold-Start Safety:** Bahan dengan histori 0 hari atau `< 3` hari tidak menyebabkan error `500`.
- [ ] **Automated Tests Pass:** Jalankan `pytest` di direktori `ai/` (termasuk `test_predict.py`, `test_xai_recap.py`, dan `test_xai_finance.py`) dan pastikan seluruh test lulus tanpa warning/error regresi.
- [ ] **End-to-End Check (Opsional Lokal):** Jalankan `uvicorn app.main:app --port 8000` lalu uji hit melalui Express (`POST /api/v1/ai/predict` dengan `force_refresh: true`) dan pastikan di tabel `ai_recommendations_history` tercatat `source = "ai_model"`.
