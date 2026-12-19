# Alur dan sumber data Asisten AI

[PRD Asisten AI](prd.md) · [Indeks](../../README.md)

## Dari pertanyaan ke jawaban

1. Asisten memeriksa apakah pertanyaan masih terkait usaha atau panduan aplikasi.
2. Model pemilih jalur membaca pertanyaan dan potongan riwayat sesi. Ia memilih topik dan rentang waktu. Untuk lanjutan, ia dapat menuliskan kembali pertanyaan dengan konteks yang diperlukan.
3. Sistem mengumpulkan data yang sesuai, misalnya ringkasan keuangan dan penjualan, prediksi belanja yang sudah dihitung, atau potongan panduan. Pertanyaan gabungan dapat memakai beberapa sumber.
4. Model narasi menjawab berdasarkan bahan yang tersedia. Jawaban muncul bertahap. Sistem memeriksa hasilnya dan bisa mengganti teks yang perlu dikoreksi sebelum hasil akhir ditampilkan.
5. Aplikasi menampilkan jawaban, label sumber, dan penanda kondisi seperti data tipis, prediksi lama, atau estimasi parsial.

Tahap pemilihan data dan penulisan jawaban memakai [dua jalur model](../model-dan-evaluasi.md). Untuk data usaha, model membantu menentukan informasi yang perlu ditarik. Aplikasi membaca data dengan batas yang disediakan dan menyiapkan cara pengambilan berbasis aturan bila rencana utama gagal. [Pemilihan jalur](../../app/services/chat_router.py#L257), [pengumpulan data dan penulisan jawaban](../../app/services/chat.py#L1192).

## Data yang dibaca

| Topik | Asal data | Contoh informasi yang bisa dijelaskan | Bukti |
| --- | --- | --- | --- |
| Keuangan | Catatan pemasukan dan pengeluaran diringkas per hari WITA, kategori, metode pembayaran, dan sumber transaksi. | Selisih kas, pengeluaran bahan, atau total pembayaran QRIS pada rentang yang dipilih. | [Ringkasan sumber](https://github.com/lapak-steak/backend/blob/a288f58/src/database/migrations/1700000000005_restrict_ai_readonly_raw_table_grants.js#L39), [uji jawaban dan sitasi](../../tests/test_chat_finance.py#L36). |
| Penjualan menu | Pesanan kasir dan baris menu diringkas per hari WITA. | Menu terlaris, jumlah porsi, atau pola pesanan. | [Ringkasan penjualan](https://github.com/lapak-steak/backend/blob/a288f58/src/database/migrations/1700000000005_restrict_ai_readonly_raw_table_grants.js#L107), [pemilihan sumber di chat](../../app/services/chat.py#L47). |
| Stok dan FIFO | Daftar bahan, ambang minimum, batch, serta catatan pemakaian dan bahan terbuang. Status stok dibaca terpisah dari aliran stok per hari. | Stok layak, bahan menipis, batch mendekati kedaluwarsa, dan nilai pemborosan jika harga tercatat. | [Status stok](https://github.com/lapak-steak/backend/blob/a288f58/src/database/migrations/1700000000006_unified_xai_chatbot.js#L121), [aliran stok](https://github.com/lapak-steak/backend/blob/a288f58/src/database/migrations/1700000000005_restrict_ai_readonly_raw_table_grants.js#L69), [uji sitasi stok](../../tests/test_chat_stock.py#L34). |
| Prediksi belanja | Ringkasan prediksi atau estimasi statistik yang disiapkan backend untuk tanggal target, meliputi stok, estimasi penggunaan, jumlah beli, dan harga. | Daftar belanja, perkiraan anggaran, dan penanda prediksi lama atau bahan tanpa harga. | [Penyiapan data prediksi](https://github.com/lapak-steak/backend/blob/a288f58/src/services/ai/controller/aiController.js#L1373), [uji prediksi dan harga](../../tests/test_chat_prediction.py#L76). |
| Panduan | Potongan Panduan Lapak Steak yang disiapkan tim dan disimpan untuk pencarian. | Langkah mencatat stok atau memahami status usia simpan. | [Potongan asli, skor, dan screenshot](rag-panduan.md#dari-sumber-asli-ke-jawaban-demo). |

Saat membaca basis data, asisten memakai ringkasan yang diizinkan untuk topik terkait. Ringkasan stok memisahkan stok layak, mendekati kedaluwarsa, dan yang sudah kedaluwarsa. Jika rencana pengambilan awal gagal atau hasilnya kosong, alur keuangan dan stok dapat memakai cara pembacaan yang sudah disiapkan sistem. Pemeriksaan pada database demo mengonfirmasi bahwa peran pembaca AI dapat memakai ringkasan keuangan dan stok, sementara akses langsung ke catatan keuangan dan batch stok dibatasi. [Pembatasan izin](https://github.com/lapak-steak/backend/blob/a288f58/src/database/migrations/1700000000005_restrict_ai_readonly_raw_table_grants.js#L137), [uji pengambilan cadangan](../../tests/test_chat_finance.py#L115).

## Analisis tren di Asisten AI

Pada analisis tren, asisten menggunakan topik dan rentang pada pertanyaan untuk memilih ringkasan harian. Saat pengguna meneruskan pertanyaan, riwayat pendek dapat membantu menentukan topik yang dirujuk. Instruksi pemilih jalur memberi contoh rentang hari dan periode. [Instruksi pemilihan periode](../../app/prompts/chat.py#L33), [bukti pemakaian konteks lanjutan](memori-jangka-pendek.md#percakapan-yang-diperiksa).

Perbandingan yang dijelaskan bergantung pada bentuk pertanyaan dan data yang ditemukan. Jika data jarang, aplikasi dapat menampilkan penanda data terbatas. Repo juga memiliki [alur pembanding periode tetap](../xai/output.md#perbandingan-periode-tetap) yang menyiapkan hasil dalam format tersendiri.

Pada salah satu percobaan demo, permintaan perbandingan 7 hari dengan 7 hari sebelumnya hanya menghasilkan ringkasan satu jendela 7 hari, walaupun data demo mencakup rentang yang lebih panjang. Asisten menyebut bahwa pembanding belum didapat. Periksa rentang yang tertulis di jawaban dan label sumber sebelum memakai hasilnya sebagai perbandingan periode.

![Asisten AI menampilkan ringkasan pengeluaran bahan baku dan label Data Keuangan tiga hari](../images/chatbot/tren-pengeluaran.png)

*Sesi demo di aplikasi lokal. Jawaban menunjukkan total tiga hari dan label sumber **Data Keuangan (3 hari)**. Dalam percobaan ini, hasil mengelompokkan angka ke dua periode. Rincian tiap tanggal yang diminta belum tampil.*

| Tanggal WITA | Pengeluaran kategori bahan baku yang dibaca ulang dari data demo |
| --- | ---: |
| 17 Desember 2026 | Rp191.506 |
| 18 Desember 2026 | Rp185.753 |
| 19 Desember 2026 | Rp180.000 |
| **Total** | **Rp557.259** |

Jawaban menyatukan dua hari pertama menjadi Rp377.259 dan menampilkan Rp180.000 untuk hari terakhir. Catatan sesi menunjukkan jalur pembacaan cadangan setelah pengambilan awal kosong. Model tetap menulis narasinya. [Cuplikan label sumber yang tersimpan](output.md#hasil-pemeriksaan-dan-label-sumber), [pemilihan cadangan](../../app/services/chat.py#L408).

## Contoh prediksi belanja di chat

Untuk target belanja 20 Desember 2026, hasil prediksi demo menyarankan 7,5 kg Ayam Fillet dan 2 kg Wortel. Bersama harga acuan Rp40.000/kg dan Rp12.000/kg, jumlahnya Rp324.000. Angkanya cocok dengan [Rekap XAI Daftar Belanja](../xai/output.md#rekap-belanja).

![Jawaban prediksi belanja dengan dua jumlah beli, total Rp324.000, dan label Prediksi ML dan Harga](../images/chatbot/prediksi-belanja.png)

*Sesi demo di aplikasi lokal. Label **Prediksi ML & Harga** menunjukkan jenis sumber yang dipakai. Catatan sumber yang tersimpan menyatakan **estimasi statistik** untuk kedua bahan, dan jawaban menyebutkannya di bawah rincian.*
