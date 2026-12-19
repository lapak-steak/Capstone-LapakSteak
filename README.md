# Lapak Steak AI

Lapak Steak memakai AI untuk membantu pemilik usaha membaca kondisi kas, merencanakan belanja bahan, menelusuri stok, dan memahami cara memakai aplikasi. Prediksi pemakaian bahan berasal dari model stok. XAI menjelaskan hasil prediksi dan data usaha. Asisten AI menjawab pertanyaan tentang usaha dan panduan. Scan Struk mengubah foto menjadi draf yang bisa diperiksa pengguna.

## Dokumentasi

| Tujuan membaca | Dokumen |
| --- | --- |
| Mencocokkan klaim dengan screenshot, sumber data, dan pengujian | [Bukti untuk reviewer](docs/bukti-reviewer.md) |
| Memahami kebutuhan pengguna dan cakupan XAI | [PRD XAI](docs/xai/prd.md) |
| Mengikuti data dari sumber hingga ringkasan XAI | [Cara kerja XAI](docs/xai/cara-kerja.md) |
| Melihat susunan ringkasan, struktur data, dan hasil di layar | [Output XAI](docs/xai/output.md) |
| Memahami pemeriksaan, kondisi data kosong, dan cadangan XAI | [Guardrail dan kondisi gagal XAI](docs/xai/guardrail-dan-kondisi-gagal.md) |
| Memahami cakupan Asisten AI | [PRD Asisten AI](docs/chatbot/prd.md) |
| Mengikuti pemilihan sumber data dan analisis tren | [Alur dan data Asisten AI](docs/chatbot/alur-dan-data.md) |
| Melihat JSON, format jawaban, dan sitasi | [Output Asisten AI](docs/chatbot/output.md) |
| Memahami pertanyaan lanjutan dalam satu sesi | [Memori jangka pendek](docs/chatbot/memori-jangka-pendek.md) |
| Menelusuri asal panduan dan cara pencariannya | [RAG Panduan Aplikasi](docs/chatbot/rag-panduan.md) |
| Memahami pemeriksaan, penolakan, dan jawaban cadangan chat | [Guardrail dan kondisi gagal Asisten AI](docs/chatbot/guardrail-dan-kondisi-gagal.md) |
| Memahami pembacaan foto struk dan pemeriksaan hasil | [Scan Struk dan OCR](docs/ocr-scan-struk.md) |
| Mengetahui tanggung jawab tiap folder | [Peta repo](docs/peta-repo.md) |
| Melihat pembagian model, alasan pemilihan, dan bukti eksperimen | [Model dan evaluasi](docs/model-dan-evaluasi.md) |

## Bukti demo

Screenshot diambil pada 19 Desember 2026 dari aplikasi lokal dengan database demo terisolasi. Data transaksi, stok, dan struk yang terlihat adalah data contoh. Screenshot menunjukkan perilaku yang tampil saat demo. Tautan bukti pada tiap bab menunjukkan tempat memeriksa alur, sumber data, dan hasil pengujian.

Pada review ulang, **31 tes AI dan 7 tes backend terpilih lulus**. Bab yang memuat JSON memberi keterangan apakah cuplikan berasal dari hasil demo, ilustrasi desain, atau kasus uji terkendali. [Cara membaca bukti](docs/bukti-reviewer.md).
