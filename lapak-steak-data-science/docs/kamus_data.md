# Kamus Data — Data Science Lapak Steak (A26-CS033)

> **Label: SIMULASI.** Seluruh dataset berasal dari `src/generate_dummy_data.py` dan diolah oleh notebook `01` dan `02`.
> Format umum: CSV UTF-8, pemisah koma, tanggal `YYYY-MM-DD`, berat dalam **kg**, uang dalam **Rupiah (Rp)**.

## Daftar dataset

| File | Baris | Satu baris = | Dibuat oleh | Dipakai oleh |
|---|---|---|---|---|
| `data/raw/master_bahan.csv` | 5 | 1 bahan | asumsi tim | semua |
| `data/raw/menu_resep.csv` | 25 | 1 menu × 1 bahan | asumsi tim | notebook 01–02 |
| `data/raw/penjualan_harian_raw.csv` | 2.772 | 1 menu × 1 kanal × 1 hari (belum bersih) | generator | notebook 01 |
| `data/raw/mutasi_stok_raw.csv` | 1.379 | 1 catatan mutasi (belum bersih) | generator | notebook 01 |
| `data/processed/penjualan_bersih.csv` | 2.745 | 1 menu × 1 kanal × 1 hari | notebook 01 | dasbor, notebook 02 |
| `data/processed/mutasi_stok_bersih.csv` | 1.365 | 1 catatan mutasi | notebook 01 | dasbor, seed database |
| `data/processed/stok_harian.csv` | 915 | 1 bahan × 1 hari | notebook 01 | dasbor, notebook 02 |
| `data/processed/ringkasan_per_bahan.csv` | 5 | 1 bahan | notebook 01 | laporan |
| `data/processed/simulasi_kebijakan.csv` | 10 | 1 bahan × 1 pola belanja | notebook 01 | laporan, dasbor |
| `data/processed/rekomendasi_belanja.csv` / `.json` | 5 | 1 bahan | notebook 01 | backend, asisten Gen AI |
| `data/model/train.csv`, `test.csv`, `dataset_model_lengkap.csv` | 695 / 150 / 845 | 1 bahan × 1 hari | notebook 02 | model Gen AI |

---

## `master_bahan.csv`

| Kolom | Tipe | Satuan | Keterangan |
|---|---|---|---|
| `id_bahan` | teks | – | Kode bahan B01–B05 |
| `nama_bahan` | teks | – | Ayam Fillet, Kentang, Buncis, Wortel, Tomat |
| `kategori` | teks | – | Protein / Sayur / Sayur/Umbi |
| `satuan` | teks | – | Selalu `kg` |
| `umur_simpan_hari` | bilangan bulat | hari | Batas hari bahan layak dipakai sejak dibeli (ayam beku 30, kentang 10, wortel 9, buncis 6, tomat 6) |
| `harga_per_kg` | bilangan bulat | Rp/kg | Harga beli rata-rata (asumsi) |
| `stok_awal_kg` | desimal | kg | Stok pada pagi 1 Juni 2026 |
| `penyimpanan` | teks | – | Cara penyimpanan |

## `menu_resep.csv`

| Kolom | Tipe | Satuan | Keterangan |
|---|---|---|---|
| `menu` | teks | – | 5 menu chicken steak |
| `bahan` | teks | – | Nama bahan (sama dengan `nama_bahan`) |
| `kebutuhan_kg_per_porsi` | desimal | kg/porsi | Bahan yang dipakai untuk 1 porsi |
| `harga_menu` | bilangan bulat | Rp | Harga jual 1 porsi |

## `penjualan_bersih.csv`

| Kolom | Tipe | Satuan | Keterangan |
|---|---|---|---|
| `tanggal` | tanggal | – | Tanggal penjualan |
| `hari` | bilangan bulat | 0–6 | 0 = Senin … 6 = Minggu |
| `nama_hari` | teks | – | Senin … Minggu |
| `menu` | teks | – | Nama menu baku |
| `kanal` | teks | – | `Dine-in`, `GoFood`, `ShopeeFood` |
| `jumlah_porsi` | bilangan bulat | porsi | Porsi terjual |
| `harga_satuan` | bilangan bulat | Rp | Harga per porsi |
| `pendapatan` | bilangan bulat | Rp | `jumlah_porsi × harga_satuan` |
| `data_diimputasi` | boolean | – | `True` jika `jumlah_porsi` awalnya kosong dan diisi median menu–kanal–hari yang sama |

Kunci unik: (`tanggal`, `menu`, `kanal`).

## `mutasi_stok_bersih.csv`

| Kolom | Tipe | Satuan | Keterangan |
|---|---|---|---|
| `tanggal` | tanggal | – | Tanggal mutasi |
| `bahan` | teks | – | Nama bahan baku |
| `jenis_mutasi` | teks | – | `Masuk` (dibeli), `Terpakai` (dipakai memasak), `Rusak` (busuk/terbuang) |
| `jumlah_kg` | desimal | kg | Selalu ≥ 0; arah ditentukan `jenis_mutasi` |
| `nilai_rp` | desimal | Rp | Masuk = uang yang dibayar; Terpakai/Rusak = `jumlah_kg × harga_per_kg` |
| `keterangan` | teks | – | Belanja mingguan / Belanja tambahan (stok habis) / Pemakaian harian / Busuk/lewat umur simpan |
| `catatan_pembersihan` | teks | – | Perbaikan yang dilakukan pada baris ini: `konversi gram->kg`, `tanda minus dihapus`, `salah ketik desimal (/10)`, `imputasi dari resep`, `imputasi harga (median/kg)`, atau `-` |

Kunci unik: (`tanggal`, `bahan`, `jenis_mutasi`, `keterangan`).

## `stok_harian.csv`

| Kolom | Tipe | Satuan | Keterangan |
|---|---|---|---|
| `tanggal`, `bahan` | – | – | Kunci unik |
| `masuk_kg` | desimal | kg | Total bahan dibeli hari itu |
| `terpakai_kg` | desimal | kg | Total bahan dipakai hari itu (**target model prediksi**) |
| `rusak_kg` | desimal | kg | Total bahan dibuang hari itu |
| `stok_awal_kg` | desimal | kg | Stok pagi hari |
| `stok_akhir_kg` | desimal | kg | `stok_awal + masuk − terpakai − rusak` |

## `ringkasan_per_bahan.csv`

| Kolom | Keterangan |
|---|---|
| `masuk_kg`, `terpakai_kg`, `rusak_kg` | Total Juni–November |
| `pakai_rata2_kg_hari`, `pakai_sd_kg_hari`, `koef_variasi_%` | Rata-rata, simpangan baku, dan koefisien variasi pemakaian harian |
| `terbuang_%_dari_beli` | `rusak_kg ÷ masuk_kg × 100` |
| `nilai_terbuang_rp` | `rusak_kg × harga_per_kg` |
| `belanja_rp` | Total uang belanja bahan |

## `simulasi_kebijakan.csv`

| Kolom | Keterangan |
|---|---|
| `pola` | `Pola saat ini (belanja mingguan)` atau `Rekomendasi harian (rumus DS)` |
| `total_beli_kg`, `total_pakai_kg` | Total dibeli dan total kebutuhan yang terpenuhi selama 1 Sep–30 Nov |
| `terbuang_kg`, `persen_terbuang`, `nilai_terbuang_rp` | Bahan terbuang (aturan FIFO + umur simpan) |
| `biaya_belanja_rp` | Total belanja × harga master |
| `hari_stok_kurang`, `total_kurang_kg` | Jumlah hari dan total kg kebutuhan yang tidak terpenuhi stok |
| `frekuensi_belanja` | Jumlah hari ada pembelian |

## `rekomendasi_belanja.csv` / `.json`

| Kolom | Satuan | Keterangan |
|---|---|---|
| `tanggal_belanja`, `hari` | – | Hari belanja yang direkomendasikan (hari setelah data terakhir) |
| `bahan` | – | Nama bahan |
| `siklus_belanja_hari` | hari | Belanja ini untuk berapa hari |
| `perkiraan_pakai_besok_kg` | kg | Rata-rata pemakaian hari yang sama 4 minggu terakhir |
| `perkiraan_pakai_siklus_kg` | kg | Jumlah perkiraan selama siklus |
| `stok_pengaman_kg` | kg | 1,28 × simpangan baku × √siklus |
| `sisa_stok_layak_kg` | kg | Stok yang belum mencapai umur simpan (FIFO) |
| `titik_belanja_kg` | kg | Batas stok minimum sebelum harus belanja |
| `target_stok_kg` | kg | Stok yang dituju setelah belanja |
| `rekomendasi_beli_kg` | kg | **Jumlah yang disarankan dibeli** (kelipatan 0,5 kg; 0 = tidak perlu) |
| `estimasi_biaya_rp` | Rp | `rekomendasi_beli_kg × harga_per_kg` |
| `status` | – | `Perlu belanja` / `Stok cukup` |
| `stok_tercatat_kg` | kg | Stok akhir menurut catatan |
| `perlu_disortir_kg` | kg | Stok tercatat yang sudah mencapai umur simpan dan perlu diperiksa/dibuang |

Format JSON: `{"jenis_data": "simulasi", "dibuat_dari_data_sampai": "YYYY-MM-DD", "rekomendasi": [ {kolom di atas}, ... ]}`.

## Dataset model (`data/model/`)

Kamus lengkap: `data/model/kamus_data_model.csv`. Ringkasnya:

| Kelompok | Kolom |
|---|---|
| Identitas (bukan fitur) | `tanggal`, `id_bahan`, `jenis_data`, `set` |
| Fitur kategorikal | `bahan` (perlu one-hot encoding) |
| Fitur kalender | `hari_ke`, `is_akhir_pekan`, `is_gajian`, `is_hari_khusus`, `tanggal_bulan`, `bulan` |
| Fitur bahan | `umur_simpan_hari`, `kebutuhan_per_porsi_kg` |
| Fitur historis (≤ H−1) | `lag_1_kg`, `lag_2_kg`, `lag_7_kg`, `lag_14_kg`, `rata2_7hari_kg`, `rata2_14hari_kg`, `sd_7hari_kg`, `rata2_hari_sama_4mg_kg` |
| Fitur penjualan (≤ H−1) | `porsi_lag_1`, `porsi_lag_7`, `porsi_rata2_7hari`, `porsi_online_lag_1` |
| Target | `target_pemakaian_kg` (regresi), `label_tingkat_pemakaian` (klasifikasi opsional; ambang di `ambang_label_dari_latih.csv`) |

Pembagian: `latih` = 15 Jun–31 Okt 2026, `uji` = 1–30 Nov 2026.
