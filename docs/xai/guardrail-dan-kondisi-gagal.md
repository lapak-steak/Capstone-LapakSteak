# Guardrail dan kondisi gagal XAI

[PRD XAI](prd.md) · [Indeks](../../README.md)

Guardrail adalah pemeriksaan yang membantu memastikan ringkasan tetap sesuai data. Misalnya, bila hasil prediksi menyatakan 3 kg dan harga satuan belum tercatat, narasi harus mempertahankan 3 kg serta mengakui bahwa harga masih kosong.

| Keadaan | Respons sistem | Artinya bagi pembaca |
| --- | --- | --- |
| Bentuk narasi lengkap dan klaim sesuai sumber | Gunakan ringkasan AI. | Angka dan temuan dapat dibandingkan dengan data sumber. |
| Narasi tidak lengkap atau menyebut klaim yang tidak ditopang data | Jika waktu masih tersedia, minta satu kali perbaikan. Jika hasil tetap gagal, susun ringkasan berdasarkan aturan dan data. | Pembaca bisa mendapat ringkasan yang lebih sederhana. |
| Model utama tidak tersedia atau melewati batas waktu | Coba model cadangan dalam jatah waktu. Gunakan hasil berbasis aturan sesuai kesiapan data jika narasi gagal. | Aplikasi masih bisa menjelaskan angka yang tersedia. |
| Harga bahan kosong | Tampilkan status harga kosong. Total hanya memasukkan bahan yang memiliki subtotal. | Total merupakan anggaran parsial. |
| Catatan hari pilihan kosong atau pembanding terlalu sedikit | Buat ringkasan keadaan tanpa meminta model menebak tren. | Pembaca mendapat konteks data kosong atau terbatas. |
| Data yang diperlukan gagal dibaca | Sampaikan kendala atau gunakan data lain jika alur tersebut memilikinya. | Analisis bisa belum tersedia dan dapat dicoba kembali. |

Pemeriksaan mencakup angka, tanggal, nama bahan, kesesuaian arah perubahan, dan klaim penyebab. Jalur analisis periode mengambil data melalui akses baca yang terbatas. Ketika cara pengambilan data yang direncanakan model bermasalah, tersedia cara pengambilan data yang telah disiapkan sistem.

Lihat penanda guardrail dan label **Estimasi statistik** pada [screenshot rekap belanja](output.md#rekap-belanja). Rincian saran beli, total, dan tindakan FIFO tetap disajikan dari data demo.

[Pemeriksaan rekap](../../app/services/xai_recap.py), [pemeriksaan keuangan](../../app/services/xai_finance.py), [pemeriksaan tren](../../app/services/xai_timeseries.py), [uji rekap](../../tests/test_xai_recap.py), [uji analisis harian](../../tests/test_xai_finance.py).
