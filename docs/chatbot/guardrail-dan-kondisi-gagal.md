# Guardrail dan kondisi gagal Asisten AI

[PRD Asisten AI](prd.md) · [Indeks](../../README.md)

| Tahap | Yang dijaga | Contoh dampak untuk owner |
| --- | --- | --- |
| Pemeriksaan pertanyaan | Cakupan usaha, panduan aplikasi, dan akses data. | Permintaan mengubah catatan stok diarahkan ke pekerjaan yang tersedia di aplikasi. |
| Pemilihan jalur | Topik, entitas, dan rentang yang masuk akal. Aturan sederhana menjadi cadangan saat rencana dari model tidak tersedia. | Pertanyaan lanjutan tentang pengeluaran masih dapat diarahkan ke data keuangan. |
| Pengambilan data | Akses dibatasi pada pembacaan ringkasan yang diizinkan. Rencana pengambilan diperiksa sebelum dijalankan. Sistem memiliki cara baca yang telah disiapkan sebagai cadangan. | Chat mendapatkan data yang dibutuhkan untuk menjelaskan hasil tanpa menjalankan perubahan transaksi. |
| Pemeriksaan jawaban | Cocokkan angka, tanggal, bahan, satuan dan harga dengan informasi yang tersedia. Rapikan istilah internal yang terbawa ke jawaban. | Jawaban yang menyebut harga tanpa dasar bisa diganti dengan ringkasan dari data yang tersedia. |

### Keadaan yang dibedakan di layar

- **Data kosong.** Asisten menjelaskan bahwa transaksi, stok, atau prediksi belum tersedia pada rentang terkait. Jika pencarian panduan kosong, asisten mengarahkan pengguna ke Bantuan.
- **Data terbatas.** Asisten tetap dapat menjelaskan fakta yang ada dan memberi penanda bahwa pola dapat berubah.
- **Prediksi lama atau harga parsial.** Sumber dapat disertai peringatan. Anggaran memakai bagian yang harganya diketahui.
- **Model gagal atau hasil tidak sesuai data.** Jalur utama bisa beralih ke model cadangan. Jika penulisan atau pemeriksaan akhir bermasalah, sistem dapat menyusun jawaban dari data yang tersedia dan mengganti isi yang perlu dikoreksi.
- **Permintaan di luar kemampuan chat.** Asisten memberi respons yang menjelaskan batas bantuannya dan dapat memberi contoh pertanyaan yang sesuai.

[Pemeriksaan pertanyaan dan topik](../../app/services/chat_router.py), [pemeriksaan jawaban dan bentuk pengganti](../../app/services/chat.py#L1370), [catatan pengujian terdahulu](../pengujian-guardrail-chatbot.md).

![Asisten AI membatasi jawaban pada konsultasi operasional Lapak Steak](../images/chatbot/pertanyaan-di-luar-cakupan.png)

*Sesi demo di aplikasi lokal. Pertanyaan pengetahuan umum menerima penjelasan tentang jenis konsultasi yang dilayani.*
