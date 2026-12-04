# Data Science — Lapak Steak (Capstone Asah 2026 · A26-CS033)

Bagian **Data Science** dari *Solusi End-to-End Pengendalian Overstock dan Efisiensi Bahan Baku untuk UMKM Lapak Steak*.

| | |
|---|---|
| UMKM | Lapak Steak — kuliner chicken steak, Kota Mataram (dine-in, GoFood, ShopeeFood) |
| Anggota DS | Imam Muslimin (ds013b6y0794) · Mochamad Haikal (ds284b6y1002) |
| Periode data | 1 Juni – 30 November 2026 (183 hari) |
| Peralatan | Python, Pandas, NumPy, Matplotlib, Seaborn, Plotly, Streamlit, Jupyter/Google Colab |

> ⚠️ **LABEL DATA: SIMULASI (DUMMY).** Lapak Steak belum memiliki catatan stok harian, sehingga seluruh dataset dibuat tim DS
> dengan `src/generate_dummy_data.py` mengikuti pola hasil wawancara. Semua angka di bawah adalah **evaluasi prototipe**, bukan
> kondisi asli usaha. Detail sumber, cara pembuatan, dan keterbatasan ada di bagian [Sumber data](#sumber-data--label).

---

## Ringkasan temuan (data simulasi)

| Pertanyaan bisnis | Temuan utama |
|---|---|
| 1. Pola pemakaian harian | Rata-rata per hari: ayam 7,97 kg · kentang 5,23 kg · buncis 1,55 kg · wortel 1,33 kg · tomat 1,08 kg. Sabtu–Minggu ±30% di atas rata-rata, Senin ±28% di bawah. |
| 2. Pemborosan | **29% buncis dan 29% tomat** yang dibeli terbuang; nilai terbuang ±Rp3,86 juta/6 bulan (±Rp644 ribu/bulan). Buncis & tomat terbuang pada hari Minggu, tepat 6 hari setelah belanja Senin (= batas umur simpan). |
| 3. Pendorong permintaan | Akhir pekan +50% porsi, periode gajian +16%. Dine-in 49%, GoFood 30%, ShopeeFood 21%. Korelasi porsi–pemakaian ≥ 0,99. |
| 4. Rekomendasi belanja | Simulasi Sep–Nov: bahan terbuang **118,4 kg → 4,1 kg** (±Rp600 ribu/bulan dihemat), dengan konsekuensi belanja lebih sering dan 8 kejadian stok kurang (total 2,6 kg). |

Rekomendasi untuk pemilik: belanja buncis & tomat harian, wortel 2 hari sekali, ayam & kentang 3 hari sekali, dengan jumlah
mengikuti angka rekomendasi; tambah stok untuk Sabtu–Minggu; terapkan FIFO; catat mutasi setiap hari.

---

## Struktur folder

```
lapak-steak-data-science/
├── README.md
├── requirements.txt
├── .streamlit/config.toml            # tema dasbor (dipakai saat streamlit run dari folder ini)
├── src/
│   ├── generate_dummy_data.py        # generator data simulasi (parameter asumsi bisa diganti)
│   └── rekomendasi.py                # stok harian, rumus rekomendasi belanja, simulasi pola belanja
├── notebooks/
│   ├── 01_analisis_data.ipynb        # Main Quest: pertanyaan bisnis, wrangling, EDA, analisis, kesimpulan
│   └── 02_penyediaan_data_model.ipynb# Side Quest: dataset latih/uji untuk model tim Gen AI
├── dashboard/
│   └── app.py                        # Side Quest: dasbor Streamlit
├── data/
│   ├── raw/                          # data mentah simulasi (berisi kesalahan pencatatan disengaja)
│   │   └── _kunci_verifikasi/        # versi "benar" simulasi, hanya untuk menguji ketepatan wrangling
│   ├── processed/                    # data bersih & hasil analisis (dipakai dasbor & tim lain)
│   └── model/                        # train.csv, test.csv, kamus data model
└── docs/
    ├── kamus_data.md                 # kamus data seluruh dataset
    └── panduan_integrasi.md          # panduan untuk tim Full-Stack & Gen AI
```

## Cara menjalankan

```bash
pip install -r requirements.txt

# 1) (opsional) buat ulang data simulasi
python src/generate_dummy_data.py

# 2) jalankan notebook berurutan (Jupyter / VS Code / Google Colab)
jupyter notebook notebooks/01_analisis_data.ipynb
jupyter notebook notebooks/02_penyediaan_data_model.ipynb

# 3) jalankan dasbor
streamlit run dashboard/app.py
```

**Google Colab:** unggah atau clone folder ini, lalu `%cd <folder>/notebooks` sebelum menjalankan sel pertama. Notebook otomatis
mencari folder `data/` di folder kerja atau satu tingkat di atasnya.

---

## Sumber data & label

| Dataset | Sumber | Cara pembuatan | Keterbatasan |
|---|---|---|---|
| `master_bahan.csv` | Asumsi tim dari wawancara & harga pasar | Diketik manual: 5 bahan, umur simpan, harga/kg, stok awal | Harga & umur simpan perlu dikonfirmasi pemilik |
| `menu_resep.csv` | Asumsi tim | Kebutuhan bahan per porsi per menu (kentang 100 g/porsi sesuai skenario uji project plan) | Resep asli belum ditimbang |
| `penjualan_harian_raw.csv` | **Simulasi** | Rata-rata 46 porsi/hari × pengali hari, gajian, tren +5%, acak Gamma-Poisson; dibagi ke 5 menu & 3 kanal | Bukan rekap Kasir Pintar/GoFood/ShopeeFood asli |
| `mutasi_stok_raw.csv` | **Simulasi** | Belanja mingguan tiap Senin (perkiraan 1,15–1,40× kebutuhan), pemakaian = porsi × resep + susut 2%, bahan dibuang saat mencapai umur simpan (FIFO), belanja tambahan saat stok habis | Pola busuk disederhanakan; belum ada musim Ramadan/libur panjang |

Data mentah **sengaja** berisi kesalahan pencatatan manual (format tanggal campur, nama tidak seragam, gram vs kg, duplikat,
nilai kosong, salah ketik desimal, nilai negatif) agar seluruh tahap data wrangling dapat dipraktikkan dan diuji. Setiap dataset
turunan menyertakan label `jenis_data = "simulasi"` (dataset model) atau banner "Data simulasi" (dasbor).

**Mengganti dengan data asli:** ubah konstanta di bagian KONFIGURASI `src/generate_dummy_data.py` (harga, resep, rata-rata porsi),
atau langsung unggah CSV mutasi stok & penjualan asli lewat dasbor (format: lihat *Unduh template CSV* di sidebar).

## Rumus rekomendasi belanja

Dihitung per bahan setiap malam (`src/rekomendasi.py`):

| Komponen | Rumus |
|---|---|
| Perkiraan pemakaian besok | rata-rata pemakaian pada hari yang sama selama 4 minggu terakhir |
| Stok pengaman | 1,28 × simpangan baku pemakaian hari yang sama (8 minggu) × √(hari siklus) — tingkat layanan ±90% |
| Siklus belanja | buncis & tomat 1 hari, wortel 2 hari, ayam & kentang 3 hari (maksimal umur simpan − 1) |
| Titik belanja | perkiraan pemakaian besok + stok pengaman 1 hari |
| Target stok | perkiraan pemakaian selama siklus + stok pengaman |
| **Keputusan** | jika *sisa stok layak* < titik belanja → beli (target stok − sisa stok), dibulatkan ke atas 0,5 kg |

*Sisa stok layak* = stok yang belum mencapai umur simpan (rekonstruksi FIFO). Perhitungan ini sudah dicocokkan dengan hitungan
manual di notebook 01 bagian 7.2.

---

## Pemetaan Checklist Tech Stack — Data Science

### Main Quest (wajib)

| Checklist | Bukti pengerjaan |
|---|---|
| Mengidentifikasi dan menganalisis bersama tim masalah UMKM serta menjelaskan peran data | `01_analisis_data.ipynb` §1 |
| Merumuskan pertanyaan bisnis | `01_analisis_data.ipynb` §2 (4 pertanyaan) |
| Melakukan seluruh tahapan pengolahan data (data wrangling) | `01_analisis_data.ipynb` §4.1 gathering, §4.2 assessing (9 masalah), §4.3 cleaning (7 langkah) |
| Mengolah dan menganalisis data untuk menjawab pertanyaan bisnis, disertai penjelasan proses & hasil | `01_analisis_data.ipynb` §5 EDA, §6 visualisasi & analisis penjelasan, §7 analisis lanjutan |
| Menyajikan temuan dan rekomendasi yang mudah dipahami & relevan dengan solusi tim | `01_analisis_data.ipynb` §8, dasbor, ringkasan di README ini |
| Menyediakan data/hasil analisis yang dapat digunakan tim lain + cara penggunaannya | `data/processed/`, `src/rekomendasi.py`, `01_analisis_data.ipynb` §9, `docs/panduan_integrasi.md` |
| Memeriksa ketepatan data dan hasil analisis | `01_analisis_data.ipynb` §4.4 (10 pemeriksaan + uji silang kunci simulasi 99,2% tepat) dan §7.2 (verifikasi manual rekomendasi) |

### Side Quest — Dasbor untuk Memantau Bisnis

| Checklist | Bukti pengerjaan |
|---|---|
| Dasbor interaktif dengan Streamlit | `dashboard/app.py` (6 halaman: Ringkasan, Pola Pemakaian, Penjualan, Rekomendasi Belanja, Simulasi, Data) |
| Indikator bisnis & filter yang relevan | KPI porsi, belanja, nilai terbuang, % terbuang (dengan perbandingan periode sebelumnya); filter tanggal, bahan, kanal |
| Pembaruan data melalui unggah file atau koneksi sumber data | Sidebar: unggah CSV atau tautan CSV (Google Sheets / Supabase), dengan validasi & template |
| Prioritas data primer; dummy boleh bila belum ada | Data primer belum tersedia → data simulasi berlabel; banner "Data simulasi" di dasbor |
| Mengintegrasikan dasbor ke aplikasi web bersama tim Full-Stack | Mode sematan `?embed=true&halaman=...` + panduan di `docs/panduan_integrasi.md` — **perlu dipasang bersama tim Full-Stack** |

### Side Quest — Penyediaan Data untuk Model AI

| Checklist | Bukti pengerjaan |
|---|---|
| Menyepakati kebutuhan & format data dengan tim Gen AI; data dummy diberi label, sumber, keterbatasan | `02_penyediaan_data_model.ipynb` §1 (usulan kontrak data) — **perlu dikonfirmasi tim Gen AI**; kolom `jenis_data` |
| Pelabelan, transformasi, feature engineering | `02_penyediaan_data_model.ipynb` §3–4 (fitur kalender, lag, rolling, porsi; label Rendah/Normal/Tinggi) |
| Kamus data | `docs/kamus_data.md`, `data/model/kamus_data_model.csv` |
| Pembagian data latih/uji & pencegahan kebocoran data | `02_penyediaan_data_model.ipynb` §5–6 (split kronologis + 9 pemeriksaan kebocoran) |

## Yang masih perlu dilakukan bersama tim

- [ ] Konfirmasi harga bahan, umur simpan, dan resep per porsi ke pemilik Lapak Steak, lalu jalankan ulang generator & notebook.
- [ ] Sepakati kontrak data (notebook 02 §1) dengan Moreno & Benny (Gen AI).
- [ ] Deploy dasbor ke Streamlit Community Cloud dan pasang tautan sematan di website bersama Al Fitto & Muftia (Full-Stack).
- [ ] Saat aplikasi sudah dipakai, ekspor tabel mutasi stok asli dari PostgreSQL/Supabase ke dasbor (tautan CSV) dan ganti label menjadi `asli`.
- [ ] Bandingkan angka dasbor dengan hitungan manual bersama pemilik pada uji coba minggu ke-4.
