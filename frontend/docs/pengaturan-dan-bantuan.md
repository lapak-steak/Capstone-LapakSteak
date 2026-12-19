# Pengaturan dan Bantuan

## Cara menggunakan

1. Buka **Daftar Bahan & Harga** untuk mengelola nama bahan, satuan, batas aman, dan harga acuan.
2. Pemilik Usaha dapat membuka **Pengguna** untuk mengelola akun staf.
3. Pilih **Bantuan** untuk membaca langkah penggunaan tiap fitur yang tersedia untuk akun yang sedang masuk.

## Alur data di frontend

Daftar bahan memakai `inventoryService.js`, sedangkan pengelolaan akun memakai `userService.js`. Akses halaman diperiksa melalui `access.js`. `Bantuan.jsx` menampilkan topik dari `src/data/mockHelp.js` sesuai akses pengguna.
