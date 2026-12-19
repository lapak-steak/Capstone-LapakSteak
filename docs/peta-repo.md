# Peta repo AI

[Kembali ke indeks](../README.md)

| Folder | Tanggung jawab |
| --- | --- |
| [`app/`](../app/) | Bagian utama layanan yang mengerjakan XAI, percakapan, prediksi pemakaian bahan, dan Scan Struk. |
| [`app/routers/`](../app/routers/) | Pintu masuk setiap pekerjaan AI dan pemeriksaan kesiapan layanan. |
| [`app/services/`](../app/services/) | Urutan kerja setiap fitur, dari memilih sumber, membaca data, memeriksa hasil AI, sampai menyiapkan hasil. Di sini juga ada aturan cadangan, prediksi, memori chat, dan pencarian panduan. |
| [`app/prompts/`](../app/prompts/) | Instruksi yang diterima model, termasuk cakupan pertanyaan, data yang diberikan, urutan jawaban, dan aturan penulisan. |
| [`app/schemas/`](../app/schemas/) | Susunan isian yang diharapkan oleh layanan. Contohnya, laporan XAI Keuangan punya judul, ringkasan, sorotan, dan catatan pemilik. |
| [`app/llm/`](../app/llm/) | Pemilihan model utama dan cadangan serta pembuatan representasi teks untuk pencarian panduan. |
| [`app/guardrails/`](../app/guardrails/) | Pemeriksaan bersama untuk batas baca data dan untuk mencocokkan klaim narasi dengan sumbernya. Aturan yang khusus untuk satu fitur berada bersama alur fitur tersebut. |
| [`app/db/`](../app/db/) | Membaca ringkasan data dari PostgreSQL dengan akses baca. |
| [`app/core/`](../app/core/) | Pengaturan lintas fitur, identitas layanan, dan bentuk pesan ketika ada kondisi gagal. |
| [`tests/`](../tests/) | Skenario yang menguji hasil normal, pemilihan sumber, format jawaban, memori, data kosong, dan perilaku cadangan. |
| [`experiment/`](../experiment/) | Notebook, prototipe, dan hasil eksperimen yang membantu menilai pilihan pendekatan. Prototipe ChromaDB tercatat di sini. |
| [`training/`](../training/) | Proses melatih dan mengevaluasi model prediksi pemakaian stok. |
| [`artifacts/stock/`](../artifacts/stock/) | Model stok yang dipaketkan beserta manifest yang mendeskripsikan versi, bahan yang dicakup, dan asal dataset. |
| [`docs/`](.) | Penjelasan fitur, PRD, contoh output, hasil pengujian, dan aset gambar. |

Backend menyiapkan data operasional, mengelola akses pengguna dan sesi chat, serta menyimpan hasil yang perlu dipakai kembali. Frontend menyajikan panel XAI, Asisten AI, dan hasil Scan Struk. Supabase PostgreSQL menyimpan catatan usaha dan potongan panduan. [Repo backend](https://github.com/lapak-steak/backend), [repo frontend](https://github.com/lapak-steak/frontend).
