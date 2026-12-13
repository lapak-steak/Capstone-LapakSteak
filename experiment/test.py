import os
import chromadb
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

# 1. Inisialisasi Client Gemini (otomatis membaca GEMINI_API_KEY dari environment)
client = genai.Client()

EMBEDDING_MODEL = "gemini-embedding-001"
GENERATION_MODEL = "gemini-3.5-flash-lite"
EMBEDDING_DIM = 768  # Mendukung Matryoshka: bisa diset 768, 1536, atau 3072

# 2. Inisialisasi Vector Database Lokal (ChromaDB)
chroma_client = chromadb.PersistentClient(path="./chroma_gemini_db")
collection = chroma_client.get_or_create_collection(
    name="knowledge_base",
    metadata={"hnsw:space": "cosine"}  # Menggunakan Cosine Similarity
)

# =====================================================================
# FASE 1: INDEXING (Dijalankan saat menambah/memperbarui dokumen)
# =====================================================================
def get_document_embeddings(texts: list[str]) -> list[list[float]]:
    """Mengubah daftar potongan dokumen menjadi vektor."""
    response = client.models.embed_content(
        model=EMBEDDING_MODEL,
        contents=texts,
        config=types.EmbedContentConfig(
            task_type="RETRIEVAL_DOCUMENT",  # Wajib untuk dokumen yang disimpan
            output_dimensionality=EMBEDDING_DIM,
        ),
    )
    return [emb.values for emb in response.embeddings]


def ingest_documents(documents: list[str]):
    """Menyimpan dokumen beserta vektornya ke ChromaDB."""
    print(f"Meng-embed {len(documents)} dokumen...")
    embeddings = get_document_embeddings(documents)
    ids = [f"doc_{i}" for i in range(len(documents))]

    collection.upsert(
        ids=ids,
        documents=documents,
        embeddings=embeddings,
    )
    print("Indexing selesai dan tersimpan di ./chroma_gemini_db!\n")


# =====================================================================
# FASE 2: RETRIEVAL & GENERATION (Dijalankan setiap kali user bertanya)
# =====================================================================
def get_query_embedding(query: str) -> list[float]:
    """Mengubah pertanyaan user menjadi vektor."""
    response = client.models.embed_content(
        model=EMBEDDING_MODEL,
        contents=query,
        config=types.EmbedContentConfig(
            task_type="RETRIEVAL_QUERY",  # Wajib untuk pertanyaan pencarian
            output_dimensionality=EMBEDDING_DIM,
        ),
    )
    return response.embeddings[0].values


def ask_rag(user_query: str, top_k: int = 2) -> str:
    """Mencari konteks relevan di DB lalu menghasilkan jawaban dengan Gemini."""
    # A. Ubah pertanyaan menjadi vektor
    query_vector = get_query_embedding(user_query)

    # B. Cari dokumen paling mirip di Vector DB
    results = collection.query(
        query_embeddings=[query_vector],
        n_results=top_k,
    )
    retrieved_chunks = results["documents"][0]
    context_text = "\n\n---\n\n".join(retrieved_chunks)

    # C. Kirim konteks + pertanyaan ke LLM Gemini
    prompt = f"""Gunakan HANYA informasi dari konteks di bawah ini untuk menjawab pertanyaan pengguna.
Jika jawaban tidak ditemukan dalam konteks, katakan "Maaf, informasi tersebut tidak tersedia dalam dokumen."

Konteks:
{context_text}

Pertanyaan: {user_query}
Jawaban:"""

    response = client.models.generate_content(
        model=GENERATION_MODEL,
        contents=prompt,
    )
    return response.text


# =====================================================================
# EKSEKUSI END-TO-END
# =====================================================================
if __name__ == "__main__":
    # Contoh data pengetahuan (Knowledge Base)
    sample_docs = [
        "Kebijakan Cuti Tahunan: Karyawan tetap berhak mendapatkan 12 hari cuti tahunan setelah bekerja minimal 1 tahun. Pengajuan cuti wajib dilakukan maksimal H-3 melalui portal HRIS.",
        "Kebijakan Remote Work: Karyawan diperbolehkan bekerja secara hybrid (WFH) maksimal 2 hari dalam seminggu dengan persetujuan manajer divisi masing-masing.",
        "Reimbursement Kesehatan: Plafon klaim kacamata adalah Rp 1.500.000 per 2 tahun dengan melampirkan resep dokter mata dan kuitansi asli.",
    ]

    # 1. Jalankan proses indexing di awal
    ingest_documents(sample_docs)

    # 2. Simulasi pertanyaan user saat runtime
    pertanyaan = "Berapa plafon klaim kacamata dan apa syarat dokumennya?"
    print(f"User: {pertanyaan}")
    jawaban = ask_rag(pertanyaan)
    print(f"AI  : {jawaban}")