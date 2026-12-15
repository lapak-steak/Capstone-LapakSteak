# Lapak Steak — Frontend (A26-CS033)

Frontend aplikasi web untuk proyek capstone **Asah 2026 — Tim A26-CS033**, dengan mitra UMKM **Lapak Steak**. Aplikasi menyediakan Kasir, pengelolaan persediaan, dan laporan operasional untuk pemilik dan karyawan.

**Status saat ini.** Login, pengguna, bahan baku, stok FIFO, laporan stok, dasbor, prediksi belanja, Rekap XAI, menu, Kasir, Keuangan, dan Scan Struk menggunakan API backend.

## Prasyarat

- Node.js 24 LTS disarankan agar selaras dengan proyek backend tim.
- npm bawaan Node.js.

## Cara Menjalankan Lokal

Jika repository sudah pernah di-clone, buka PowerShell di folder `frontend` dan jalankan:

```powershell
git pull origin main
cd "lapak steak"
npm.cmd ci
npm.cmd run dev -- --host localhost --port 5173 --strictPort
```

Jika terminal sudah berada di folder `lapak steak`, lewati perintah `cd`. Jalankan backend terlebih dahulu, lalu buka `http://localhost:5173`. Isi `VITE_API_BASE_URL` di `.env.local` jika alamat backend berbeda dari `http://localhost:3000`. Pastikan CORS backend mengizinkan alamat frontend.

### Akun Pengujian

Minta akun pengujian dari pengelola proyek melalui kanal privat.

### Deploy Frontend

Jalankan build dari folder `lapak steak` dan publikasikan output `dist/`.
Atur `VITE_API_BASE_URL` ke URL HTTPS backend dan izinkan origin frontend di konfigurasi CORS backend.
File `public/_redirects` dan `public/_headers` ikut disalin ke hasil build untuk host yang mendukung format tersebut.

## Daftar Script

| Perintah | Kegunaan |
| --- | --- |
| `npm run dev` | Menjalankan server pengembangan Vite. |
| `npm run build` | Membuat build produksi di folder `dist/`. |
| `npm run preview` | Menjalankan pratinjau lokal setelah build. |

## Cakupan Frontend

- **Kasir.** Pesanan makan di tempat atau bungkus, pilihan sesuai menu, dan pengaturan ketersediaan menu. Saat pesanan disimpan, backend memotong stok FIFO menurut resep dan mencatat pemasukan Kasir.
- **Operasional harian.** Dashboard, daftar bahan baku, serta pencatatan stok masuk, pakai, dan buang. Konfirmasi Scan Struk menyimpan stok masuk dan pengeluaran dalam satu transaksi backend.
- **Pemantauan persediaan.** Pemantauan usia simpan per batch dan pemakaian stok dengan metode FIFO.
- **Perencanaan belanja.** Prediksi dan alasan saran beli dari backend. Interval pembaruan mengikuti konfigurasi backend.
- **Keuangan dan laporan.** Pencatatan pemasukan dan pengeluaran, riwayat pemasukan otomatis dari Kasir, serta unduhan laporan stok dan keuangan dalam format Excel (`.xlsx`).
- **Akses pengguna.** Pemilik dan karyawan masuk dengan akun masing-masing dan dapat mengakses fitur operasional, laporan, serta pencatatan transaksi keuangan baru. Kelola Akun khusus pemilik usaha.

## Teknologi

React 19, Vite 7, Tailwind CSS 4, React Router, Recharts, Axios, dan ExcelJS.

Node.js 24 LTS dan npm digunakan untuk menjalankan Vite saat pengembangan dan membuat build produksi.

## Konfigurasi dan Integrasi Backend

Salin `.env.example` ke `.env.local` di folder aplikasi jika perlu mengisi konfigurasi.

| Variabel | Kegunaan |
| --- | --- |
| `VITE_API_BASE_URL` | Alamat backend untuk permintaan API. Default `http://localhost:3000`. |
| `VITE_SUPPORT_WHATSAPP` | Nomor WhatsApp dukungan opsional, dengan kode negara dan tanpa tanda `+`. |

Kontrak API terkini tersedia di `/api/v1/docs` pada server backend. [API_CONTRACT.md](./lapak%20steak/API_CONTRACT.md) berisi usulan awal integrasi.
