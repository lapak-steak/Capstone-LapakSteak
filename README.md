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
| `npm test` | Menjalankan unit test frontend (`21` tes: helper OCR, konversi satuan, harga, & tampilan usia simpan). |

## Cakupan Frontend

- **Beranda.** Pantau stok layak pakai (`46` bahan aktif), batch yang perlu diperiksa, aktivitas terbaru, dan Ringkasan Penjualan dan Stok. Pilihan periode 7, 14, dan 30 hari berlaku untuk ringkasan dan grafik stok.
- **Kasir.** Catat pesanan makan di tempat atau bungkus (`20` menu aktif & `134` resep), lihat riwayat, serta atur menu, foto, ketersediaan, dan resep. Saat pesanan disimpan, backend memotong stok FIFO sesuai resep dan mencatat pemasukan Kasir.
- **Catat stok dan Pantau Usia Simpan.** Catat stok masuk, terpakai, dan rusak. Pantau batch berdasarkan batas simpan (zona waktu WITA), pindai struk belanja dengan konversi satuan otomatis, hitung harga satuan dari subtotal, penanda bahan tidak cocok, buka ulang struk belum dikonfirmasi, dan unduh laporan stok Excel.
- **Prediksi Belanja dan Rekap XAI.** Lihat saran pembelian (model prediksi untuk 5 bahan segar utama dan estimasi statistik untuk 41 bahan lainnya), estimasi anggaran, dan alasan saran. Jadwal pembaruan prediksi mengikuti konfigurasi backend.
- **Keuangan.** Catat pemasukan dan pengeluaran, lihat Analisis XAI Harian, cek transaksi otomatis dari Kasir dan belanja bahan, serta unduh laporan arus kas Excel.
- **Asisten AI (Chatbot 2 Arah SSE).** Tanya jawab operasional stok, keuangan, menu, prediksi belanja, dan panduan aplikasi secara *streaming* (`text/event-stream`), lengkap dengan riwayat sesi per pengguna dan mode cadangan otomatis saat layanan AI tidak tersedia.
- **Pengaturan.** Kelola bahan dan harga, atau buka menu Bantuan untuk mencari tutorial. Pemilik usaha dan staf menggunakan akun masing-masing. Menu Pengguna khusus Pemilik Usaha.

## Bukti Pengujian & Responsivitas

- **Unit Tests (`npm test`):** `21/21` lulus (ekstraksi & konversi satuan OCR, perhitungan otomatis harga satuan dari subtotal, validasi form konfirmasi, dan tampilan batas usia simpan WITA).
- **Production Build (`npm run build`):** Lulus tanpa error dan bebas dari referensi alamat lokal (`localhost`) pada berkas build produksi `dist/`.
- **Uji Integrasi & Tampilan Responsif:** Lulus `26/26` skenario integrasi Scan Struk OCR (menggunakan simulasi layanan AI) + `10/10` verifikasi konsistensi database PostgreSQL 17, serta uji tampilan responsif di 4 ukuran layar (Desktop `1920×1080`, Laptop `1280×800`, Ponsel `390×844` & `440×956`) pada seluruh 10 halaman utama dengan `0` error konsol browser.

### Keterbatasan

- **Ketergantungan Koneksi & Layanan Backend/AI:** Aplikasi web membutuhkan koneksi ke API backend agar transaksi dapat tersimpan (belum mendukung mode *offline-first*). Fitur pembacaan struk otomatis (OCR) dan jawaban AI generatif juga bergantung pada ketersediaan layanan AI; bila sedang tidak tersedia, pengguna tetap dapat mencatat stok masuk dan melihat estimasi belanja secara manual/cadangan.
- **Akurasi Pembacaan Struk Foto:** Pengujian otomatis alur Scan Struk dilakukan menggunakan simulasi respons AI dan data contoh. Pada penggunaan nyata, hasil pembacaan bergantung pada pencahayaan dan kejelasan foto struk, sehingga pengguna tetap diminta memeriksa dan mengonfirmasi jumlah, satuan, serta harga sebelum data disimpan.
- **Cakupan Pengujian Lapangan:** Evaluasi antarmuka dan alur kerja baru dilakukan oleh tim pengembang secara internal menggunakan data simulasi, belum melalui pengujian penggunaan jangka panjang di operasional harian UMKM.

## Teknologi

React 19, Vite 7, Tailwind CSS 4, React Router, Recharts, Axios, dan ExcelJS.

Node.js 24 LTS dan npm digunakan untuk menjalankan Vite saat pengembangan dan membuat build produksi.

## Konfigurasi dan Integrasi Backend

Salin `.env.example` ke `.env.local` di folder aplikasi jika perlu mengisi konfigurasi. File `.env.local` dan folder `dist/` diabaikan Git.

| Variabel | Kegunaan |
| --- | --- |
| `VITE_API_BASE_URL` | Alamat backend untuk permintaan API. Default `http://localhost:3000`. |

Kontrak API yang berlaku tersedia di `/api/v1/docs` pada server backend. [API_CONTRACT.md](./lapak%20steak/API_CONTRACT.md) adalah arsip rancangan awal.
