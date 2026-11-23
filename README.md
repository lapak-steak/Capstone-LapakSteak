# Lapak Steak — Frontend (A26-CS033)

Frontend aplikasi web untuk proyek capstone **Asah 2026 — Tim A26-CS033**, dengan mitra UMKM **Lapak Steak**. Aplikasi membantu pemilik dan karyawan mencatat transaksi, mengelola bahan baku, dan memantau operasional usaha.

**Status saat ini.** Frontend dapat dijalankan secara lokal dalam mode demo. Data demo tersimpan di browser. Alur integrasi dengan backend masih menunggu implementasi adapter API.

## Prasyarat

- Node.js 24 LTS disarankan agar selaras dengan proyek backend tim.
- npm bawaan Node.js.

## Cara Menjalankan Lokal

Setelah clone repository, jalankan perintah berikut dari root repository melalui PowerShell.

```powershell
cd "lapak steak"
npm ci
npm run dev
```

Buka `http://localhost:5173` atau URL yang ditampilkan Vite di terminal. Mode demo dapat digunakan tanpa menjalankan backend atau menyiapkan file `.env`.

### Akun Demo

| Peran | Nama pengguna | Kata sandi |
| --- | --- | --- |
| Pemilik usaha | `yulia` | `demo123` |
| Karyawan | `budi` | `demo123` |

## Daftar Script

| Perintah | Kegunaan |
| --- | --- |
| `npm run dev` | Menjalankan server pengembangan Vite. |
| `npm run build` | Membuat build produksi di folder `dist/`. |
| `npm run preview` | Menjalankan pratinjau lokal setelah build. |

## Cakupan Frontend

- **Operasional harian.** Dashboard, kasir, daftar bahan baku, serta pencatatan stok masuk, pakai, dan buang.
- **Pemantauan persediaan.** Pemantauan usia simpan per batch dan pemakaian stok dengan metode FIFO.
- **Perencanaan belanja.** Estimasi awal berdasarkan rerata pemakaian tujuh hari pada mode demo.
- **Keuangan dan laporan.** Pencatatan pemasukan dan pengeluaran, pemindaian struk dengan OCR, serta laporan stok dan keuangan.
- **Akses pengguna.** Tampilan dan menu disesuaikan dengan peran pemilik usaha atau karyawan dalam mode demo.

## Teknologi

React 19, Vite 7, Tailwind CSS 4, React Router, Recharts, Tesseract.js, dan Axios.

Node.js 24 LTS dan npm digunakan untuk menjalankan Vite saat pengembangan dan membuat build produksi.

## Konfigurasi dan Integrasi Backend

Salin `.env.example` ke `.env` di folder aplikasi jika perlu mengisi konfigurasi.

| Variabel | Kegunaan |
| --- | --- |
| `VITE_API_BASE_URL` | Alamat dasar klien Axios untuk integrasi backend. Operasi demo saat ini memakai layanan lokal. |
| `VITE_SUPPORT_WHATSAPP` | Nomor WhatsApp dukungan opsional, dengan kode negara dan tanpa tanda `+`. |

Usulan endpoint dan perilaku yang perlu diselaraskan dengan backend tersedia di `lapak steak/API_CONTRACT.md`.
