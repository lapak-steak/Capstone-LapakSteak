# Kasir

## Cara menggunakan

1. Buka **Kasir**, pilih menu, lalu atur jumlah dan pilihan penyajian jika tersedia.
2. Pilih jenis pesanan **Makan di tempat** atau **Bungkus**. Isi nama dan catatan jika diperlukan.
3. Pilih **Simpan Pesanan**, lalu cek hasilnya di **Riwayat pesanan**. Gunakan **Atur menu** untuk mengelola menu, foto, ketersediaan, dan resep.

## Alur data di frontend

`Kasir.jsx` memakai `orderService.js` untuk membaca menu dan mengirim pesanan ke `POST /api/v1/cashier/transactions`. Backend memotong stok menurut resep dan urutan FIFO, lalu mencatat pemasukan dari pesanan. `MenuKasir.jsx` menangani pengaturan menu.
