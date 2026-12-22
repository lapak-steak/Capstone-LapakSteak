## 🔐 Akses Demo Aplikasi — Asah 2026

**ID Tim:** A26-CS033  
**Nama Proyek:** Lapak Steak

🌐 **[Buka Website Lapak Steak](https://lapak-steak.duckdns.org)**

🔑 **[Minta Akses Akun Demo](https://docs.google.com/document/d/17DTcIcQxZPp-sVioXcUkkhX15AjHeEmwPh2G6e28u8g/edit?usp=sharing)**

### Akun Pengujian

| Role | Username |
|------|----------|
| Pemilik Usaha | yulia |
| Staf | budi |

### Petunjuk Akses untuk Asesor

1. Klik tautan **Minta Akses Akun Demo**.
2. Ajukan permintaan akses menggunakan akun Google
   dengan mencantumkan identitas sebagai asesor Asah 2026.
3. Setelah permintaan disetujui, gunakan kredensial
   yang tersedia pada dokumen tersebut.
4. Buka website Lapak Steak dan lakukan login
   sesuai role yang ingin diuji.

> **Catatan:** Sesuai ketentuan Project Brief Bab 7,
> kredensial akun demo disediakan melalui kanal terbatas
> untuk menjaga keamanan dan kerahasiaan akses.

---

# Solusi End-to-End Pengendalian Overstock dan Efisiensi Bahan Baku Untuk UMKM (Lapak Steak)

**Capstone Project — Program Asah 2026 led by Dicoding supported by GoTo | Tim A26-CS033**

---

## Ucapan Terima Kasih

Kami mengucapkan terima kasih yang sebesar-besarnya kepada **Tim Asah led by Dicoding supported by GoTo** atas kesempatan, kurikulum, fasilitas, dan dukungan penuh selama pelaksanaan program Capstone Project Asah 2026. Terima kasih pula kami sampaikan kepada Advisor kami, **Amira Ghina Nurfansepta** (`A26-AD115`), atas arahan dan evaluasi yang membangun sepanjang pengembangan proyek ini, serta kepada **Ibu Yulia** dan seluruh tim UMKM **Lapak Steak** di Kota Mataram atas kepercayaan, keterbukaan informasi operasional, dan kolaborasinya sehingga solusi ini dapat dirancang sesuai kebutuhan nyata di lapangan.

---

## Biodata Tim dan Member

| Informasi | Detail |
| :--- | :--- |
| **ID Tim** | `A26-CS033` |
| **Email Tim** | `a26-cs033@student.devacademy.id` |
| **Komposisi Tim** | Opsi 1 (2 AI Full-Stack Developer, 2 Data Science Specialist, 2 Next-Gen AI Engineer) |
| **Advisor** | `A26-AD115` — Amira Ghina Nurfansepta |
| **Mitra UMKM** | Lapak Steak (Kota Mataram, NTB) |

### Daftar Anggota Tim

| No | Nama | ID Peserta | Learning Path | Peran |
| :---: | :--- | :--- | :--- | :--- |
| 1 | **Al Fitto Rizki** | `fs220b6y0123` | AI Full-Stack Developer | Team Leader |
| 2 | **Muftia Sejati Nurid** | `fs220b6x1043` | AI Full-Stack Developer | Member |
| 3 | **Mochamad Haikal** | `ds284b6y1002` | Data Science Specialist | Member |
| 4 | **Imam Muslimin** | `ds013b6y0794` | Data Science Specialist | Member |
| 5 | **Moreno Adryan Ceta** | `ae009b6y1034` | Next-Gen AI Engineer | Member |
| 6 | **Benny Hendrawan** | `ae009b6y1856` | Next-Gen AI Engineer | Member |

---

## Latar Belakang UMKM

<p align="center">
  <img src="./assets/lapak-steak-logo.webp" alt="Logo Lapak Steak" width="160" />
</p>

**Lapak Steak** adalah UMKM kuliner di Kota Mataram, Nusa Tenggara Barat, yang menyajikan berbagai varian *chicken steak*, burger, *mac & cheese*, dan minuman melalui layanan *dine-in*, GoFood, dan ShopeeFood. Sebelum adanya sistem ini, pencatatan penjualan masih dilakukan secara manual di buku dan pembelian bahan baku segar (seperti ayam fillet, kentang, buncis, wortel, dan tomat) dilakukan untuk kebutuhan sekitar tujuh hari hanya berdasarkan perkiraan, tanpa pencatatan stok harian maupun pemantauan usia simpan. Akibatnya, bahan segar — terutama sayuran — sering rusak sebelum terpakai dan arus kas harian sulit dipantau secara akurat.

---

## Rumusan Masalah

1. **Overstock dan pemborosan bahan baku segar:** Pembelian bahan cepat rusak (ayam fillet, kentang, buncis, wortel, dan tomat) untuk kebutuhan sekitar 7 hari berdasarkan perkiraan tanpa pencatatan stok serta usia simpan menyebabkan bahan rusak atau terbuang sebelum terpakai.
2. **Pencatatan operasional manual dan terpisah:** Transaksi penjualan, pengeluaran, dan sisa stok dicatat secara manual di buku atau hanya mengandalkan ingatan, sehingga rawan salah hitung, tercecer, dan menyulitkan pemantauan arus kas.
3. **Beban pencatatan nota pembelian:** Input ulang baris per baris dari struk atau nota belanja bahan baku menyita waktu pemilik maupun staf serta rentan terhadap salah ketik satuan, kuantitas, dan harga.
4. **Sulit mengambil keputusan cepat berbasis data:** Pemilik kesulitan membaca pola permintaan harian, akhir pekan, maupun periode gajian, menghitung estimasi belanja dan biaya periode berikutnya, serta memahami penyebab kenaikan atau penurunan kondisi keuangan.

---

## Solusi Kami

- **Aplikasi Web Kasir, Stok FIFO & Keuangan (`frontend/` & `backend/`):** Digitalisasi operasional harian dalam satu aplikasi web responsif yang mencakup pencatatan stok masuk, terpakai, dan rusak berbasis urutan kedaluwarsa (*First In, First Out* / FIFO) dengan penanda usia simpan zona waktu WITA, kasir dengan pemotongan stok resep otomatis, serta pencatatan arus kas di atas arsitektur decoupled React + Vite, Express 5 REST API, dan Supabase PostgreSQL 17 (`pgvector` + RLS).
- **Analitik Data, Rumus Rekomendasi Belanja & Dasbor (`datascience/`):** Pengolahan data historis, analisis pola pemakaian dan pemborosan pada 5 bahan segar utama, perumusan rekomendasi belanja harian berbasis FIFO dan *safety stock*, penyediaan dataset latih/uji kronologis yang bebas *data leakage*, serta dasbor pemantauan interaktif Streamlit 6 halaman.
- **Layanan Kecerdasan Buatan Internal (`ai/`):** Microservice internal berbasis FastAPI di belakang gerbang Backend Express.js yang menyediakan prediksi pemakaian bahan harian berbasis *Machine Learning* (Random Forest dengan cadangan statistik), *Explainable AI* (XAI) untuk ringkasan saran belanja dan analisis keuangan harian, ekstraksi nota belanja otomatis berbasis OCR, serta Asisten AI Chatbot 2 arah (SSE) dengan 6 *intent router*, *Hybrid RAG* panduan aplikasi, dan *guardrail* konteks.

---

## Hasil Fitur & Tautan Dokumentasi

### 1. Frontend — Antarmuka Operasional UMKM ([`frontend/README.md`](./frontend/README.md))
Antarmuka web berbahasa Indonesia berbasis React 19, Vite 7, Tailwind CSS 4, Recharts, dan Axios yang dirancang responsif untuk desktop maupun ponsel.

- **Beranda:** Ringkasan 46 bahan aktif, batch yang perlu diperiksa, aktivitas terbaru, serta grafik penjualan dan stok (periode 7, 14, dan 30 hari).
  - Dokumentasi: [`frontend/docs/beranda.md`](./frontend/docs/beranda.md)
- **Kasir:** Pencatatan pesanan *dine-in* atau bungkus (20 menu aktif dan 134 resep) dengan pemotongan stok FIFO otomatis serta pengelolaan menu, foto, dan resep.
  - Dokumentasi: [`frontend/docs/kasir.md`](./frontend/docs/kasir.md)
- **Catat Stok & Pantau Usia Simpan:** Pencatatan stok masuk, terpakai, dan rusak, penanda batas simpan zona waktu WITA, antarmuka pindai struk belanja dengan konversi satuan otomatis, serta ekspor laporan stok ke Excel.
  - Dokumentasi: [`frontend/docs/stok-dan-fifo.md`](./frontend/docs/stok-dan-fifo.md)
- **Prediksi Belanja & Rekap XAI:** Rekomendasi belanja harian beserta estimasi anggaran dan alasan saran dalam bahasa yang mudah dipahami.
  - Dokumentasi: [`frontend/docs/prediksi-belanja.md`](./frontend/docs/prediksi-belanja.md)
- **Keuangan & Analisis XAI Harian:** Pencatatan pemasukan/pengeluaran, rekap arus kas otomatis dari Kasir dan belanja bahan, penjelasan perubahan harian, serta ekspor Excel.
  - Dokumentasi: [`frontend/docs/keuangan.md`](./frontend/docs/keuangan.md)
- **Asisten AI (Chatbot 2 Arah SSE):** Tanya jawab operasional secara *streaming* lengkap dengan riwayat sesi per pengguna dan mode cadangan saat layanan AI tidak tersedia.
  - Dokumentasi: [`frontend/docs/asisten-ai.md`](./frontend/docs/asisten-ai.md)
- **Pengaturan & Bantuan:** Pengelolaan bahan/harga, manajemen akun khusus Pemilik Usaha, serta halaman panduan penggunaan langsung di dalam aplikasi.
  - Dokumentasi: [`frontend/docs/pengaturan-dan-bantuan.md`](./frontend/docs/pengaturan-dan-bantuan.md)

### 2. Backend — REST API, Database & Orkestrasi ([`backend/README.md`](./backend/README.md))
Layanan gerbang tunggal berbasis Express 5 yang menangani autentikasi JWT & RBAC (Pemilik dan Staf), validasi skema Joi, *smart caching*, *circuit breaker* menuju layanan AI, serta penyimpanan persisten pada Supabase PostgreSQL 17 + `pgvector` (17 tabel, 3 view WITA, dan 17/17 *Row Level Security*).
- **Dokumentasi:**
  - [Spesifikasi OpenAPI (`backend/docs/openapi.yaml`)](./backend/docs/openapi.yaml) — 35 path (46 operasi API)
  - [Skema Database / ERD (`backend/docs/erd.md`)](./backend/docs/erd.md)
  - [Kontrak Internal AI (`backend/docs/internal-ai-contract.md`)](./backend/docs/internal-ai-contract.md)

### 3. AI Service — Machine Learning, XAI, OCR & Chatbot ([`ai/README.md`](./ai/README.md))
Layanan kecerdasan buatan internal berbasis Python dan FastAPI yang terisolasi di belakang Express.js (`X-Internal-Api-Key`) dengan koneksi database *read-only*:
- **Prediksi Belanja (*ML Stock Forecasting*):** Model Random Forest per bahan untuk memprediksi pemakaian harian 5 bahan segar utama (MAE uji `0,165 kg` vs baseline `0,180 kg`) disertai estimasi cadangan statistik untuk bahan lainnya atau histori kurang.
  - Dokumentasi: [`ai/docs/ml-stock-forecasting.md`](./ai/docs/ml-stock-forecasting.md) | [`ai/experiment/README.md`](./ai/experiment/README.md)
- **Explainable AI (XAI):** Menerjemahkan hasil prediksi stok dan perubahan arus kas harian menjadi ringkasan keputusan belanja serta penjelasan performa keuangan yang ringkas bagi pemilik.
  - Dokumentasi: [`ai/docs/xai.md`](./ai/docs/xai.md)
- **Scan Struk Belanja (OCR AI):** Mengekstrak foto/PDF nota belanja menjadi draf stok masuk dan pengeluaran keuangan melalui layar tinjauan dan konfirmasi sebelum disimpan ke database.
  - Dokumentasi: [`ai/docs/ocr.md`](./ai/docs/ocr.md)
- **Asisten AI Chatbot & Hybrid RAG:** Asisten percakapan lintas modul dengan 6 jalur *intent* (keuangan, menu, stok, aliran stok, prediksi, dan panduan aplikasi), *short-term memory*, *guardrail* penolakan sopan di luar cakupan bisnis, serta pencarian vektor `pgvector`.
  - Dokumentasi: [`ai/docs/chatbot.md`](./ai/docs/chatbot.md) | [`ai/docs/rag.md`](./ai/docs/rag.md)

### 4. Data Science — Analisis Pemborosan, Rekomendasi & Dasbor ([`datascience/README.md`](./datascience/README.md))
Pengolahan data, analisis 4 pertanyaan bisnis pada 5 bahan segar, modul rekomendasi belanja (`src/rekomendasi.py`) yang pada simulasi September–November menurunkan bahan terbuang dari `19,4 kg` menjadi `3,6 kg` (estimasi penghematan sekitar Rp90 ribu/bulan), penyediaan dataset latih/uji kronologis bebas kebocoran data, serta dasbor pemantauan Streamlit 6 halaman (Ringkasan, Pola Pemakaian, Penjualan, Rekomendasi Belanja, Simulasi, dan Data).
- **Dokumentasi:**
  - [Panduan Integrasi (`datascience/lapak-steak-data-science/docs/panduan_integrasi.md`)](./datascience/lapak-steak-data-science/docs/panduan_integrasi.md)
  - [Kamus Data (`datascience/lapak-steak-data-science/docs/kamus_data.md`)](./datascience/lapak-steak-data-science/docs/kamus_data.md)
  - [Data Guidebook (`datascience/lapak-steak-data-science/docs/data_guidebook.md`)](./datascience/lapak-steak-data-science/docs/data_guidebook.md)
  - [Notebook Analisis Data (`01_analisis_data.ipynb`)](./datascience/lapak-steak-data-science/notebooks/01_analisis_data.ipynb)
  - [Notebook Penyediaan Data Model (`02_penyediaan_data_model.ipynb`)](./datascience/lapak-steak-data-science/notebooks/02_penyediaan_data_model.ipynb)

> **Catatan cakupan data:** Evaluasi analitik Data Science dan pelatihan model *Machine Learning* saat ini menggunakan data simulasi 6 bulan yang dikalibrasi dari 34 hari buku catatan pemilik sebagai evaluasi prototipe, sehingga angka penghematan dan akurasi pada operasional nyata masih perlu diukur langsung bersama Lapak Steak.

---

## Perbandingan Kompetitor

![Perbandingan Kompetitor Lapak Steak vs Aplikasi Kasir Konvensional](./assets/perbandingan-kompetitor.jpg)

Berdasarkan pemetaan posisi di atas, Lapak Steak berada pada kuadran **100% Gratis & Terintegrasi** sekaligus **Terintegrasi AI**, berbeda dari aplikasi kasir konvensional seperti Kasir Pintar yang menggunakan model berlangganan berbayar (*subscription*) tanpa dukungan prediksi stok maupun asisten AI. Keunggulan utama solusi kami bertumpu pada empat aspek yang dirancang khusus untuk kebutuhan operasional UMKM: 100% gratis tanpa biaya langganan untuk kasir maupun manajemen stok, prediksi stok otomatis berbasis *Machine Learning* untuk rekomendasi belanja, chatbot asisten AI (beserta penjelasan XAI) untuk tanya jawab cepat langsung dari data operasional, serta integrasi penuh antara kasir, manajemen stok FIFO, dan pencatatan keuangan dalam satu sistem terpadu.

---

## Dampak Sebelum dan Sesudah

![Dampak Sebelum dan Sesudah Lapak Steak](./assets/dampak-sebelum-sesudah.png)

| Aspek Operasional | Sebelum (Manual) | Sesudah (Lapak Steak) |
| :--- | :--- | :--- |
| **Pencatatan Keuangan** | Masih ditulis manual di buku catatan, sehingga rentan salah hitung dan tercecer. | *Fully automatic* — transaksi kasir, pengeluaran stok, hingga pemasukan dan pengeluaran terintegrasi tercatat digital. |
| **Pencatatan Stok Bahan** | Tidak tertulis sama sekali; mengandalkan ingatan manusia sehingga rawan *human error*. | Tercatat digital dan transparan bagi owner dan tim, sehingga mengurangi salah paham serta menekan *human error*. |
| **Prediksi Belanja & Biaya** | Pembelian bahan hanya berdasarkan perkiraan tanpa acuan jumlah maupun estimasi harga. | Prediksi stok memproyeksikan jumlah bahan yang harus dibeli beserta estimasi biayanya untuk periode berikutnya. |
| **Pemahaman Data Keuangan** | Hanya melihat angka mentah tanpa tahu persentase perubahan atau penyebabnya. | *AI Analysis* menjelaskan persentase kenaikan/penurunan minggu ini dibandingkan minggu lalu beserta penyebabnya. |
| **Keputusan Pembelian Stok** | Sulit memutuskan dengan cepat apakah bahan perlu dibeli atau masih cukup. | Rekap AI menjelaskan saran belanja dengan bahasa sederhana agar owner langsung bisa memutuskan beli atau tidak. |
| **Analisis Pola Time-Series** | Sulit melacak hari atau jam paling ramai serta pos pengeluaran terbesar lintas hari. | Chatbot AI menganalisis data keuangan lintas hari secara presisi (misalnya hari Jumat/Sabtu paling ramai, jam sibuk, dan pos pengeluaran terbesar). |

---

## Saran Pengembangan Selanjutnya

Berdasarkan hasil diskusi bersama pihak UMKM Lapak Steak, apabila hasil implementasi awal dinilai memuaskan, pemilik usaha meminta pengembangan lanjutan berupa integrasi langsung dengan beberapa ekosistem berikut:

1. **Integrasi Langsung GoFood dan GrabFood:** Sinkronisasi otomatis pesanan dari platform pesan-antar ke sistem kasir, pemotongan stok bahan baku sesuai resep, dan pencatatan pemasukan tanpa input manual ulang.
2. **Integrasi Mesin Cetak Struk (*Thermal Printer*):** Pencetakan struk atau nota fisik langsung dari halaman Kasir untuk mempercepat pelayanan pelanggan *dine-in* maupun *takeaway*.
3. **Personal AI Agent via WhatsApp (WA) untuk Monitoring:** Notifikasi proaktif dan asisten pemantauan berbasis chat WhatsApp agar pemilik dapat mengecek stok kritis, bahan mendekati kedaluwarsa, rekomendasi belanja, dan ringkasan arus kas harian langsung dari WA.
4. **Integrasi *Payment Gateway*:** Dukungan pembayaran non-tunai (seperti QRIS dan *e-wallet*) yang terverifikasi secara otomatis dan langsung tercatat pada laporan keuangan.

---

## Dokumen Pendukung

- **Dokumen Guideline Penggunaan Produk:** [Buka Google Docs Guideline](https://docs.google.com/document/d/1uRH9AkxwfGCVgqJkzh-QjkS1eM2LJ5_KC9jXUU0pXMA/edit?tab=t.0)
- **Slide Presentasi:** [Buka Slide Presentasi Canva](https://www.canva.com/design/DAHd3xG7cU8/r-sL4nrmK35jLsf57_wuSQ/edit)


**Written by Benny** 
