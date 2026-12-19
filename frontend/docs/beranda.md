# Beranda

## Cara menggunakan

1. Buka **Beranda** untuk melihat jumlah bahan aktif, stok yang perlu ditambah, dan batch yang perlu dicek.
2. Pilih periode **7, 14, atau 30 hari** untuk menyesuaikan ringkasan penjualan dan grafik stok.
3. Lihat **Aktivitas terbaru** untuk memeriksa pergerakan yang tercatat di aplikasi.

## Alur data di frontend

`Dashboard.jsx` mengambil ringkasan dan analitik melalui `inventoryService.js`. Backend menyediakan data melalui `/api/v1/dashboard/summary` dan `/api/v1/dashboard/analytics`. Pilihan periode dikirim sebagai rentang tanggal untuk ringkasan dan grafik.
