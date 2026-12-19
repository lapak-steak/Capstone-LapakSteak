# RAG Panduan Aplikasi

[PRD Asisten AI](prd.md) · [Indeks](../../README.md)

*Retrieval-Augmented Generation* (RAG) berarti mencari bahan rujukan sebelum menyusun jawaban. Untuk pertanyaan seperti “Bagaimana mencatat bahan rusak?”, asisten mencari bagian panduan yang membahas waste, lalu menggunakan langkah yang ditemukan. Cara ini berguna karena panduan berisi aturan khusus Lapak Steak, termasuk yang harus dilakukan ketika batch kedaluwarsa. [LangChain retrieval](https://docs.langchain.com/oss/python/deepagents/retrieval), [pencarian hibrida Supabase](https://supabase.com/docs/guides/ai/hybrid-search).

## Asal pengetahuan dan pencarian

1. Tim menyiapkan potongan panduan bertopik, masing-masing dengan judul dan isi. Repo backend memuat 38 potongan yang mencakup kasir, stok, FIFO, keuangan, prediksi, hak akses, dan penggunaan Asisten AI.
2. Isi panduan disiapkan untuk pencarian di PostgreSQL Supabase dengan pgvector. `gemini-embedding-001` mengubah potongan panduan dan pertanyaan menjadi representasi makna berdimensi 768.
3. Pencarian menggabungkan kecocokan **makna** (bobot 70%) dan kecocokan **kata** (bobot 30%). Potongan dengan skor gabungan di bawah 0,62 disaring. Contohnya “bahan rusak” dan “waste” dapat tetap berhubungan walau pengguna memakai istilah berbeda.
4. Asisten menggunakan hingga empat potongan yang lolos kecocokan. Hasil yang dibawa untuk tampilan memuat hingga dua sitasi unik panduan. Labelnya dapat berbentuk **Panduan · Mencatat Stok Terpakai Tambahan dan Bahan Rusak (Waste)**.
5. Jika panduan adalah satu-satunya sumber yang diperlukan dan pencarian tidak membawa potongan yang layak, asisten menyampaikan bahwa topik belum ditemukan dan mengarahkan pengguna ke halaman Bantuan.

RAG ini menggunakan bahan panduan untuk menjawab langkah aplikasi. Pertanyaan seperti “Berapa stok hari ini?” mengambil data operasional, sedangkan pertanyaan yang mencampur kondisi stok dan cara mencatatnya dapat memakai kedua sumber. [Isi panduan](https://github.com/lapak-steak/backend/blob/a288f58/src/database/seeds/guidebookData.js), [pencarian hibrida yang dipakai](https://github.com/lapak-steak/backend/blob/a288f58/src/database/migrations/1700000000006_unified_xai_chatbot.js#L224), [proses pencarian](../../app/services/chat_rag.py), [uji jawaban dan sitasi](../../tests/test_chat_rag.py).

## Dari sumber asli ke jawaban demo

Saat demo diperiksa kembali, database berisi **38 potongan** dengan **768 dimensi** per embedding. Jawaban pada screenshot memiliki dua sitasi tersimpan. Skor di bawah adalah kecocokan pencarian yang dicatat pada demo.

| Potongan yang ditemukan | Bagian yang relevan untuk jawaban | Skor |
| --- | --- | ---: |
| [Mencatat Stok Terpakai Tambahan dan Bahan Rusak (Waste)](https://github.com/lapak-steak/backend/blob/a288f58/src/database/seeds/guidebookData.js#L61) | Menu Bahan Rusak untuk bahan rusak, serta Catat terbuang pada batch kedaluwarsa. | 0,82 |
| [Playbook Operasional Harian, Mingguan, dan Bulanan untuk Owner dan Staf](https://github.com/lapak-steak/backend/blob/a288f58/src/database/seeds/guidebookData.js#L187) | Pengecekan dan pembersihan batch kedaluwarsa pada tahap tutup toko. | 0,79 |

[Pemasukan dokumen dan embedding](https://github.com/lapak-steak/backend/blob/a288f58/src/scripts/ingestGuidebook.js#L26), [pembentukan label sumber](../../app/services/chat.py#L1257), [uji pencarian tanpa potongan yang cocok](../../tests/test_chat_rag.py#L101).

![Jawaban cara mencatat bahan rusak dengan label sumber panduan di bawah jawaban](../images/chatbot/jawaban-dengan-panduan.png)

*Sesi demo di aplikasi lokal. Judul sumber di bawah jawaban membantu pemilik melihat bagian panduan yang ditemukan.*
