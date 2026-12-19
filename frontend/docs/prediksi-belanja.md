# Prediksi Belanja dan Rekap XAI

## Cara menggunakan

1. Buka **Prediksi Belanja**, lalu cek **Target kebutuhan**, **Terakhir dihitung**, dan **Jadwal berikutnya**.
2. Lihat **Saran belanja** dan **Estimasi anggaran**. Jika hasil ditandai **Data lama**, bandingkan dengan stok aktual sebelum belanja.
3. Pilih **Analisis XAI Belanja** untuk melihat alasan pembelian, estimasi biaya, dan tindakan prioritas jika tersedia.

## Alur data di frontend

`shoppingService.js` mengambil prediksi terjadwal dari `/api/v1/ai/predict/latest` dan penjelasan dari `/api/v1/ai/xai-recap`. `PrediksiBelanja.jsx` menampilkan sumber per bahan ketika informasi itu tersedia, seperti **Model ML** atau **Estimasi statistik**. Jadwal pembaruan diatur oleh backend.
