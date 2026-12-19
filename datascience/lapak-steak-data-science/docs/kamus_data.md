# Kamus Data — Data Science Lapak Steak (A26-CS033)

> **Label: SIMULASI yang dikalibrasi dari buku catatan.** File di `data/raw/asli/` berasal dari buku catatan pemilik (Agt–Sep 2026).
> `master_bahan.csv` dan `menu_resep.csv` diketik manual (menu, harga, & takaran steak dari pemilik; sisanya asumsi tim). Data
> penjualan dan mutasi stok berasal dari `src/generate_dummy_data.py`, lalu diolah oleh notebook `01` dan `02`.
> Format umum: CSV UTF-8, pemisah koma, tanggal `YYYY-MM-DD`, berat dalam **kg**, uang dalam **Rupiah (Rp)**.

## Daftar dataset

| File | Baris | Satu baris = | Dibuat oleh | Dipakai oleh |
|---|---|---|---|---|
| `data/raw/asli/Transaksi_Penjualan_..._v2.xlsx` | – | file Excel buku catatan: sheet pemilik + sheet `Transaksi Tambahan Tim` & `Rekap Harian Lengkap` (estimasi tim) | pemilik + tim | `src/ekstrak_buku_catatan.py` |
| `data/raw/asli/transaksi_buku_catatan.csv` | 1.119 | 1 item dalam 1 transaksi (510 transaksi, 1 Agt – 30 Sep; 195 item `asli`, 429 item `tambahan`, 495 item `simulasi`) | ekstraksi Excel | generator (skala & komposisi), notebook 01 §4.5 |
| `data/raw/asli/daftar_menu_pemilik.csv` | 7 | 1 menu di daftar menu pemilik | ekstraksi Excel | referensi |
| `data/raw/asli/bom_pemilik.csv` | 27 | 1 bahan × 1 menu/komponen (takaran per porsi, harga beli bila sudah diisi) | ekstraksi Excel | referensi `menu_resep.csv`, `master_bahan.csv` |
| `data/raw/asli/tanggal_dari_buku_catatan.csv` | 34 | 1 tanggal yang benar-benar dari buku catatan (1–18 Agt, 15–30 Sep) | tim (manual) | `src/ekstrak_buku_catatan.py` |
| `data/raw/master_bahan.csv` | 46 | 1 bahan (5 bahan segar dilacak + bahan referensi resep) | asumsi tim (manual) | semua |
| `data/raw/menu_resep.csv` | 134 | 1 menu × 1 bahan (20 menu) | pemilik + asumsi tim (manual) | generator, notebook 01–02 |
| `data/raw/penjualan_harian_raw.csv` | 11.090 | 1 menu × 1 kanal × 1 hari (belum bersih) | generator | notebook 01 |
| `data/raw/mutasi_stok_raw.csv` | 1.374 | 1 catatan mutasi, 5 bahan segar (belum bersih) | generator | notebook 01 |
| `data/raw/_kunci_verifikasi/*.csv` | 10.980 / 1.360 | versi benar sebelum kesalahan disisipkan | generator | notebook 01 §4.4 (jangan diedit manual) |
| `data/processed/penjualan_bersih.csv` | 10.980 | 1 menu × 1 kanal × 1 hari | notebook 01 | dasbor, notebook 02 |
| `data/processed/mutasi_stok_bersih.csv` | 1.360 | 1 catatan mutasi | notebook 01 | dasbor, seed database |
| `data/processed/stok_harian.csv` | 915 | 1 bahan × 1 hari (5 bahan dilacak) | notebook 01 | dasbor, notebook 02 |
| `data/processed/ringkasan_per_bahan.csv` | 5 | 1 bahan | notebook 01 | laporan |
| `data/processed/simulasi_kebijakan.csv` | 10 | 1 bahan × 1 pola belanja | notebook 01 | laporan, dasbor |
| `data/processed/analisis_sensitivitas.csv` | 5 | 1 skenario asumsi | notebook 01 | laporan |
| `data/processed/rekomendasi_belanja.csv` / `.json` | 5 | 1 bahan | notebook 01 | backend, asisten Gen AI |
| `data/model/train.csv`, `test.csv`, `dataset_model_lengkap.csv` | 695 / 150 / 845 | 1 bahan × 1 hari (sejak bahan pertama kali dipakai) | notebook 02 | model Gen AI |

---

## `master_bahan.csv`

| Kolom | Tipe | Satuan | Keterangan |
|---|---|---|---|
| `id_bahan` | teks | – | Kode bahan B01–B46 (B01–B05 = bahan segar yang dilacak harian) |
| `nama_bahan` | teks | – | 46 bahan; yang dilacak harian: Ayam Fillet, Kentang, Buncis, Wortel, Tomat |
| `kategori` | teks | – | Protein, Sayur, Sayur/Umbi, Bumbu, Saus, Minuman, dll. |
| `satuan` | teks | – | `kg` (kecuali minuman kemasan: `pcs`) |
| `umur_simpan_hari` | bilangan bulat | hari | Batas hari bahan layak dipakai sejak dibeli (bahan dilacak: ayam beku 30, kentang segar 10, wortel 9, buncis 6, tomat 6) |
| `harga_per_kg` | bilangan bulat | Rp/kg | Harga beli rata-rata. Dari pemilik: ayam 48.000, kentang segar 26.500 (nilai tengah 25.000–28.000), wortel 16.000, buncis 14.000; bahan lain asumsi tim |
| `stok_awal_kg` | desimal | kg | Stok pada pagi 1 Juni 2026 |
| `penyimpanan` | teks | – | Cara penyimpanan |

## `menu_resep.csv`

| Kolom | Tipe | Satuan | Keterangan |
|---|---|---|---|
| `menu` | teks | – | 20 menu: 6 varian chicken steak (Single/Double × saus Blackpepper, BBQ, BBQ Pedas), mac & cheese, burger, 9 minuman, 3 tambahan (keju leleh, telur, saus extra) |
| `bahan` | teks | – | Nama bahan (sama dengan `nama_bahan`) |
| `kebutuhan_kg_per_porsi` | desimal | kg/porsi | Bahan yang dipakai untuk 1 porsi. Steak mengikuti BOM pemilik (ayam 120/240 g, wortel & buncis 30 g); kentang 0,035 kg = 100 g × 34,9% pembeli memilih kentang goreng (34 hari asli); minuman kemasan dalam pcs |
| `harga_menu` | bilangan bulat | Rp | Harga jual 1 porsi (steak: Rp18.000 Single, Rp25.000 Double, dari daftar menu pemilik) |
| `tersedia_mulai` | tanggal | – | Tanggal menu mulai dijual; saat ini semua 2026-06-01 (dipakai bila nanti ada menu baru) |

## `data/raw/asli/transaksi_buku_catatan.csv`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_transaksi` | teks | `TRX-YYYYMMDD-NNN` (sheet `Transaksi Penjualan`) atau `TMB-YYYYMMDD-NNN` (sheet `Transaksi Tambahan Tim`); satu transaksi bisa berisi beberapa item, selalu 1 porsi makanan |
| `tanggal` | tanggal | 1 Agustus – 30 September 2026 |
| `menu`, `kategori` | teks | Menu dari daftar menu pemilik (baris tambahan juga memakai mac & cheese, burger, dan 7 minuman lain dari `menu_resep.csv`); kategori Makanan / Minuman / Add-ons+ |
| `variasi_saus`, `pilihan_karbo` | teks | Hanya untuk chicken steak (Blackpepper / BBQ Original / BBQ Pedas; Nasi Putih Pulen / Kentang Goreng Renyah) |
| `qty`, `harga_satuan`, `total_harga` | angka | Harga dan total dihitung ulang dari daftar menu (sel rumus di Excel tidak menyimpan hasil); harga baris tambahan dicek terhadap daftar menu / `menu_resep.csv` |
| `metode_pembayaran` | teks | Tunai / QRIS (buku catatan); GoFood / ShopeeFood hanya ada di baris tambahan |
| `kanal` | teks | Dine-in (Tunai/QRIS), GoFood, ShopeeFood |
| `jenis_data` | teks | `asli` = sheet `Transaksi Penjualan` pada tanggal di `tanggal_dari_buku_catatan.csv`; `tambahan` = sheet `Transaksi Tambahan Tim` pada tanggal yang sama (estimasi tim untuk penjualan yang tidak tercatat); `simulasi` = semua baris pada tanggal lain; `campuran` bila daftar tanggal kosong |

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
| `data_diimputasi` | boolean | – | `True` jika `jumlah_porsi` awalnya kosong dan diisi rata-rata (dibulatkan) porsi menu–kanal–hari yang sama pada Juni–Oktober |

Kunci unik: (`tanggal`, `menu`, `kanal`).

## `mutasi_stok_bersih.csv`

| Kolom | Tipe | Satuan | Keterangan |
|---|---|---|---|
| `tanggal` | tanggal | – | Tanggal mutasi |
| `bahan` | teks | – | Nama bahan segar yang dilacak (5 bahan) |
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

Hanya bahan yang punya catatan mutasi (5 bahan segar) yang masuk tabel ini.

## `ringkasan_per_bahan.csv`

| Kolom | Keterangan |
|---|---|
| `masuk_kg`, `terpakai_kg`, `rusak_kg` | Total Juni–November |
| `pakai_rata2_kg_hari`, `pakai_sd_kg_hari`, `koef_variasi_%` | Rata-rata, simpangan baku, dan koefisien variasi pemakaian harian |
| `persen_terbuang` | `rusak_kg ÷ (terpakai_kg + rusak_kg) × 100` — definisi % terbuang yang sama dengan dasbor & `simulasi_kebijakan.csv` |
| `nilai_terbuang_rp` | `rusak_kg × harga_per_kg` |
| `belanja_rp` | Total uang belanja bahan |

## `simulasi_kebijakan.csv`

| Kolom | Keterangan |
|---|---|
| `pola` | `Pola saat ini (belanja mingguan)` atau `Rekomendasi harian (rumus DS)` |
| `total_beli_kg`, `total_pakai_kg` | Total dibeli dan total kebutuhan yang terpenuhi selama 1 Sep–30 Nov |
| `terbuang_kg`, `persen_terbuang`, `nilai_terbuang_rp` | Bahan terbuang (aturan FIFO + umur simpan); `persen_terbuang` = terbuang ÷ (terpakai + terbuang) × 100 |
| `biaya_belanja_rp` | Total belanja × harga master |
| `hari_stok_kurang`, `porsi_terdampak`, `total_kurang_kg` | Hari dengan kekurangan ≥ ½ porsi, jumlah porsi yang tidak bisa dibuat lengkap (kekurangan ÷ takaran 1 porsi: ayam 120 g, kentang 100 g, buncis & wortel 30 g, tomat 20 g), dan total kg kebutuhan yang tidak terpenuhi stok |
| `frekuensi_belanja` | Jumlah hari ada pembelian |

## `analisis_sensitivitas.csv`

| Kolom | Keterangan |
|---|---|
| `skenario` | Dasar, permintaan lebih acak (±25%), umur simpan sayur −1 hari, tingkat layanan 80%, tingkat layanan 95% |
| `terbuang_saat_ini_kg`, `terbuang_rekomendasi_kg` | Total bahan terbuang 1 Sep–30 Nov untuk kedua pola |
| `hemat_per_bulan_rp` | Selisih nilai terbuang (pola saat ini − rekomendasi) ÷ 3 bulan |
| `stok_kurang_rekomendasi_kali`, `porsi_terdampak_rekomendasi`, `kurang_rekomendasi_kg` | Hari stok kurang (≥ ½ porsi), porsi terdampak, & total kekurangan stok pada pola rekomendasi |
| `frekuensi_belanja_rekomendasi` | Jumlah hari ada pembelian (gabungan 5 bahan) |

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
| `rekomendasi_beli_kg` | kg | **Jumlah yang disarankan dibeli** (kelipatan 0,25 kg; 0 = tidak perlu) |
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
| Fitur penjualan (≤ H−1) | `porsi_lag_1`, `porsi_lag_7`, `porsi_rata2_7hari`, `porsi_online_lag_1` (porsi menu makanan; minuman tidak dihitung) |
| Target | `target_pemakaian_kg` (regresi), `label_tingkat_pemakaian` (klasifikasi opsional; ambang di `ambang_label_dari_latih.csv`) |

Pembagian: `latih` = 15 Jun–31 Okt 2026, `uji` = 1–30 Nov 2026.
