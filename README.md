# Lapak Steak — Frontend (A26-CS033)

Frontend aplikasi web untuk proyek capstone **Asah 2026 — Tim A26-CS033**, dengan mitra UMKM **Lapak Steak**. Aplikasi menyediakan Kasir untuk pemilik dan karyawan, serta pengelolaan persediaan dan laporan operasional untuk pemilik usaha.

**Status saat ini.** Login, pengguna, bahan baku, stok FIFO, laporan stok, dasbor, prediksi belanja, dan Rekap XAI menggunakan API backend. Kasir dan Keuangan menyimpan data demo di browser.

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

### Akun Seed Backend

| Peran | Nama pengguna | Kata sandi |
| --- | --- | --- |
| Pemilik usaha | `yulia` | `LapakSteak123!` |
| Karyawan | `budi` | `LapakSteak123!` |

Kata sandi seed dapat berbeda jika dikonfigurasi oleh tim backend.

## Daftar Script

| Perintah | Kegunaan |
| --- | --- |
| `npm run dev` | Menjalankan server pengembangan Vite. |
| `npm run build` | Membuat build produksi di folder `dist/`. |
| `npm run preview` | Menjalankan pratinjau lokal setelah build. |

## Cakupan Frontend

- **Kasir.** Pesanan makan di tempat atau bungkus, pilihan saus dan karbo, varian Hot atau Ice, serta pengaturan ketersediaan menu.
- **Operasional harian.** Dashboard, daftar bahan baku, serta pencatatan stok masuk, pakai, dan buang.
- **Pemantauan persediaan.** Pemantauan usia simpan per batch dan pemakaian stok dengan metode FIFO.
- **Perencanaan belanja.** Prediksi dan alasan saran beli dari backend. Interval pembaruan mengikuti konfigurasi backend.
- **Keuangan dan laporan.** Pencatatan pemasukan dan pengeluaran, pemindaian struk dengan OCR, serta unduhan laporan stok dan keuangan dalam format Excel (`.xlsx`).
- **Akses pengguna.** Pemilik usaha dapat mengakses seluruh fitur dan menambah menu. Karyawan hanya dapat mengakses Kasir, termasuk mengaktifkan dan menonaktifkan menu.

## Teknologi

React 19, Vite 7, Tailwind CSS 4, React Router, Recharts, Tesseract.js, Axios, dan ExcelJS.

Node.js 24 LTS dan npm digunakan untuk menjalankan Vite saat pengembangan dan membuat build produksi.

## Konfigurasi dan Integrasi Backend

Salin `.env.example` ke `.env.local` di folder aplikasi jika perlu mengisi konfigurasi.

| Variabel | Kegunaan |
| --- | --- |
| `VITE_API_BASE_URL` | Alamat backend untuk permintaan API. Default `http://localhost:3000`. |
| `VITE_SUPPORT_WHATSAPP` | Nomor WhatsApp dukungan opsional, dengan kode negara dan tanpa tanda `+`. |

Kontrak API terkini tersedia di `/api/v1/docs` pada server backend. [API_CONTRACT.md](./lapak%20steak/API_CONTRACT.md) berisi usulan awal integrasi.
