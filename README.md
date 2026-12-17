# Lapak Steak AI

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
