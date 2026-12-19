# Arsitektur Frontend Lapak Steak

Frontend Lapak Steak adalah aplikasi satu halaman berbasis React yang berjalan di browser. Antarmuka memanggil REST API Express melalui `/api/v1`. Express menangani autentikasi, penyimpanan transaksi, dan komunikasi dengan layanan AI.

## Struktur kode

Kode aplikasi berada di folder [`frontend/lapak steak/`](../lapak%20steak/).

| Lokasi | Tanggung jawab |
| --- | --- |
| [`src/App.jsx`](../lapak%20steak/src/App.jsx) | Mendefinisikan rute halaman dan memasang layout setelah login. |
| [`src/routes/navigation.js`](../lapak%20steak/src/routes/navigation.js) | Menentukan menu dan grup di sidebar. |
| [`src/pages/`](../lapak%20steak/src/pages/) | Merangkai tampilan dan alur tiap fitur, seperti Kasir, Catat Stok, dan Asisten AI. |
| [`src/components/`](../lapak%20steak/src/components/) | Menyediakan layout, grafik, tabel, input, dan dialog yang dipakai bersama. |
| [`src/context/`](../lapak%20steak/src/context/) dan [`src/hooks/`](../lapak%20steak/src/hooks/) | Mengelola sesi, notifikasi, pengambilan data, dan pemuatan ulang. |
| [`src/services/`](../lapak%20steak/src/services/) | Memanggil API dan menyiapkan respons backend untuk halaman. |
| [`src/utils/`](../lapak%20steak/src/utils/) dan [`test/`](../lapak%20steak/test/) | Berisi utilitas format dan validasi, pembuatan laporan, serta tes fungsi frontend. |

## Alur data

`authService.js` menyertakan token Bearer pada permintaan API dan mencoba memperbarui token saat masa akses habis. `MainLayout.jsx` memeriksa sesi, lalu `access.js` membatasi menu Pengguna untuk Pemilik Usaha. Backend memvalidasi izin setiap permintaan.

Cache hasil Prediksi, Rekap XAI, dan Analisis XAI diperbarui sesuai perubahan data terkait. Cache sesi dibersihkan saat pengguna keluar atau sesi kedaluwarsa.
