# Machine Learning Prediksi Stok

[Kembali ke README utama](../README.md)

Dokumen ini membahas secara lengkap perancangan, sumber data, *data preparation*, rekayasa fitur, pencegahan kebocoran data (*data leakage*), metodologi validasi, perbandingan 6 kandidat model, metrik akurasi per bahan, grafik evaluasi, logika konversi ke saran belanja, serta pengujian *end-to-end* untuk fitur **ML Prediksi Stok** (`POST /internal/v1/predict`).

---

## 1. Tujuan dan Ruang Lingkup

Pemilik UMKM Lapak Steak sebelumnya memperkirakan kebutuhan belanja bahan segar untuk siklus mingguan secara manual. Cara ini berisiko menimbulkan kelebihan stok (*overstock*) yang berujung pada bahan busuk (*waste*) atau kekurangan stok (*stockout*) pada hari ramai.

Layanan `POST /internal/v1/predict` (router [`app/routers/predict.py`](../app/routers/predict.py), service [`app/services/predict.py`](../app/services/predict.py)) bertugas:
1. **Memprediksi kebutuhan pemakaian harian** (horizon: hari besok `H`, zona waktu WITA / `Asia/Makassar`) untuk **5 bahan baku segar utama** dalam satuan kilogram (`kg`):
   - `B01` — **Ayam Fillet**
   - `B02` — **Kentang**
   - `B03` — **Buncis**
   - `B04` — **Wortel**
   - `B05` — **Tomat**
2. **Mengonversi prediksi pemakaian menjadi rekomendasi jumlah belanja (`recommended_buy_qty`)** secara deterministik dengan mempertimbangkan stok layak pakai (FIFO), stok hampir kedaluwarsa, batas minimum, dan *safety stock*.
3. **Menyediakan *fallback* statistik per bahan** apabila sebuah bahan berada di luar cakupan `B01-B05` (misalnya minuman kemasan) atau belum memiliki histori observasi yang memadai (*cold-start*).

---

## 2. Sumber Data dan Transparansi Dataset

> **Catatan Transparansi (Label Data):** Evaluasi model pada dokumen ini menggunakan **dataset simulasi terkalibrasi** dari tim Data Science (`complete@e63d788`, SHA-256: `44d419cfc74bfb8143b5dd5d41399e235930191380737f5614409b8d559282d6`). Karena buku catatan asli UMKM hanya memuat 34 hari penjualan tanpa pencatatan stok harian lengkap, tim Data Science membangun dataset 6 bulan (**1 Juni – 30 November 2026**, 183 hari) yang dikalibrasi dari menu, harga, takaran resep (BOM), komposisi penjualan asli, serta harga beli bahan dari pemilik. Oleh karena itu, seluruh metrik dilaporkan sebagai **evaluasi prototipe**, bukan klaim akurasi operasional penuh pada data riil jangka panjang.

Detail artefak model terpaket tercatat di [`artifacts/stock/manifest.json`](../artifacts/stock/manifest.json):
- `model_name`: `forest-3`
- `model_version`: `stock-wita-h-minus-2-v1-forest-3-44d419cfc7`
- `feature_version`: `wita-h-minus-2-v1`
- `sklearn_version`: `1.7.2`
- `seed`: `42`

---

## 3. Data Preparation dan Rekayasa Fitur

Seluruh logika rekayasa fitur dipakai bersama antara proses pelatihan ([`training/train_stock.py`](../training/train_stock.py)) dan inferensi produksi ([`app/services/stock_features.py`](../app/services/stock_features.py)) agar terhindar dari *training-serving skew*.

### 3.1 Strategi Pencegahan Kebocoran Data (*Anti-Leakage*)

1. **Batas Histori `H-2` WITA:** Saat memprediksi kebutuhan hari target `H`, fitur lag dan rata-rata bergerak hanya boleh membaca histori hari lengkap hingga **`H-2`**. Hari `H-1` sengaja dikecualikan karena pada saat prediksi dijalankan (misalnya malam/pagi sebelum tutup hari), transaksi hari tersebut mungkin belum selesai dicatat.
2. **Pemisahan Hari Kosong vs Nol Murni:** Hari tanpa catatan transaksi tidak diisi nol sembarangan (*missing* tetap diperlakukan sebagai tidak lengkap), sedangkan nilai `0.0` pada hari operasional teramati dipertahankan sebagai nol murni.
3. **Eliminasi Variabel Pasca-Kejadian:** Fitur seperti bobot resep harian, jumlah porsi terjual hari target, biaya, atau sisa stok hari target dikeluarkan sepenuhnya karena tidak tersedia sebelum hari target berakhir.
4. **Penandaan Nilai Terimputasi:** Dalam evaluasi ([`train_stock.py`](../training/train_stock.py)), skrip juga membaca penanda `imputasi` dari `mutasi_stok_bersih.csv` untuk melaporkan metrik baik pada seluruh data (`all`) maupun khusus observasi murni tanpa imputasi (`excluding_imputed`).

### 3.2 Sepuluh Fitur Input (`wita-h-minus-2-v1`)

| No | Nama Fitur | Definisi / Rumus (Relatif terhadap Target `H`) |
| :---: | :--- | :--- |
| 1 | `weekday` | Indeks hari dalam minggu untuk `H` (`0` = Senin ... `6` = Minggu). |
| 2 | `weekend` | Biner `1` jika `H` Sabtu/Minggu, selain itu `0`. |
| 3 | `payday` | Biner `1` jika tanggal `H` >= 25 atau <= 3 (periode gajian), selain itu `0`. |
| 4 | `lag_2` | Pemakaian pada `H-2` (hari lengkap terakhir). |
| 5 | `lag_7` | Pemakaian pada `H-7` (hari yang sama minggu lalu). |
| 6 | `lag_14` | Pemakaian pada `H-14` (hari yang sama 2 minggu lalu). |
| 7 | `mean_7` | Rata-rata pemakaian 7 hari lengkap terakhir (`H-2` s.d. `H-8`). |
| 8 | `mean_14` | Rata-rata pemakaian 14 hari lengkap terakhir (`H-2` s.d. `H-15`). |
| 9 | `sd_7` | Simpangan baku sampel pemakaian 7 hari lengkap terakhir (`H-2` s.d. `H-8`). |
| 10 | `weekday_mean_4` | Rata-rata pemakaian hari sejenis selama 4 minggu terakhir (`H-7, H-14, H-21, H-28`). |

### 3.3 Syarat Kelayakan Inferensi ML

Model ML hanya dijalankan untuk suatu bahan jika seluruh syarat berikut terpenuhi pada histori hingga `H-2`:
- Tersedia **14 hari lengkap berturut-turut** tanpa nilai hilang, negatif, atau *non-finite*.
- Terdapat minimal **3 hari dengan pemakaian positif (`> 0`)** dalam 14 hari tersebut.
- Tersedia minimal **2 observasi hari sejenis** dalam 4 minggu terakhir.

Jika salah satu syarat tidak terpenuhi, sistem otomatis mengalihkan bahan tersebut ke *fallback* statistik tanpa menghentikan seluruh permintaan.

---

## 4. Metodologi Validasi dan Kandidat Model

### 4.1 Pembagian Data Kronologis (*Time-Series Split*)

Kami melarang *random split* karena akan membocorkan informasi masa depan ke masa lalu. Data dibagi secara kronologis ketat:

| Tahap | Rentang Tanggal | Keterangan |
| :--- | :--- | :--- |
| **Awal Latih (`TRAIN_START`)** | `15 Juni 2026` | Memastikan histori awal 14 hari (`1-14 Juni 2026`) tersedia penuh untuk membangun fitur. |
| **Validasi Fold 1** | `1 – 31 Agustus 2026` | Dilatih dari data `15 Juni – 30 Juli 2026` (`cutoff H-2`). |
| **Validasi Fold 2** | `1 – 30 September 2026` | Dilatih dari data `15 Juni – 30 Agustus 2026` (*expanding window*). |
| **Validasi Fold 3** | `1 – 31 Oktober 2026` | Dilatih dari data `15 Juni – 29 September 2026` (*expanding window*). |
| **Uji Holdout Retrospektif** | `1 – 30 November 2026` | 30 hari x 5 bahan = **150 pasangan bahan-tanggal**. Model akhir dilatih hingga `30 Oktober 2026`. |

### 4.2 Enam Kandidat Model yang Dibandingkan

| Nama Model | Jenis | Konfigurasi Utama |
| :--- | :--- | :--- |
| `ds-weekday` | Baseline DS | Rata-rata hari sejenis selama 4 minggu terakhir (`weekday_baseline`). |
| `mean-7` | Baseline Statistik | Rata-rata bergerak 7 hari lengkap terakhir (`H-2` s.d. `H-8`). |
| `ridge-1` | Regresi Linear | `StandardScaler + Ridge(alpha=1.0)` per bahan. |
| `ridge-10` | Regresi Linear | `StandardScaler + Ridge(alpha=10.0)` per bahan. |
| **`forest-3`** | **Ensemble Tree (Terpilih)** | `RandomForestRegressor(n_estimators=100, max_depth=3, min_samples_leaf=5, random_state=42)` per bahan. |
| `forest-5` | Ensemble Tree | `RandomForestRegressor(n_estimators=100, max_depth=5, min_samples_leaf=5, random_state=42)` per bahan. |

Aturan pemilihan model dikunci sebelum melihat periode uji November: kandidat dipilih berdasarkan **rata-rata MAE validasi bergulir (Agt-Okt) terendah**, dengan RMSE validasi sebagai pemecah seri.

---

## 5. Hasil Evaluasi dan Metrik Akurasi

Semua angka di bawah bersumber langsung dari [`experiment/notebooks/results/stock/metrics.json`](../experiment/notebooks/results/stock/metrics.json) (satuan: **kg per bahan per hari**).

### 5.1 Perbandingan 6 Kandidat Model

| Model / Konfigurasi | MAE Validasi (Agt-Okt) | RMSE Validasi (Agt-Okt) | MAE Uji (Nov) | RMSE Uji (Nov) | Bias Uji (Nov) | WAPE Uji (Nov) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `ds-weekday` (Baseline DS) | 0,16253 | 0,28438 | 0,18017 | 0,34047 | +0,00883 | 42,11% |
| `mean-7` | 0,16258 | 0,28830 | 0,17138 | 0,32225 | +0,00210 | 40,05% |
| `ridge-1` | 0,15841 | 0,28085 | 0,16670 | 0,29403 | -0,05033 | 38,96% |
| `ridge-10` | 0,15407 | 0,27358 | **0,16346** | **0,29014** | -0,04699 | **38,20%** |
| **`forest-3` (Model Terpilih)** | **0,15172** | **0,27340** | 0,16532 | 0,30149 | -0,04570 | 38,64% |
| `forest-5` | 0,15252 | 0,27482 | 0,16833 | 0,30348 | -0,04806 | 39,34% |

**Temuan Utama:**
- **`forest-3` terpilih** karena memperoleh **MAE validasi bergulir terendah (`0,15172 kg`)** dan **RMSE validasi terendah (`0,27340 kg`)**. Kedalaman pohon dangkal (`max_depth=3`, `min_samples_leaf=5`) membantu mencegah *overfitting* pada ukuran data harian yang terbatas.
- Pada uji holdout November 2026, `forest-3` menurunkan kesalahan **MAE sebesar 8,2% (`0,18017 -> 0,16532 kg`)** dan **RMSE sebesar 11,5% (`0,34047 -> 0,30149 kg`)** dibandingkan `ds-weekday` (Baseline DS), dengan `0` baris *fallback*.
- Secara jujur kami catat bahwa pada bulan November secara tunggal, `ridge-10` mencatat MAE sedikit lebih rendah (`0,16346 kg`) dibanding `forest-3` (`0,16532 kg`), namun artefak terpaket tetap mengikuti kebijakan seleksi validasi pra-uji.

![Perbandingan MAE dan RMSE 6 kandidat model prediksi stok](images/ml/perbandingan-model-mae-rmse.png)

### 5.2 Stabilitas `forest-3` Lintas Periode (Termasuk vs Tanpa Data Imputasi)

| Periode | `n` (all) | MAE (`all`) | RMSE (`all`) | WAPE (`all`) | `n` (tanpa imputasi) | MAE (tanpa imputasi) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| Validasi — Agustus 2026 | 155 | 0,16093 | 0,30906 | 37,23% | 152 | 0,16289 |
| Validasi — September 2026 | 150 | 0,15946 | 0,27415 | 46,08% | 148 | 0,16000 |
| Validasi — Oktober 2026 | 155 | 0,13477 | 0,23698 | 34,28% | 151 | 0,13468 |
| Uji Holdout — November 2026 | 150 | 0,16532 | 0,30149 | 38,64% | 147 | 0,16700 |

Selisih antara metrik keseluruhan (`all`) dan khusus observasi murni tanpa imputasi (`excluding_imputed`) sangat kecil (sekitar `0,0001 – 0,0020 kg`), menunjukkan performa model tidak ditopang secara artifisial oleh baris hasil imputasi.

### 5.3 Evaluasi Per Bahan pada Uji Holdout November 2026 (`forest-3`)

| Kode | Nama Bahan | `n` | MAE (kg/hari) | RMSE (kg/hari) | Bias (kg/hari) | WAPE (%) |
| :---: | :--- | ---: | ---: | ---: | ---: | ---: |
| `B01` | Ayam Fillet | 30 | 0,48677 | 0,62834 | -0,16049 | 34,91% |
| `B02` | Kentang | 30 | 0,15313 | 0,18472 | -0,00964 | 60,37% |
| `B03` | Buncis | 30 | 0,08470 | 0,11205 | -0,02486 | 35,94% |
| `B04` | Wortel | 30 | 0,08466 | 0,11197 | -0,03096 | 36,03% |
| `B05` | Tomat | 30 | 0,01735 | 0,02132 | -0,00256 | 83,97% |

*Catatan interpretasi:* Bias negatif ringan pada hampir semua bahan menjelaskan mengapa lapisan konversi belanja menambahkan *safety stock* (`1,28 x pstdev`). **Tomat (`B05`)** mencatat WAPE tinggi (`83,97%`) bukan karena kesalahan kilogram besar — MAE-nya justru paling kecil (`0,01735 kg` atau ~17 gram/hari) — melainkan karena volume pemakaiannya sangat kecil (~20 g/hari) dan bersifat sporadis (hanya dipakai menu burger).

![Evaluasi aktual vs prediksi per bahan model forest-3 pada uji November 2026](images/ml/evaluasi-per-bahan-november.png)

### 5.4 Tampilan Hasil Prediksi di Aplikasi

![Halaman Prediksi Belanja di aplikasi Lapak Steak yang menampilkan label Model ML dan Estimasi statistik](images/ml/prediksi-belanja-ml.png)

*Tangkapan layar antarmuka Prediksi Belanja Lapak Steak. Setiap baris saran belanja secara transparan menampilkan asal perhitungan — badge **Model ML** untuk bahan yang lolos syarat inferensi `forest-3` dan **Estimasi statistik** untuk bahan yang dialihkan ke jalur cadangan — terhubung langsung dengan panel [Rekap XAI Daftar Belanja](xai.md).*

---

## 6. Konversi Prediksi Pemakaian ke Rekomendasi Belanja

Prediksi pemakaian (`usage`) diubah menjadi jumlah rekomendasi belanja (`recommended_buy_qty`) secara deterministik pada fungsi `recommended_buy` di [`app/services/predict.py`](../app/services/predict.py):

```text
safety_stock   = 1,28 x pstdev(daily_values)   # 0 jika histori < 2 hari (target ~90% service level)
required_stock = max(min_stock_threshold, usage + safety_stock)
usable_stock   = max(0, current_stock - expiring_soon_qty)
raw_buy_qty    = max(0, required_stock - usable_stock)
```

Pembulatan ke atas (`ceil`) menyesuaikan jenis satuan dasar:
- Satuan curah (`kg`, `kilogram`, `liter`, `l`): kelipatan **`0,5`**.
- Satuan diskrit (`pcs`, `pack`, `butir`, dll.): kelipatan **`1`**.

Nilai keluaran selalu dipastikan non-negatif (`>= 0`) dan bebas `NaN`/`Infinity`.

---

## 7. Integritas Artefak, Fallback, dan Uji End-to-End

### 7.1 Validasi Artefak saat Startup

Saat FastAPI mulai berjalan (`lifespan` di [`app/main.py`](../app/main.py)), `get_stock_model()` melakukan pemeriksaan ketat terhadap `artifacts/stock/`:
1. Mencocokkan `feature_version`, urutan `features`, cakupan 5 `ingredients`, `base_unit == "kg"`, dan versi `scikit-learn == 1.7.2`.
2. Memverifikasi *checksum* SHA-256 `model.joblib` terhadap `manifest.json`.
3. Menjalankan **deterministic probe** (satu prediksi acuan) dan memastikan selisih hasil `< 1e-9`.

### 7.2 Fallback Per Bahan dan Ketahanan Layanan

- **Fallback Statistik (`fallback_usage`):** Mengambil rata-rata hari sejenis dalam 4 minggu terakhir -> jika tidak tersedia, rata-rata hari aktif (`> 0`) -> jika histori kosong, `0,25 x min_stock_threshold`. Alasan *fallback* dikembalikan secara eksplisit pada `fallback_reason` (`unsupported_cutoff`, `ingredient_out_of_scope`, `insufficient_history`, atau `invalid_prediction`).
- **Hasil Uji End-to-End ([`experiment/notebooks/results/stock/e2e.json`](../experiment/notebooks/results/stock/e2e.json)):**
  - **Skenario Campuran (*Mixed*):** `Kentang` diprediksi oleh model ML (`0,268 kg`), sementara `Fanta` (`pcs`) dialihkan ke *fallback* statistik (`ingredient_out_of_scope`) dan tersimpan ke `ai_recommendations_history`.
  - **Smart Cache:** Permintaan berulang mengembalikan `history_id` yang sama, termasuk saat layanan FastAPI dihentikan.
  - **Outage & Recovery:** Saat FastAPI dimatikan, *circuit breaker* di *backend* terbuka setelah `2` kegagalan berturut-turut dan tetap merespons HTTP `200` dengan *fallback* (tidak di-cache). Setelah FastAPI dinyalakan kembali dan jendela waktu maju `61` detik, layanan otomatis pulih ke `ai_model`.
  - **PostgreSQL Test Suite:** `11 / 11` skenario pengujian lulus.

---

## 8. Reproduksibilitas dan Keterbatasan

Untuk melatih ulang model, memperbarui artefak `artifacts/stock/`, dan menghasilkan ulang `metrics.json` serta `predictions.csv`:

```bash
python -m training.train_stock --data <path/ke/stok_harian.csv>
```

Ringkasan evaluasi interaktif juga tersedia pada notebook [`experiment/notebooks/stock_forecast.ipynb`](../experiment/notebooks/stock_forecast.ipynb) dan unit test layanan pada [`tests/test_predict.py`](../tests/test_predict.py).

**Keterbatasan yang Perlu Diketahui:**
- Evaluasi menggunakan data simulasi terkalibrasi (`complete@e63d788`) dan periode uji November 2026 bersifat retrospektif.
- Model ML saat ini hanya mencakup 5 bahan baku segar berfrekuensi tinggi (`B01-B05`). Pengumpulan mutasi stok riil jangka panjang dari operasional Lapak Steak diperlukan untuk pelatihan ulang dan validasi generalisasi pada kondisi nyata.
