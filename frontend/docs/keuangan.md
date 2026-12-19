# Keuangan dan Analisis XAI Harian

## Cara menggunakan

1. Buka **Keuangan** dan pilih periode laporan untuk melihat uang masuk, uang keluar, dan selisih arus kas.
2. Catat pemasukan atau pengeluaran manual jika transaksi belum tercatat. Penjualan dari Kasir tercatat otomatis.
3. Pilih tanggal WITA pada **Analisis XAI Harian** untuk membaca ringkasan hari itu. Gunakan **Unduh Excel** untuk ekspor sesuai periode laporan.

## Alur data di frontend

`Keuangan.jsx` menggunakan `financeService.js` untuk mengambil ringkasan transaksi dari `/api/v1/finances` dan meminta analisis ke `/api/v1/ai/xai/finance`. `utils/exportReport.js` membuat file Excel dari data periode terpilih.
