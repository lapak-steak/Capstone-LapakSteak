# Memori jangka pendek Asisten AI

[PRD Asisten AI](prd.md) · [Indeks](../../README.md)

Pengguna bertanya cara mencatat bahan rusak lalu menulis “Bisa ringkas jadi dua langkah?” Pesan kedua berisi permintaan untuk meringkas. Memori jangka pendek memberi konteks bahan rusak dari percakapan yang sama agar pengguna bisa melanjutkan tanpa mengulang topik. [LangChain short-term memory](https://docs.langchain.com/oss/python/langchain/short-term-memory), [OpenAI Cookbook tentang memori sesi](https://developers.openai.com/cookbook/examples/agents_sdk/session_memory).

## Yang disimpan dan yang dibaca model

1. Sesi dan pesan tersimpan di PostgreSQL Supabase agar pengguna dapat membuka kembali riwayat chat.
2. Saat pertanyaan baru masuk, backend mengambil hingga **10 pesan terdahulu yang lolos penyaringan** dari sesi tersebut, mulai dari yang paling baru, lalu menyusunnya kembali dalam urutan percakapan. Pesan pemilik dan asisten sama-sama dihitung. Pertanyaan baru dikirim sebagai pertanyaan saat ini. Pasangan pertanyaan dan balasan berstatus diblokir disaring dari konteks berikutnya.
3. Layanan AI membatasi panjang konteks yang diteruskan. Untuk memilih topik, batasnya 1.800 karakter total dan 240 karakter per pesan. Untuk menulis jawaban, batasnya 5.200 karakter total dan 1.000 karakter per pesan. Percakapan terbaru didahulukan. Jika pesan sangat panjang, jumlah yang diteruskan dapat kurang dari 10.
4. Konteks membantu model memilih topik dan memahami rujukan. Model penulis juga mendapat bagian konteks untuk menjaga kesinambungan jawaban. Data bisnis tetap diambil sesuai pertanyaan yang ditanyakan.

Riwayat yang terlihat dan jendela memori mempunyai batas yang berbeda. Pengguna dapat melihat pesan lama yang tersimpan, sementara model mendapatkan konteks terbaru yang dipilih untuk menjawab pertanyaan saat ini. Percakapan baru menggunakan sesi baru. Batas ini menjaga konteks tetap relevan dan ukuran masukan tetap terkendali.

[Pembacaan riwayat per sesi](https://github.com/lapak-steak/backend/blob/a288f58/src/services/ai/repositories/aiRepository.js#L1381), [batas konteks pesan](../../app/services/chat_memory.py), [konteks pada pemilih topik](../../app/services/chat_router.py#L257), [konteks pada penulis jawaban](../../app/prompts/chat.py#L206).

## Percakapan yang diperiksa

Catatan demo berisi dua pesan pengguna dan dua balasan pada sesi yang sama. Setelah “Bisa ringkas jadi dua langkah?”, jawaban kedua tetap membahas **Bahan Rusak** dan **Catat terbuang**, dengan dua label panduan pendukung.

![Pertanyaan lanjutan yang diringkas menjadi dua langkah tentang bahan rusak di sesi yang sama](../images/chatbot/memori-dua-pesan.png)

*Sesi demo dibuka kembali dari riwayat aplikasi lokal.*

| Yang diperiksa | Bukti |
| --- | --- |
| Batas, urutan, dan penyaringan konteks | Tes backend memeriksa 10 pesan terdahulu, penyaringan pasangan diblokir, dan pertanyaan terbaru dikirim sekali. [Uji riwayat backend](https://github.com/lapak-steak/backend/blob/a288f58/test/chat.test.js#L1266). |
| Riwayat dipakai untuk pemilihan topik dan jawaban | Tes AI memeriksa riwayat yang diterima kedua tahap dan pengurangan konteks ketika pesan terlalu panjang. [Uji konteks model](../../tests/test_chat_memory.py#L64). |
| Pertanyaan lanjutan mengarahkan pencarian panduan | Tes menangkap pertanyaan mandiri yang diteruskan ke pencarian. Screenshot menunjukkan topik yang bertahan di layar dan tes memeriksa jalan datanya. [Uji penulisan ulang](../../tests/test_chat_memory.py#L147). |
