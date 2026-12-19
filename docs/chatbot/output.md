# Output Asisten AI

[PRD Asisten AI](prd.md) · [Indeks](../../README.md)

Acuan tim untuk keluaran terstruktur adalah LangChain. Di Asisten AI, bentuk yang tetap membantu dua pekerjaan. Rencana pengambilan data menyatakan topik dan rentang secara konsisten. Hasil pemeriksaan membawa informasi sumber dan kondisi data untuk ditampilkan bersama jawaban. Teks yang dibaca owner menggunakan Markdown sederhana supaya poin terpenting cepat terlihat. [LangChain structured output](https://docs.langchain.com/oss/python/langchain/structured-output), [Groq Structured Outputs](https://console.groq.com/docs/structured-outputs).

## Rencana pengambilan data

Berikut ilustrasi rencana yang mungkin dibentuk untuk “Bisa ringkas jadi dua langkah?” setelah pengguna bertanya cara mencatat bahan rusak. Percakapan itu tampil di [screenshot memori](memori-jangka-pendek.md#percakapan-yang-diperiksa). Kalimat `sub_question` di bawah menggambarkan penulisan ulang. Bentuk serta pemakaian pertanyaan yang ditulis ulang diuji dengan masukan terkendali.

```json
{
  "domains": ["rag_guidebook"],
  "time_window_days": 14,
  "sub_question": "Ringkas cara mencatat bahan rusak di Lapak Steak menjadi dua langkah.",
  "out_of_domain": false,
  "rejection_reason": null
}
```

Bagian `domains` memilih sumber data, `time_window_days` menyebut rentang untuk sumber yang memakai tanggal, dan `sub_question` mempertahankan konteks yang diperlukan. Pencarian panduan memakai isi pertanyaan. Dua bagian terakhir memberi penanda ketika pertanyaan perlu ditolak. [Susunan rencana chatbot](../../app/schemas/chat.py#L61), [uji pertanyaan yang ditulis ulang dan dipakai untuk pencarian](../../tests/test_chat_memory.py#L147).

## Jawaban untuk owner

1. **Jawaban inti** diletakkan di awal. Pemilik bisa membaca hasil sebelum penjelasan tambahan.
2. **Detail penting** memakai teks tebal untuk nama atau angka penting. Daftar membantu pemilik membandingkan beberapa bahan atau kategori.
3. **Langkah berikutnya** ditulis jika relevan, misalnya membuka Daftar Bahan & Harga untuk mengecek harga yang kosong.
4. **Sumber dan keadaan data** muncul terpisah dari narasi. Contohnya label keuangan, rentang 30 hari, judul panduan, atau informasi prediksi lama.

Teks Markdown berikut diambil dari jawaban yang tersimpan pada sesi demo. Bandingkan penanda tebal, daftar, dan paragraf dengan screenshot di bawahnya.

```markdown
Stok **Wortel** dan **Ayam Fillet** saat ini berada di bawah batas aman dengan status **LOW**.

- **Wortel**: Stok layak pakai **1** kg dengan batas minimum **3** kg.
- **Ayam Fillet**: Stok layak pakai **0,5** kg dengan batas minimum **8** kg.

Catatan: Segera lakukan pengadaan ulang untuk kedua bahan tersebut agar tidak mengganggu operasional.
```

`**teks**` menebalkan istilah penting, `- ` membuat daftar, `1. ` mengurutkan langkah, dan baris kosong memisahkan paragraf. Pilihan formatnya dibatasi agar teks tetap terbaca di layar chat. [Pedoman narasi](../../app/prompts/chat.py#L63), [tampilan format Markdown](https://github.com/lapak-steak/frontend/blob/a7c8f6f/lapak%20steak/src/utils/chatMarkdown.jsx).

![Jawaban stok dengan inti di awal, nama bahan dan jumlah tebal, daftar, serta label Stok dan FIFO](../images/chatbot/format-jawaban.png)

*Sesi demo di aplikasi lokal. Nama dan angka terlihat tebal, lalu sumber **Stok & FIFO** muncul di bawah narasi. Kode status `LOW` ikut terbawa di jawaban demo. Artinya stok menipis.*

## Hasil pemeriksaan dan label sumber

Cuplikan berikut diambil dari jawaban tren yang tersimpan pada demo. `window_days: 3` menjadi label **Data Keuangan (3 hari)** di bawah jawaban. [Screenshot dan rincian angka sumber](alur-dan-data.md#analisis-tren-di-asisten-ai).

```json
{
  "guardrail_triggered": false,
  "sources_used": ["sql_finance"],
  "citations": [{"source": "Data Keuangan", "rows_used": 6, "window_days": 3}],
  "metadata": {"source": "ai_model", "data_status": "sufficient"}
}
```

`guardrail_triggered` mencatat apakah pemeriksaan memicu penanganan dan `data_status` menyampaikan keadaan data. Selama jawaban disusun, hasil pemeriksaan dapat membawa `verified` dan `corrected_answer`. Jika ada teks koreksi, layar memperbarui jawaban dan riwayat menyimpan hasil akhir. Kasus ini diuji dengan angka yang sengaja dibuat berbeda dari data contoh. [Pemeriksaan di layanan AI](../../app/services/chat.py#L1370), [pembaruan jawaban di layar](https://github.com/lapak-steak/frontend/blob/a7c8f6f/lapak%20steak/src/pages/AsistenAI.jsx#L192), [penyimpanan hasil akhir](https://github.com/lapak-steak/backend/blob/a288f58/src/services/ai/controller/aiController.js#L1645), [uji jawaban pengganti](../../tests/test_chat_finance.py#L170).
