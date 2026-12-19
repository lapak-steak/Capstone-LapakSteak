# Data Science — Lapak Steak (Capstone Asah 2026 · A26-CS033)

Bagian **Data Science** dari *Solusi End-to-End Pengendalian Overstock dan Efisiensi Bahan Baku untuk UMKM Lapak Steak*.

| | |
|---|---|
| UMKM | Lapak Steak — kuliner chicken steak, burger, mac & cheese, dan minuman, Kota Mataram (dine-in, GoFood, ShopeeFood) |
| Anggota DS | Imam Muslimin (ds013b6y0794) · Mochamad Haikal (ds284b6y1002) |
| Periode data | 1 Juni – 30 November 2026 (183 hari) |
| Cakupan | 20 menu dijual sejak Juni (6 varian chicken steak, mac & cheese, burger, 9 minuman, 3 tambahan) · 5 bahan segar dilacak harian: ayam, kentang, buncis, wortel, tomat |
| Peralatan | Python, Pandas, NumPy, Matplotlib, Seaborn, Plotly, Streamlit, openpyxl, Jupyter/Google Colab |

> ⚠️ **LABEL DATA: SIMULASI (DUMMY) YANG DIKALIBRASI DARI BUKU CATATAN.** Buku catatan Lapak Steak berisi 34 hari penjualan yang
> asli (1–18 Agustus dan 15–30 September 2026) dan tidak mencatat stok harian. Dari pemilik diambil **menu, harga, takaran bahan per
> porsi (BOM), komposisi penjualan, dan harga beli bahan utama**; data 6 bulan dibuat tim DS dengan `src/generate_dummy_data.py`.
> Skala **±7–10 porsi makanan dan omzet ±Rp70–300 ribu per hari diambil dari file Excel buku catatan**: ±2,5 porsi per hari tertulis
> di buku, dan ±5,9 porsi per hari adalah **estimasi tim** untuk penjualan yang tidak tercatat (GoFood/ShopeeFood, menu & minuman
> lain) di sheet `Transaksi Tambahan Tim`. Semua angka di bawah adalah **evaluasi prototipe**, bukan kondisi asli usaha. Detail
> sumber dan keterbatasan ada di bagian [Sumber data](#sumber-data--label).

---

## Ringkasan temuan (data simulasi)

| Pertanyaan bisnis | Temuan utama |
|---|---|
| Gambaran usaha | Rata-rata 8,7 porsi makanan/hari (separuh hari 6–11 porsi), omzet rata-rata ±Rp232 ribu/hari; 77% hari beromzet Rp70–300 ribu, sebagian besar sisanya Jumat–Minggu yang ramai. |
| 1. Pola pemakaian harian | Rata-rata per hari: ayam 1,25 kg · kentang 0,24 kg · buncis 0,21 kg · wortel 0,21 kg · tomat ±20 g (hanya burger). Minggu paling ramai (±35% di atas rata-rata), Senin dan Kamis paling sepi (±17% di bawah). |
| 2. Pemborosan | **34,2% buncis** terbuang (kentang 17,7%, wortel 10,9%, ayam 0%; % terbuang = terbuang ÷ (terpakai + terbuang), definisi yang sama di notebook, dasbor, dan simulasi); nilai terbuang ±Rp740 ribu/6 bulan (±Rp123 ribu/bulan, 23,8% dari belanja sayur/umbi; kentang segar Rp26.500/kg menyumbang ±Rp247 ribu). Buncis terbuang pada hari Minggu, 6 hari setelah belanja Senin (= batas umur simpan); satuan belanja yang terlalu besar ikut menyebabkan bahan terbuang. |
| 3. Pendorong permintaan | Akhir pekan +44%, periode gajian +18%. Buku catatan juga ramai Jumat–Minggu (+82%). Korelasi porsi makanan–pemakaian 0,90–0,91 untuk ayam, buncis, wortel. |
| 4. Rekomendasi belanja | Simulasi Sep–Nov: bahan terbuang **19,4 kg → 3,6 kg** (±Rp90 ribu/bulan dihemat), dengan konsekuensi belanja lebih sering (82 → 152 kali, dijumlah per bahan) dan 10 hari stok kurang (26 porsi terdampak, ±1,0 kg; sebagian besar buncis). Penghematan bertahan di semua skenario analisis sensitivitas (±Rp85–99 ribu/bulan). |

Rekomendasi untuk pemilik: belanja buncis harian (±¼ kg), wortel 2 hari sekali (±½ kg), ayam & kentang 3 hari sekali, dengan
jumlah mengikuti angka rekomendasi; beli sayur per ¼ kg dan tomat per buah; tambah ±40% stok untuk Sabtu–Minggu; pilih tingkat
layanan 90–95%; terapkan FIFO; catat semua penjualan (termasuk GoFood/ShopeeFood) dan mutasi stok setiap hari.

**Catatan jujur tentang temuan.** Pola akhir pekan, efek gajian, hari bahan terbuang, dan korelasi porsi–pemakaian adalah
parameter yang dimasukkan ke generator. Notebook menemukannya kembali, sehingga yang terbukti adalah **pipeline dan metodenya
bekerja**, bukan kondisi bisnis yang sebenarnya. Yang berasal dari pemilik hanya menu, harga, takaran per porsi, komposisi
penjualan (dari 34 hari asli), dan harga beli bahan. Angka paling berpengaruh adalah skala penjualan: 70% porsi pada tanggal
asli adalah estimasi tim di sheet `Transaksi Tambahan Tim`. Jika penjualan sebenarnya lebih kecil, angka kg dan rupiah juga lebih
kecil, meskipun penyebab bahan terbuang tetap sama. Perbandingan dengan buku catatan ada di
`01_analisis_data.ipynb` §4.5; tabel asumsi dan cara membuktikannya ada di §8.

---

## Struktur folder

```
lapak-steak-data-science/
├── README.md
├── requirements.txt
├── .streamlit/config.toml            # tema dasbor (dipakai saat streamlit run dari folder ini)
├── src/
│   ├── ekstrak_buku_catatan.py       # Excel buku catatan (+ sheet tambahan tim) -> CSV transaksi, daftar menu, BOM
│   ├── pembersihan.py                # aturan pembersihan bersama (kamus nama, format tanggal, harga) untuk notebook, dasbor, API
│   ├── generate_dummy_data.py        # generator data simulasi (membaca master_bahan, menu_resep, buku catatan)
│   └── rekomendasi.py                # stok harian, rumus rekomendasi belanja, simulasi pola belanja
├── notebooks/
│   ├── 01_analisis_data.ipynb        # Main Quest: pertanyaan bisnis, wrangling, EDA, analisis, sensitivitas, kesimpulan
│   └── 02_penyediaan_data_model.ipynb# Side Quest: dataset latih/uji untuk model tim Gen AI
├── dashboard/
│   ├── app.py                        # Side Quest: dasbor Streamlit
│   └── requirements.txt              # dependensi untuk Streamlit Community Cloud
├── data/
│   ├── raw/                          # input manual (master_bahan, menu_resep) + data mentah simulasi
│   │   ├── asli/                     # Excel buku catatan (sheet pemilik + sheet tambahan tim) + CSV hasil ekstraksi
│   │   └── _kunci_verifikasi/        # versi "benar" simulasi, hanya untuk menguji ketepatan wrangling (jangan diedit)
│   ├── processed/                    # data bersih & hasil analisis (dipakai dasbor & tim lain)
│   └── model/                        # train.csv, test.csv, kamus data model
└── docs/
    ├── kamus_data.md                 # kamus data seluruh dataset
    └── panduan_integrasi.md          # panduan untuk tim Full-Stack & Gen AI
```

## Cara menjalankan

Diuji dengan Python 3.13, pandas 2.2.3 dan 3.0.5, Streamlit 1.51 dan 1.68 (hasil identik).

```bash
pip install -r requirements.txt

# 1) (opsional) ekstrak buku catatan & buat ulang data simulasi — hasilnya selalu sama karena memakai SEED tetap
python src/ekstrak_buku_catatan.py
python src/generate_dummy_data.py

# 2) jalankan notebook berurutan dengan Restart & Run All (Jupyter / VS Code / Google Colab)
jupyter notebook notebooks/01_analisis_data.ipynb
jupyter notebook notebooks/02_penyediaan_data_model.ipynb

# 3) jalankan dasbor
streamlit run dashboard/app.py
```

**Google Colab:** unggah atau clone folder ini, lalu `%cd <folder>/notebooks` sebelum menjalankan sel pertama. Notebook otomatis
mencari folder `data/` di folder kerja atau satu tingkat di atasnya.

**Pengaman otomatis.** Notebook berhenti (`AssertionError`) bila ada tanda data tidak konsisten, misalnya: lebih dari 5% baris
pemakaian dianggap salah ketik, ada kunci ganda dengan nilai berbeda, stok menumpuk di atas 3× belanja mingguan, ketepatan
wrangling terhadap kunci verifikasi di bawah 95%, atau pemeriksaan kebocoran data gagal. Jika berhenti, perbaiki datanya —
jangan hapus pemeriksaannya.

---

## Sumber data & label

| Dataset | Sumber | Cara pembuatan | Keterbatasan |
|---|---|---|---|
| `asli/Transaksi_Penjualan_..._Agt_Sep_2026-v2.xlsx` | **Buku catatan pemilik** + estimasi tim | Sheet pemilik: transaksi yang tertulis di buku (tunai & QRIS), daftar menu, BOM (harga beli sudah diisi: 8 dari pemilik, sisanya asumsi tim). Sheet tim: `Transaksi Tambahan Tim` (penjualan yang tidak tercatat, agar total ±7–10 porsi/hari) dan `Rekap Harian Lengkap`. Diekstrak ke `transaksi_buku_catatan.csv`, `daftar_menu_pemilik.csv`, `bom_pemilik.csv` | Hanya 34 dari 61 tanggal yang asli; pada tanggal itu 70% porsi adalah baris `tambahan` (estimasi tim, dibuat tepat 7–10 porsi per hari); harga bahan selain 8 dari pemilik masih asumsi tim |
| `master_bahan.csv` | Asumsi tim dari wawancara & harga pasar; harga ayam, kentang, buncis, wortel dari pemilik | Diketik manual: 46 bahan, umur simpan, harga/kg, stok awal (±1 minggu kebutuhan). Dari pemilik: ayam Rp48.000, kentang segar Rp26.500 (Rp25.000–28.000), wortel Rp16.000, buncis Rp14.000 per kg | Harga tomat & bahan menu lain serta umur simpan perlu dikonfirmasi pemilik |
| `menu_resep.csv` | **Pemilik** (menu, harga, takaran steak) + asumsi tim (menu di luar buku catatan, bumbu) | 20 menu, harga jual, kebutuhan bahan per porsi, `tersedia_mulai` (semua 1 Juni) | Takaran mac & cheese, burger, dan minuman lain belum dari pemilik |
| `penjualan_harian_raw.csv` | **Simulasi** | Skala dihitung dari file Excel (±8,4 porsi makanan/hari pada 34 tanggal asli, baris `asli` + `tambahan`) × pengali hari, gajian, tren +5%, acak Gamma-Poisson; komposisi steak, karbo, es teh, air mineral & tambahan dari baris `asli`; 3 kanal 50/30/20 | Sebagian besar skala, porsi menu di luar buku catatan, dan pembagian kanal adalah estimasi tim; bukan rekap Kasir Pintar/GoFood/ShopeeFood asli |
| `mutasi_stok_raw.csv` | **Simulasi** | Dihitung dari porsi terjual × resep (satu simulasi dengan penjualan). Belanja mingguan tiap Senin (perkiraan 1,15–1,40× kebutuhan), pemakaian + susut 2%, bahan dibuang saat mencapai umur simpan (FIFO), belanja tambahan saat stok habis | Hanya 5 bahan segar; pola busuk disederhanakan; belum ada musim Ramadan/libur panjang |

Data mentah **sengaja** berisi kesalahan pencatatan manual (format tanggal campur, nama tidak seragam, gram vs kg, duplikat,
nilai kosong, salah ketik desimal, nilai negatif) agar seluruh tahap data wrangling dapat dipraktikkan dan diuji. Setiap dataset
turunan menyertakan label `jenis_data = "simulasi"` (dataset model) atau banner "Data simulasi" (dasbor).

**Data asli di buku catatan:** tanggal yang benar-benar dari buku catatan tercatat di `data/raw/asli/tanggal_dari_buku_catatan.csv`
(saat ini 34 tanggal: 1–18 Agustus dan 15–30 September). Pada tanggal itu, baris dari sheet `Transaksi Penjualan` berlabel
`asli` dan baris dari sheet `Transaksi Tambahan Tim` berlabel `tambahan`; tanggal lain berlabel `simulasi`. Generator menghitung
**skala** dari baris `asli` + `tambahan` dan **komposisi** hanya dari baris `asli`. Bila ada tanggal asli baru atau laporan
GoBiz/ShopeeFood, tambahkan tanggalnya / ganti baris tambahan di Excel, lalu jalankan ulang `src/ekstrak_buku_catatan.py`,
generator, dan kedua notebook.

**Mengubah asumsi atau menambah bahan:** ubah konstanta di bagian KONFIGURASI `src/generate_dummy_data.py` (pola hari,
pembagian kanal, porsi menu di luar buku catatan, `BAHAN_DILACAK` — mis. tambahkan selada, timun, roti burger), atau ubah `master_bahan.csv` /
`menu_resep.csv`, lalu jalankan ulang generator dan kedua notebook. **Mengganti dengan data asli:** unggah CSV mutasi stok & penjualan asli lewat
dasbor (format: lihat *Unduh template CSV* di sidebar).

## Rumus rekomendasi belanja

Dihitung per bahan setiap malam (`src/rekomendasi.py`):

| Komponen | Rumus |
|---|---|
| Perkiraan pemakaian besok | rata-rata pemakaian pada hari yang sama selama 4 minggu terakhir |
| Stok pengaman | 1,28 × √(jumlah varians pemakaian tiap hari dalam siklus); varians dari hari yang sama 8 minggu terakhir (≈ 1,28 × simpangan baku × √hari siklus) — tingkat layanan ±90% |
| Siklus belanja | buncis & tomat 1 hari, wortel 2 hari, ayam & kentang 3 hari (maksimal umur simpan − 1) |
| Titik belanja | perkiraan pemakaian besok + stok pengaman 1 hari |
| Target stok | perkiraan pemakaian selama siklus + stok pengaman |
| **Keputusan** | jika *sisa stok layak* < titik belanja → beli (target stok − sisa stok), dibulatkan ke atas kelipatan 0,25 kg |

*Sisa stok layak* = stok yang belum mencapai umur simpan (rekonstruksi FIFO). Perhitungan ini sudah dicocokkan dengan hitungan
manual di notebook 01 bagian 7.2. Ketepatan perkiraan pemakaian besok: WAPE ±40% untuk ayam, buncis, dan wortel; lebih rendah
ketepatannya untuk kentang (±63%) dan tomat (±93%) karena volumenya sangat kecil. Angkanya berubah antarbulan: WAPE gabungan
semua bahan 52,2% (September), 38,1% (Oktober), dan 42,1% (November = baseline data uji notebook 02) (notebook 01 bagian 7.1).

Kekurangan stok dinilai dalam **porsi**: satu hari dihitung "stok kurang" bila kekurangannya minimal ½ porsi (takaran 1 porsi:
ayam 120 g, kentang 100 g, buncis & wortel 30 g, tomat 20 g; `TAKARAN_PORSI_KG` di `src/rekomendasi.py`).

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
| Memeriksa ketepatan data dan hasil analisis | `01_analisis_data.ipynb` §4.4 (12 pemeriksaan + uji silang kunci simulasi: 99,5% baris mutasi dan 99,7% porsi tepat), §4.5 (perbandingan dengan buku catatan), §7.2 (verifikasi manual rekomendasi), §7.3 (analisis sensitivitas) |

### Side Quest — Dasbor untuk Memantau Bisnis

| Checklist | Bukti pengerjaan |
|---|---|
| Dasbor interaktif dengan Streamlit | `dashboard/app.py` (6 halaman: Ringkasan, Pola Pemakaian, Penjualan, Rekomendasi Belanja, Simulasi, Data) |
| Indikator bisnis & filter yang relevan | KPI porsi, belanja, nilai terbuang, % terbuang (dengan perbandingan periode sebelumnya); filter tanggal, bahan, kanal |
| Pembaruan data melalui unggah file atau koneksi sumber data | Sidebar: unggah CSV atau tautan CSV (Google Sheets / Supabase), dibersihkan dengan aturan yang sama seperti notebook (`src/pembersihan.py`: tanggal YYYY-MM-DD/DD/MM/YYYY, nama menu/bahan/kanal, gram → kg, duplikat) & template |
| Prioritas data primer; dummy boleh bila belum ada | Data primer (34 hari asli buku catatan Agt–Sep) dipakai untuk menu, harga, takaran per porsi, dan komposisi penjualan; data 6 bulan simulasi berlabel; banner "Data simulasi" di dasbor |
| Mengintegrasikan dasbor ke aplikasi web bersama tim Full-Stack | Mode sematan `?embed=true&halaman=...` + panduan di `docs/panduan_integrasi.md` — **perlu dipasang bersama tim Full-Stack** |

### Side Quest — Penyediaan Data untuk Model AI

| Checklist | Bukti pengerjaan |
|---|---|
| Menyepakati kebutuhan & format data dengan tim Gen AI; data dummy diberi label, sumber, keterbatasan | `02_penyediaan_data_model.ipynb` §1 (usulan kontrak data) — **perlu dikonfirmasi tim Gen AI**; kolom `jenis_data` |
| Pelabelan, transformasi, feature engineering | `02_penyediaan_data_model.ipynb` §3–4 (fitur kalender, lag, rolling, porsi makanan; label Rendah/Normal/Tinggi) |
| Kamus data | `docs/kamus_data.md`, `data/model/kamus_data_model.csv` |
| Pembagian data latih/uji & pencegahan kebocoran data | `02_penyediaan_data_model.ipynb` §5–6 (split kronologis + 9 pemeriksaan kebocoran yang menghentikan proses bila gagal) |

## Yang masih perlu dilakukan bersama tim

- [ ] Ganti baris di sheet `Transaksi Tambahan Tim` dengan data asli bila tersedia (laporan GoBiz/ShopeeFood, rekap kasir, atau halaman buku catatan yang belum masuk Excel); skala generator ikut menyesuaikan. Ubah `KANAL` bila pembagian kanal berbeda.
- [ ] Konfirmasi ke pemilik: harga tomat dan bahan menu di luar buku catatan, umur simpan, serta takaran dan porsi penjualan mac & cheese, burger, dan minuman di luar buku catatan.
- [ ] Sepakati kontrak data (notebook 02 §1) dengan Moreno & Benny (Gen AI).
- [ ] Deploy dasbor ke Streamlit Community Cloud dan pasang tautan sematan di website bersama Al Fitto & Muftia (Full-Stack).
- [ ] Saat aplikasi sudah dipakai, ekspor tabel mutasi stok asli dari PostgreSQL/Supabase ke dasbor (tautan CSV) dan ganti label menjadi `asli`.
- [ ] Bandingkan angka dasbor dengan hitungan manual bersama pemilik pada uji coba minggu ke-4.
