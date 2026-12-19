# Cara kerja XAI

[PRD XAI](prd.md) · [Indeks](../../README.md)

XAI menerima angka yang sudah dikumpulkan aplikasi, lalu membantu pembaca memahami artinya. Model terutama menjelaskan temuan dan saran. Perhitungan angka seperti jumlah beli, subtotal, dan pembanding periode berasal dari data serta aturan sistem.

## Rekap XAI Daftar Belanja

1. Aplikasi menyiapkan prediksi pemakaian bahan untuk hari target, stok yang masih layak, batas minimum, batch mendekati kedaluwarsa, pemborosan tujuh hari, dan harga acuan yang tersedia. Data prediksi dapat berasal dari model stok atau estimasi statistik.
2. Sistem menghitung jumlah beli dengan mempertimbangkan prediksi, persediaan layak, dan kebutuhan cadangan. Daftar belanja memasukkan jumlah beli positif. Subtotal dihitung untuk bahan dengan harga tersedia.
3. Model menulis ringkasan serta menjelaskan prioritas belanja atau urutan pemakaian batch. FIFO (*First In, First Out*) membantu pemilik memprioritaskan stok lama yang masih layak.
4. Sistem memeriksa klaim model dan merakit hasil untuk panel. Angka harga, jumlah, dan total berasal dari perhitungan sistem. Anggaran diberi label parsial saat ada bahan yang belum memiliki harga.

Bila sebuah bahan memiliki stok layak yang cukup tetapi ada batch yang perlu dipakai lebih dulu, tindakan FIFO bisa penting walaupun saran beli bahan itu nol. [Pengumpulan operasional dan belanja](https://github.com/lapak-steak/backend/blob/a288f58/src/services/ai/repositories/aiRepository.js#L207), [hasil rekap dan pemeriksaan](../../app/services/xai_recap.py), [model stok](../model-dan-evaluasi.md#model-stok-yang-menjadi-sumber-xai-dan-chat).

## Analisis XAI Harian

1. Aplikasi mengambil transaksi keuangan untuk tanggal pilihan dan tujuh hari kalender sebelumnya, mengikuti WITA.
2. Sistem menyusun pemasukan, pengeluaran, arus kas bersih, kategori, metode pembayaran, dan pembanding dari hari yang punya catatan. Arus kas bersih berarti uang masuk dikurangi uang keluar.
3. Model menyusun judul, ringkasan untuk staf, sorotan yang bisa ditelusuri ke data, dan catatan pemilik. Contohnya, pengeluaran hari ini dapat lebih tinggi daripada rata-rata tujuh hari sebelumnya.
4. Bila tanggal pilihan kosong atau hari aktif pembanding kurang dari dua, sistem dapat langsung menyusun hasil berbasis aturan. Aplikasi memberi konteks ketika data belum cukup untuk membaca tren.

[Pengumpulan data keuangan](https://github.com/lapak-steak/backend/blob/a288f58/src/services/ai/repositories/aiRepository.js#L1162), [penyusunan analisis harian](../../app/services/xai_finance.py).

Pada data demo, nilai tanggal 19 Desember 2026 dibandingkan dengan tujuh hari aktif pada 12–18 Desember 2026. Pemeriksaan ulang data menghasilkan angka berikut, yang mendasari kartu di [screenshot Analisis Harian](output.md#analisis-harian).

| Angka | Tanggal pilihan | Rata-rata tujuh hari sebelumnya | Perubahan |
| --- | ---: | ---: | ---: |
| Pemasukan | Rp600.000 | Rp686.852 | −12,64% |
| Pengeluaran | Rp220.000 | Rp247.656 | −11,17% |
| Arus kas bersih | Rp380.000 | Rp439.196 | −13,48% |

## Perbandingan periode dan tren di Asisten AI

Repo menyediakan alur pembanding tetap selama **7 vs 7 hari** atau **30 vs 30 hari**. Alur tersebut membaca rekap harian, menghitung perubahan, lalu menyusun ringkasan, daftar temuan, dan rekomendasi. Topiknya meliputi keuangan, aliran stok dan pemborosan, atau ringkasan bisnis.

Pemilik juga dapat mengajukan pertanyaan tren langsung di **Asisten AI**. Chat membaca topik, entitas, serta rentang yang disebut pengguna, mengambil ringkasan dari sumber yang relevan, lalu menjelaskannya. Tampilan untuk pengalaman itu ada di Asisten AI. [Alur pembanding tetap](../../app/services/xai_timeseries.py), [tren melalui percakapan](../chatbot/alur-dan-data.md#analisis-tren-di-asisten-ai).
