# Catat Stok dan Pantau Usia Simpan

## Cara menggunakan

1. Di **Catat stok**, pilih **Stok Masuk**, **Stok Terpakai**, atau **Bahan Rusak**. Isi bahan dan jumlah, lalu simpan catatan.
2. Untuk pembelian dengan struk, pilih **Scan struk**. Periksa bahan, jumlah, satuan, dan harga yang terbaca sebelum konfirmasi.
3. Buka **Pantau Usia Simpan** untuk memeriksa status batch. Batas simpan ditampilkan dalam WITA. Untuk batch kedaluwarsa yang masih tersisa, gunakan **Catat terbuang**.

## Alur data di frontend

`inventoryService.js` mengambil batch dan mencatat mutasi stok. `receiptOcr.js` mengunggah foto struk, memeriksa hasil pemindaian, dan mengirim hasil yang sudah disetujui pengguna. Laporan stok dapat diunduh sebagai Excel dari halaman **Catat stok**.
