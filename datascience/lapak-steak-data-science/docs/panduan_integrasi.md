# Panduan Integrasi Hasil Data Science

Dokumen ini menjelaskan **apa yang disediakan tim Data Science** dan bagaimana tim lain memakainya. Pekerjaan di sisi
Full-Stack dan Gen AI (memasang iframe, membuat endpoint, melatih model) tetap dikerjakan oleh tim masing-masing.

---

## 1. Untuk tim Full-Stack (Al Fitto Rizki & Muftia Sejati Nurid)

### a. Menyematkan dasbor ke website (checklist DS: *integrasi dasbor ke aplikasi web*)

Setelah dasbor di-deploy ke Streamlit Community Cloud (lihat bagian 3), dasbor dapat disematkan dengan iframe:

| Kebutuhan | URL |
|---|---|
| Seluruh dasbor | `https://<nama-app>.streamlit.app/?embed=true` |
| Hanya rekomendasi belanja | `https://<nama-app>.streamlit.app/?embed=true&halaman=rekomendasi` |
| Hanya ringkasan pemborosan | `https://<nama-app>.streamlit.app/?embed=true&halaman=ringkasan` |

Nilai `halaman` yang tersedia: `ringkasan`, `pemakaian`, `penjualan`, `rekomendasi`, `simulasi`, `data`.

Contoh elemen HTML yang bisa dipasang di halaman dasbor website:

```html
<iframe src="https://<nama-app>.streamlit.app/?embed=true&halaman=ringkasan"
        title="Dasbor stok Lapak Steak" style="width:100%;height:900px;border:0"></iframe>
```

Catatan: aplikasi gratis Streamlit "tertidur" bila lama tidak dibuka; kunjungan pertama bisa butuh ±30 detik.

### b. Data untuk mengisi database (seed)

`data/processed/mutasi_stok_bersih.csv` dan `penjualan_bersih.csv` sudah bersih dan dapat dipakai sebagai data awal
demonstrasi di PostgreSQL (Supabase). Kolom & satuan: lihat `docs/kamus_data.md`. Tandai data ini sebagai **simulasi**.

### c. Format data yang dibutuhkan dasbor dari database

Agar dasbor bisa membaca data asli dari aplikasi, cukup sediakan ekspor CSV (mis. view Supabase atau Google Sheets yang
dipublikasikan) dengan kolom minimal:

| Tabel | Kolom wajib | Kolom opsional |
|---|---|---|
| Mutasi stok | `tanggal` (YYYY-MM-DD), `bahan`, `jenis_mutasi` (Masuk/Terpakai/Rusak), `jumlah_kg` | `nilai_rp`, `keterangan` |
| Penjualan | `tanggal`, `menu`, `kanal`, `jumlah_porsi`, `harga_satuan` atau `pendapatan` | – |

Tautan CSV tersebut ditempel di sidebar dasbor (*Tautan CSV*). Template tersedia di sidebar (*Unduh template CSV*).
Dasbor membersihkan data ini dengan aturan yang sama seperti notebook 01 (`src/pembersihan.py`): tanggal `YYYY-MM-DD` atau
`DD/MM/YYYY` (boleh diikuti jam), variasi nama menu/bahan/kanal, kolom `satuan` gram → kg, dan baris duplikat persis. Deteksi
salah ketik berbasis resep (notebook 01 langkah 5) belum dijalankan di dasbor.

### d. Saran fitur dari hasil analisis

- **Stock opname mingguan** (hitung fisik lalu catat penyesuaian) untuk menutup selisih pencatatan.
- **Simpan jumlah bahan dalam gram** (atau kg dengan 3 desimal). Pembulatan 10 g menghapus susut ±2% pada bahan bervolume kecil
  (buncis/wortel ±0,2 kg/hari, tomat 20 g per burger), sehingga susut tidak bisa diukur.
- Penanda bahan yang mencapai umur simpan memakai `umur_simpan_hari` di `master_bahan.csv`
  (buncis & tomat 6 hari, wortel 9, kentang segar 10, ayam beku 30).

---

## 2. Untuk tim Gen AI (Moreno Adryan Ceta & Benny Hendrawan)

### a. Dataset latih/uji

`data/model/train.csv`, `test.csv`, dan `kamus_data_model.csv` — dibuat oleh `notebooks/02_penyediaan_data_model.ipynb`.
Usulan kontrak data ada di notebook 02 bagian 1 dan **perlu disepakati bersama** sebelum pelatihan.

Baseline yang perlu dikalahkan (rumus DS pada data uji November): MAE 0,18 kg · RMSE 0,34 kg · WAPE 42,1% (semua bahan;
rincian per bahan di notebook 02 bagian 6 — bandingkan per bahan karena ayam mendominasi nilai gabungan). Angka ini sama dengan
lipatan November di notebook 01 bagian 7.1. Lipatan September (52,2%) dan Oktober (38,1%) menunjukkan angkanya bisa bergeser
±10 poin antarbulan, jadi bandingkan model dan baseline pada lipatan yang sama, sebaiknya lebih dari satu bulan.

Dataset hanya berisi 5 bahan segar yang dilacak harian, dimulai sejak bahan pertama kali dipakai. Fitur `porsi_*` adalah porsi
**menu makanan** (minuman dan tambahan tidak dihitung). Skala penjualan data simulasi (±7–10 porsi makanan/hari) diambil dari
file Excel buku catatan, yang sebagian besar berisi estimasi tim untuk penjualan yang tidak tercatat — lihat README bagian Sumber data. Karena volumenya kecil, bandingkan model per bahan dan utamakan ayam, buncis, dan wortel.

### b. Rumus rekomendasi untuk FastAPI / asisten AI

`src/rekomendasi.py` hanya bergantung pada pandas & numpy sehingga bisa di-import langsung. Untuk data asli dari aplikasi,
bersihkan dulu dengan `src/pembersihan.py` (aturan yang sama dengan notebook & dasbor):

```python
import pandas as pd
from pembersihan import PETA_BAHAN, PETA_JENIS, baca_tanggal, petakan
from rekomendasi import hitung_stok_harian, rekomendasi_belanja

mutasi = pd.read_csv("mutasi_stok_bersih.csv")      # kolom: tanggal, bahan, jenis_mutasi, jumlah_kg
# data asli dari aplikasi: seragamkan dulu (tanggal YYYY-MM-DD/DD/MM/YYYY, nama bahan & jenis mutasi)
mutasi["tanggal"] = baca_tanggal(mutasi["tanggal"])
mutasi["bahan"] = petakan(mutasi["bahan"], PETA_BAHAN, nama="Bahan")
mutasi["jenis_mutasi"] = petakan(mutasi["jenis_mutasi"], PETA_JENIS, nama="Jenis mutasi")
master = pd.read_csv("master_bahan.csv")
stok = hitung_stok_harian(mutasi, master)
saran = rekomendasi_belanja(stok, master)          # 1 baris per bahan yang dilacak (5 bahan), untuk hari berikutnya
payload = saran.assign(tanggal_belanja=saran["tanggal_belanja"].astype(str)).to_dict(orient="records")
```

Jika model prediksi Gen AI lebih akurat dari baseline, prediksinya dapat menggantikan **perkiraan pemakaian besok**;
komponen stok pengaman, siklus belanja, dan aturan belanja tetap dipakai.

### c. Konteks untuk asisten AI

`data/processed/rekomendasi_belanja.json` dan `ringkasan_per_bahan.csv` dapat dijadikan konteks prompt agar asisten menjawab
dengan angka yang benar (tidak mengarang jumlah stok). Label `jenis_data` ikut dikirim agar asisten menyebut bahwa data masih
simulasi.

---

## 3. Deploy dasbor ke Streamlit Community Cloud

1. Pastikan folder ini ada di repositori GitHub tim (mis. `data-science/`).
2. Buka https://share.streamlit.io → **Create app** → pilih repositori & branch.
3. *Main file path*: `data-science/dashboard/app.py` (sesuaikan dengan lokasi folder).
4. Streamlit memakai `dashboard/requirements.txt` (sudah disediakan). Tema warna dibaca dari `.streamlit/config.toml` di
   **root repositori** — salin folder `.streamlit/` ke root repo tim bila ingin tema yang sama.
5. Setelah aktif, bagikan URL ke tim Full-Stack untuk disematkan.
