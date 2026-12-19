# Arsitektur Retrieval-Augmented Generation (RAG)

[Kembali ke Dokumentasi Asisten AI](chatbot.md) | [Kembali ke README utama](../README.md)

Dokumen ini membahas secara mendalam desain, model *embedding*, pipeline *indexing*, basis data vektor, mekanisme pencarian hibrida (*hybrid search*), dan bukti retrieval untuk pilar panduan aplikasi (**Guidebook RAG**) pada Asisten AI Lapak Steak.

---

## 1. Mengapa Kami Memilih RAG

Panduan penggunaan aplikasi Lapak Steak mencakup aturan bisnis dan alur antarmuka spesifik (seperti alur pencatatan bahan rusak, penutupan batch kedaluwarsa, hak akses pemilik vs staf, Scan Struk, dan cara membaca prediksi belanja).

Kami memilih **Retrieval-Augmented Generation (RAG)** dibandingkan *fine-tuning* model bahasa karena:
- **Akurasi dan Ketertelusuran.** Setiap jawaban dapat ditautkan langsung ke potongan panduan resmi beserta judul dan skor relevansinya sebagai sitasi di layar.
- **Mudah Diperbarui.** Jika langkah fitur berubah di rilis baru, kami cukup memperbarui potongan panduan lalu menjalankan ulang skrip *indexing* tanpa melatih ulang LLM.
- **Pengurangan Halusinasi.** Jika topik yang ditanyakan tidak ditemukan di panduan, sistem dapat langsung menyampaikan keterbatasan tanpa mengarang langkah aplikasi.

---

## 2. Arsitektur Indexing dan Retrieval

```mermaid
flowchart TB
    subgraph Indexing["Fase 1: Indexing (Skrip Backend: ingestGuidebook.js)"]
        SRC["Sumber Panduan<br/>38 potongan (guidebookData.js)"] --> HASH{"Cek SHA-256<br/>content_hash berubah?"}
        HASH -->|"Tidak"| SKIP["Lewati (hemat kuota API)"]
        HASH -->|"Ya / Baru"| EMBD["gemini-embedding-001<br/>taskType: RETRIEVAL_DOCUMENT<br/>768 dimensi"]
        EMBD --> PG[("Supabase PostgreSQL<br/>Tabel public.pgvector<br/>HNSW cosine + GIN FTS (indonesian)")]
    end

    subgraph Retrieval["Fase 2: Runtime Retrieval & Generation (AI Service: chat_rag.py)"]
        Q["Pertanyaan Mandiri<br/>(sub_question dari Router)"] --> CACHE{"LRU Cache<br/>(maks 64 entri)?"}
        CACHE -->|"Hit"| VEC["Vektor 768 dimensi"]
        CACHE -->|"Miss"| EMBQ["gemini-embedding-001<br/>taskType: RETRIEVAL_QUERY<br/>768 dimensi (timeout 5s)"]
        EMBQ --> VEC
        VEC --> FN["public.fn_ai_search_guidebook()<br/>0.7 x vector_score + 0.3 x LEAST(fts_score, 1.0)<br/>threshold >= 0.62, limit 4"]
        PG --> FN
        FN -->|"Chunk lolos"| SYN["Synthesizer LLM<br/>gemini-3.5-flash-lite<br/>(failover: openai/gpt-oss-20b)"]
        FN -->|"0 chunk lolos"| SC["Short-Circuit<br/>Arahkan ke halaman Bantuan"]
    end
```

---

## 3. Model Embedding dan Model Generasi

| Komponen | Model / Konfigurasi | Detail Teknis |
| :--- | :--- | :--- |
| **Model Embedding** | `gemini-embedding-001` (Google Gemini API) | Menggunakan fitur *Matryoshka Representation Learning* dengan **`outputDimensionality = 768`**. Membedakan *taskType*: `RETRIEVAL_DOCUMENT` saat *indexing* dan `RETRIEVAL_QUERY` saat pencarian runtime. |
| **Caching Embedding** | *In-Memory Bounded LRU Cache* | Diimplementasikan pada [`app/llm/embeddings.py`](../app/llm/embeddings.py) (`_CACHE_MAX = 64`, timeout HTTP `5,0` detik, kunci `(model_id, normalized_text_lowercase)`) untuk mempercepat pertanyaan berulang dan menghemat kuota API. |
| **Model Generasi (Synthesizer)** | `gemini-3.5-flash-lite` (Google Gemini) | Failover ke `openai/gpt-oss-20b` (Groq). Menyusun jawaban akhir *Answer-First* hanya dari potongan panduan yang lolos retrieval dan menyertakan sitasi. |

---

## 4. Sumber Data, Chunking, dan Skema Vector Database

### 4.1 Data Pengetahuan

Basis pengetahuan terdiri dari **38 potongan panduan terkurasi** (`guidebookData.js` di repositori backend) yang mencakup seluruh fitur aplikasi: Kasir, Catat Stok, Pemantauan Usia Simpan (FIFO), Bahan Rusak (*Waste*), Scan Struk OCR, Keuangan, Prediksi Belanja, Hak Akses, Asisten AI, dan *playbook* operasional harian/mingguan/bulanan. Setiap potongan memiliki `source_key` unik, `feature_area`, `title`, dan `content`.

### 4.2 Incremental Upsert dengan SHA-256

Skrip *indexing* (`ingestGuidebook.js` pada repo backend) menghitung hash SHA-256 dari gabungan `title` dan `content` untuk setiap potongan. Hanya potongan baru atau yang `content_hash`-nya berubah yang di-embed ulang dan di-*upsert* ke database, sehingga proses pembaruan panduan hemat biaya dan idempoten.

### 4.3 Skema Supabase PostgreSQL (`public.pgvector`)

Pada produksi, kami menyimpan vektor langsung di **Supabase PostgreSQL** dengan ekstensi `pgvector` (migrasi `1700000000006_unified_xai_chatbot.js` pada repo backend):

- `embedding extensions.vector(768) NOT NULL` dengan indeks **HNSW** (`extensions.vector_cosine_ops`) untuk pencarian kemiripan semantik cepat.
- `fts TSVECTOR GENERATED ALWAYS AS (to_tsvector('indonesian', COALESCE(title, '') || ' ' || COALESCE(content, ''))) STORED` dengan indeks **GIN** untuk pencarian kata kunci Bahasa Indonesia.
- **Keamanan Least-Privilege & RLS:** Tabel `public.pgvector` dilindungi *Row Level Security*. Peran AI (`lapak_ai_readonly`) tidak memiliki izin `SELECT` langsung ke tabel, melainkan hanya izin `EXECUTE` pada fungsi `SECURITY DEFINER` `public.fn_ai_search_guidebook`.

---

## 5. Mekanisme Pencarian Hibrida (*Hybrid Retrieval*)

Kami menggabungkan pencarian **vektor (makna)** dan **Full-Text Search (kata kunci)** di dalam fungsi `public.fn_ai_search_guidebook(p_embedding, p_query, p_limit)` dengan alasan:
- Pencarian vektor saja kadang kurang peka terhadap istilah menu atau nama tombol spesifik (misalnya `"Catat terbuang"` atau `"QRIS"`).
- Pencarian kata kunci saja gagal saat pengguna memakai sinonim berbeda (misalnya `"bahan rusak"` sementara judul panduan menyebut `"waste"`).

Rumus skor gabungan yang digunakan:

```sql
hybrid_score = 0.7 * vector_score + 0.3 * LEAST(fts_score, 1.0)
```

Keterangan parameter:
- `vector_score = 1 - (embedding <=> p_embedding)` (*cosine similarity*).
- `fts_score = COALESCE(ts_rank_cd(fts, plainto_tsquery('indonesian', p_query)), 0)` dengan operator `OR` (`' | '`) antar kata kunci Bahasa Indonesia.
- **Ambang Kelulusan (`threshold`):** Potongan hanya dikembalikan apabila **`hybrid_score >= 0.62`**.
- **Batas Hasil:** Maksimal **4 potongan** per pertanyaan (dibatasi aman `1..6` pada fungsi SQL dan [`app/services/chat_rag.py`](../app/services/chat_rag.py)).
- **Sitasi Antarmuka:** `app/services/chat.py` mengurutkan hasil berdasarkan `hybrid_score` tertinggi, melakukan deduplikasi per `source_key`, lalu mengirim maksimal **2 sitasi unik** ke tampilan pengguna.

---

## 6. Penanganan Kondisi Gagal dan Short-Circuit

| Kondisi | Respons Sistem |
| :--- | :--- |
| Pertanyaan kosong | Mengembalikan `ok=False, reason="empty_query"` tanpa memanggil API embedding. |
| Layanan embedding gagal atau dimensi != 768 | Mengembalikan `ok=False, reason="embedding_unavailable"` agar sistem tidak menjalankan kueri vektor yang rusak. |
| Kueri database gagal / timeout (`3,0` detik) | Mengembalikan `ok=False, reason="rag_query_failed"`. |
| Domain hanya `rag_guidebook` dan 0 chunk lolos ambang `0.62` | *Short-circuit* tanpa memanggil LLM synthesizer; mengembalikan pesan jujur bahwa topik belum ditemukan di panduan resmi dan mengarahkan pengguna ke halaman **Bantuan**. |

---

## 7. Evolusi dari Prototipe ChromaDB ke Supabase pgvector

Pada tahap riset awal, kami memvalidasi alur RAG menggunakan **ChromaDB lokal** dengan `gemini-embedding-001` (768 dimensi, *cosine similarity*) dan `gemini-3.5-flash-lite` pada [`experiment/test.py`](../experiment/test.py).

Setelah alur terbukti efektif, implementasi produksi kami migrasikan ke **Supabase `pgvector`** agar:
1. Vektor panduan dan data operasional usaha berada di satu basis data terkelola tanpa infrastruktur vector database terpisah.
2. Pencarian semantik dapat digabung langsung dengan *Full-Text Search* Bahasa Indonesia (`GIN`) dalam satu kueri SQL atomik.
3. Hak akses layanan AI tetap terkontrol melalui peran `lapak_ai_readonly` dan *Row Level Security*.

---

## 8. Bukti Retrieval Nyata dan Screenshot Demo

Pada verifikasi demo lokal (basis data berisi **38 potongan** dengan embedding **768 dimensi**), pertanyaan *"Bagaimana cara mencatat bahan rusak atau waste di Lapak Steak?"* menghasilkan dua sitasi tertinggi berikut:

| Potongan Panduan yang Ditemukan | Ringkasan Isi Relevan | Skor Hibrida |
| :--- | :--- | ---: |
| *Mencatat Stok Terpakai Tambahan dan Bahan Rusak (Waste)* | Menu **Bahan Rusak** untuk bahan busuk/tumpah/kedaluwarsa serta tombol **Catat terbuang** pada batch kedaluwarsa. | **0,82** |
| *Playbook Operasional Harian, Mingguan, dan Bulanan untuk Owner dan Staf* | Pemeriksaan dan pembersihan batch kedaluwarsa pada tahap tutup toko. | **0,79** |

![Jawaban panduan cara mencatat bahan rusak dengan sitasi RAG](images/chatbot/jawaban-dengan-panduan.png)

*Sesi demo pada aplikasi lokal. Jawaban tersusun dalam format Answer-First dengan tiga langkah singkat dan dua label sitasi panduan di bawah pesan.*

Pengujian otomatis alur RAG dan kasus hasil kosong tersedia pada [`tests/test_chat_rag.py`](../tests/test_chat_rag.py).
