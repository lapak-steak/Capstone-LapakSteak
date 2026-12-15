# Lapak Steak — Frontend (A26-CS033)

Frontend aplikasi web untuk proyek capstone **Asah 2026 — Tim A26-CS033**, dengan mitra UMKM **Lapak Steak**. Aplikasi menyediakan Kasir, pengelolaan persediaan, dan laporan operasional untuk pemilik dan karyawan.

**Integrasi.** Data akun, pesanan, persediaan, keuangan, dan prediksi diambil dari API backend Lapak Steak.

## Prasyarat

- Node.js 24 LTS disarankan agar selaras dengan proyek backend tim.
- npm bawaan Node.js.

## Cara Menjalankan Lokal

Siapkan [backend Lapak Steak](https://github.com/lapak-steak/backend) terlebih dahulu. Backend lokal memakai port `3000` secara default.

Jika repo frontend belum ada, clone dengan `git clone https://github.com/lapak-steak/frontend.git`. Buka PowerShell di folder `frontend` dan jalankan:

```powershell
cd "lapak steak"
npm.cmd ci
npm.cmd run dev -- --host localhost --port 5173 --strictPort
```

Jika terminal sudah berada di folder `lapak steak`, lewati perintah `cd`. Buka `http://localhost:5173`. Jika alamat backend berbeda, atur `VITE_API_BASE_URL` di `.env.local` dan pastikan CORS backend mengizinkan origin frontend.

### Akun Pengujian

Minta akun pengujian dari pengelola proyek melalui kanal privat.

### Deploy Frontend

Atur `VITE_API_BASE_URL` ke URL HTTPS backend sebelum menjalankan `npm run build` dari folder `lapak steak`. Publikasikan output `dist/` dan izinkan origin frontend di konfigurasi CORS backend.
Pada host yang mendukung format ini, `public/_redirects` menangani refresh rute seperti `/kasir` dan `/keuangan`, sedangkan `public/_headers` menerapkan header keamanan.

## Daftar Script

| Perintah | Kegunaan |
| --- | --- |
| `npm run dev` | Menjalankan server pengembangan Vite. |
| `npm run build` | Membuat build produksi di folder `dist/`. |
| `npm run preview` | Menjalankan pratinjau lokal setelah build. |

## Cakupan Frontend

- **Beranda.** Pantau stok layak pakai, batch yang perlu diperiksa, aktivitas terbaru, dan Ringkasan Penjualan dan Stok. Pilihan periode 7, 14, dan 30 hari berlaku untuk ringkasan dan grafik stok.
- **Kasir.** Catat pesanan makan di tempat atau bungkus, lihat riwayat, serta atur menu, foto, ketersediaan, dan resep. Saat pesanan disimpan, backend memotong stok FIFO sesuai resep dan mencatat pemasukan Kasir.
- **Catat stok dan Pantau Usia Simpan.** Catat stok masuk, terpakai, dan rusak. Pantau batch berdasarkan batas simpan, pindai struk belanja, dan unduh laporan stok dalam format Excel.
- **Prediksi Belanja dan Rekap XAI.** Lihat saran pembelian, estimasi anggaran, dan alasan saran. Jadwal pembaruan prediksi mengikuti konfigurasi backend.
- **Keuangan.** Catat pemasukan dan pengeluaran, cek transaksi otomatis dari Kasir dan belanja bahan, serta unduh laporan arus kas dalam format Excel.
- **Pengaturan.** Kelola bahan dan harga, atau buka menu Bantuan untuk mencari tutorial. Pemilik usaha dan staf menggunakan akun masing-masing. Menu Pengguna khusus Pemilik Usaha.

## Teknologi

React 19, Vite 7, Tailwind CSS 4, React Router, Recharts, Axios, dan ExcelJS.

Node.js 24 LTS dan npm digunakan untuk menjalankan Vite saat pengembangan dan membuat build produksi.

## Konfigurasi dan Integrasi Backend

Salin `.env.example` ke `.env.local` di folder aplikasi jika perlu mengisi konfigurasi. File `.env.local` dan folder `dist/` diabaikan Git.

| Variabel | Kegunaan |
| --- | --- |
| `VITE_API_BASE_URL` | Alamat backend untuk permintaan API. Default `http://localhost:3000`. |

Kontrak API yang berlaku tersedia di `/api/v1/docs` pada server backend. [API_CONTRACT.md](./lapak%20steak/API_CONTRACT.md) adalah arsip rancangan awal.
