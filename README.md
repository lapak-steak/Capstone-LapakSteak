# Lapak Steak — Frontend (A26-CS033)

Frontend aplikasi web untuk proyek capstone **Asah 2026 — Tim A26-CS033**, dengan mitra UMKM **Lapak Steak**. Aplikasi menyediakan Kasir untuk pemilik dan karyawan, serta pengelolaan persediaan dan laporan operasional untuk pemilik usaha.

**Status saat ini.** Login menggunakan API backend. Data operasional dan pengelolaan pengguna masih menggunakan data demo di browser.

## Prasyarat

- Node.js 24 LTS disarankan agar selaras dengan proyek backend tim.
- npm bawaan Node.js.

## Cara Menjalankan Lokal

Jika repository sudah pernah di-clone, buka PowerShell di folder `frontend` dan jalankan:

```powershell
git pull origin main
cd "lapak steak"
npm.cmd ci
npm.cmd run dev
```

Jika terminal sudah berada di folder `lapak steak`, lewati perintah `cd`. Buka URL **Local** yang ditampilkan Vite di terminal. Jalankan backend terlebih dahulu, lalu isi `VITE_API_BASE_URL` di `.env` jika alamatnya berbeda dari `http://localhost:3000`. Pastikan CORS backend mengizinkan alamat frontend.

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

- **Kasir.** Pesanan makan di tempat atau bungkus, pilihan saus dan karbo, pemilihan meja berdasarkan status kosong atau terisi, dan pengaturan ketersediaan menu.
- **Operasional harian.** Dashboard, daftar bahan baku, serta pencatatan stok masuk, pakai, dan buang.
- **Pemantauan persediaan.** Pemantauan usia simpan per batch dan pemakaian stok dengan metode FIFO.
- **Perencanaan belanja.** Estimasi awal berdasarkan rerata pemakaian tujuh hari pada mode demo.
- **Keuangan dan laporan.** Pencatatan pemasukan dan pengeluaran, pemindaian struk dengan OCR, serta unduhan laporan stok dan keuangan dalam format Excel (`.xlsx`).
- **Akses pengguna.** Pemilik usaha dapat mengakses seluruh fitur dan menambah menu. Karyawan hanya dapat mengakses Kasir, termasuk mengaktifkan dan menonaktifkan menu.

## Teknologi

React 19, Vite 7, Tailwind CSS 4, React Router, Recharts, Tesseract.js, Axios, dan ExcelJS.

Node.js 24 LTS dan npm digunakan untuk menjalankan Vite saat pengembangan dan membuat build produksi.

## Konfigurasi dan Integrasi Backend

Salin `.env.example` ke `.env` di folder aplikasi jika perlu mengisi konfigurasi.

| Variabel | Kegunaan |
| --- | --- |
| `VITE_API_BASE_URL` | Alamat backend untuk login. Default `http://localhost:3000`. |
| `VITE_SUPPORT_WHATSAPP` | Nomor WhatsApp dukungan opsional, dengan kode negara dan tanpa tanda `+`. |

Usulan endpoint dan perilaku yang perlu diselaraskan dengan backend tersedia di [API_CONTRACT.md](./lapak%20steak/API_CONTRACT.md).
