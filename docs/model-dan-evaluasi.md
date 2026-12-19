# Model, pembagian tugas, dan evaluasi

[Kembali ke indeks](../README.md)

Lapak Steak memakai model berdasarkan tugasnya. Memilih data yang diperlukan membutuhkan keputusan singkat dalam format tetap. Menjelaskan hasil membutuhkan bahasa Indonesia yang mudah dibaca. Memisahkan dua tugas itu memberi masing-masing tahap format, pemeriksaan, dan jalur cadangan sendiri.

| Pekerjaan | Model utama bawaan repo | Cadangan atau respons jika jalur utama gagal |
| --- | --- | --- |
| Memahami topik chat dan menyusun pengambilan data terstruktur untuk Asisten AI atau analisis periode | OpenAI GPT-OSS 20B lewat Groq (`openai/gpt-oss-20b`) | Google Gemini 3.5 Flash-Lite (`gemini-3.5-flash-lite`) |
| Menulis narasi XAI atau jawaban Asisten AI | Google Gemini 3.5 Flash-Lite | OpenAI GPT-OSS 20B lewat Groq |
| Membaca foto struk | Qwen 3.8 27B lewat Groq (`qwen/qwen3.8-27b`) | Google Gemini 3.5 Flash-Lite |
| Mencocokkan item struk yang masih ambigu dengan daftar bahan | OpenAI GPT-OSS 20B lewat Groq | Google Gemini 3.5 Flash-Lite |
| Mengubah kalimat dan potongan panduan menjadi vektor pencarian | Google Gemini Embedding (`gemini-embedding-001`), 768 dimensi | Jawaban menyampaikan keterbatasan jika panduan menjadi satu-satunya sumber |
| Memprediksi jumlah pemakaian bahan yang tercakup | Random Forest per bahan, konfigurasi `forest-3` | Estimasi statistik saat bahan atau riwayat tidak memenuhi syarat |

Nama di tabel adalah setelan bawaan repo. Lingkungan yang menjalankan aplikasi dapat menentukan model aktif. Model cadangan adalah percobaan dengan model lain ketika jalur utama gagal dan waktu masih tersedia. Hasil cadangan berbasis aturan menggunakan data yang sudah tersedia untuk menyusun jawaban atau hitungan tanpa membuat narasi baru lewat model. [Pengaturan model](../app/core/config.py), [pemilihan model](../app/llm/client.py), [manifest model stok](../artifacts/stock/manifest.json).

Qwen dan Gemini dapat menerima gambar dan teks. Di Lapak Steak kemampuan visual dipakai di [Scan Struk](ocr-scan-struk.md). Percakapan Asisten AI menggunakan teks. Embedding mengubah makna teks menjadi deretan angka agar pertanyaan bisa dicocokkan dengan bagian panduan. [Qwen 3.8 27B di Groq](https://console.groq.com/docs/model/qwen/qwen3.8-27b), [GPT-OSS 20B di Groq](https://console.groq.com/docs/model/openai/gpt-oss-20b), [Gemini 3.5 Flash-Lite](https://deepmind.google/models/model-cards/gemini-3-5-flash-lite/), [Gemini Embedding](https://aistudio.google.com/docs/embeddings).

## Bukti pemilihan model narasi

Tim menguji tiga model pada kasus rekap yang sama, dengan 33 panggilan aktif per model. Berikut hasil yang tercatat di repo.

| Model | Waktu rata-rata | Bentuk keluaran valid | Lolos gabungan pemeriksaan keluaran |
| --- | ---: | ---: | ---: |
| Gemini 3.5 Flash-Lite | 2,76 detik | 90,9% | 81,8% |
| GPT-OSS 20B | 6,58 detik | 100% | 75,8% |
| Qwen 3.8 27B | 4,18 detik | 21,2% | 12,1% |

Pada eksperimen ini Gemini mencatat rata-rata tercepat dan proporsi tertinggi pada gabungan pemeriksaan keluaran. GPT-OSS mencatat bentuk hasil yang valid pada semua panggilan aktif. Temuan ini mendukung pembagian narasi dan pekerjaan berformat ketat. Semua model masih gagal memenuhi gabungan ambang kelulusan eksperimen. Angka Qwen berasal dari percobaan rekap teks. Kualitas pembacaan foto perlu dinilai dengan sampel struk. [Ringkasan eksperimen](../experiment/README.md), [hasil benchmark terperinci](../experiment/notebooks/results/benchmark_summary.csv).

## Model stok yang menjadi sumber XAI dan chat

Random Forest memprediksi kebutuhan pemakaian bahan dari pola kalender dan histori pemakaian. Sistem kemudian mempertimbangkan stok yang masih layak dan batas minimum untuk menyusun saran beli. Harga acuan yang tersedia digunakan untuk estimasi anggaran. Pembaca dapat menelusuri apakah setiap bahan berasal dari model atau estimasi statistik.

Artefak mencakup Ayam Fillet, Kentang, Buncis, Wortel, dan Tomat, dalam kilogram. Data latihan berasal dari simulasi tim Data Science yang dikalibrasi dengan catatan penjualan. Konfigurasi `forest-3` memiliki MAE validasi bergulir 0,15172 kg per bahan per hari, terendah di antara kandidat yang dicatat. Pada periode uji simulasi, Ridge α=10 memperoleh MAE 0,16346 kg dan Random Forest 0,16532 kg. Periode uji ini bersifat retrospektif dan hasilnya menggambarkan simulasi yang digunakan. [Notebook prediksi](../experiment/notebooks/stock_forecast.ipynb), [metrik model](../experiment/notebooks/results/stock/metrics.json), [bukti pengujian prediksi](../experiment/notebooks/results/stock/e2e.json).
