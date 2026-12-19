# PRD Asisten AI

[Kembali ke indeks](../../README.md)

## Masalah dan pengguna

Pemilik usaha sering perlu membaca gabungan informasi stok, keuangan, dan prediksi. Misalnya, ia ingin tahu bahan apa yang menipis, berapa anggaran belanja besok, atau bagaimana pengeluaran berubah selama dua minggu. Asisten AI memberi satu tempat untuk bertanya dalam bahasa Indonesia dan melihat sumber yang mendasari jawaban.

## Cakupan

| Pekerjaan pengguna | Contoh pertanyaan | Hasil yang diharapkan |
| --- | --- | --- |
| Membaca arus kas dan penjualan | “Bagaimana tren pengeluaran selama 14 hari terakhir?” | Ringkasan periode, nilai penting, dan sumber data. |
| Memantau stok, FIFO, dan waste | “Bahan apa yang stoknya menipis dan batch apa yang perlu dipakai dulu?” | Daftar bahan yang relevan dengan satuan dan statusnya. |
| Merencanakan belanja | “Berapa anggaran belanja besok, dan bahan mana yang belum punya harga?” | Saran jumlah beli, perkiraan biaya yang tersedia, dan penanda harga kosong. |
| Membaca panduan aplikasi | “Bagaimana mencatat bahan rusak?” | Langkah dari panduan resmi dan label bagian panduan yang dipakai. |
| Meneruskan pertanyaan | “Kalau 30 hari terakhir?” setelah membahas pengeluaran. | Lanjutan memakai topik yang masih relevan dalam sesi yang sama. |

Pengguna bisa memilih pertanyaan singkat atau menuliskan pertanyaan sendiri. Chat menjelaskan data dan cara kerja aplikasi. Perubahan transaksi, stok, dan harga dikerjakan lewat alur aplikasi yang memang disediakan untuk pekerjaan tersebut.

## Kriteria penerimaan

- Jawaban diawali inti, lalu detail yang membantu, dengan bahasa Indonesia dan format yang mudah dipindai.
- Jumlah, tanggal, satuan, nama, serta perubahan yang disebut dapat ditelusuri ke sumber yang dipakai.
- Pengguna bisa melihat label sumber, termasuk judul panduan yang relevan dan penanda data terbatas, prediksi lama, atau harga belum lengkap saat berlaku.
- Pertanyaan lanjutan memakai riwayat terbaru dari sesi yang sama. Chat baru memiliki konteksnya sendiri.
- Permintaan di luar lingkup, data kosong, dan gangguan model memiliki respons yang menjelaskan keadaan kepada pengguna.
- Bukti mencakup tampilan, contoh struktur keluaran, dan pengujian terarah. [Alur data](alur-dan-data.md), [desain output](output.md), [memori](memori-jangka-pendek.md), [RAG](rag-panduan.md), [guardrail](guardrail-dan-kondisi-gagal.md).
