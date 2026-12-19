# Asisten AI

## Cara menggunakan

1. Buka **Laporan → Asisten AI**. Pilih contoh pertanyaan atau ketik sendiri soal stok, belanja, keuangan, atau cara pakai aplikasi.
2. Tekan **Kirim** dan baca jawaban saat teks tampil bertahap. Sumber data ditampilkan saat tersedia.
3. Buka **Riwayat** untuk melanjutkan percakapan atau pilih **Chat baru** untuk mulai dari awal.

## Alur data di frontend

`AsistenAI.jsx` mengirim pertanyaan melalui `chatService.js` ke `POST /api/v1/ai/chat`. Browser membaca respons SSE (`text/event-stream`) dari backend dan menambahkan teks saat diterima. Riwayat sesi diambil dari `/api/v1/ai/chat/sessions`.
