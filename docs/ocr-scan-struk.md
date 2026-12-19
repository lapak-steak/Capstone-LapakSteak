# Scan Struk dan OCR

[Kembali ke indeks](../README.md)

Pemilik atau staf bisa membuka **Catat Stok → Scan struk** untuk mengubah foto struk belanja menjadi draf. OCR (*Optical Character Recognition*) membaca tulisan pada foto. Draf mempercepat pencatatan bahan dan pengeluaran, sekaligus memberi ruang untuk memperbaiki hasil sebelum menyimpannya.

## Dari foto ke draf

1. Pengguna memilih foto JPG, PNG, atau WebP hingga 5 MB. Aplikasi memeriksa isi berkas dan menyiapkan gambar. Foto diproses dalam memori. [Pemeriksaan unggahan](https://github.com/lapak-steak/backend/blob/a288f58/src/middlewares/uploadReceipt.js), [persiapan foto](../app/services/ocr.py).
2. Model multimodal Qwen 3.8 27B membaca foto dan berupaya mengambil tanggal struk, nama item, kuantitas, satuan, harga, dan total tercetak. Gemini 3.5 Flash-Lite adalah model cadangan pembacaan foto. [Kartu model Qwen](https://console.groq.com/docs/model/qwen/qwen3.8-27b), [kartu model Gemini](https://deepmind.google/models/model-cards/gemini-3-5-flash-lite/).
3. Sistem membandingkan nama item yang dibaca dengan daftar bahan resmi dari database. Nama yang bisa dicocokkan langsung memakai aturan pencocokan. Untuk singkatan atau nama yang masih ambigu, sistem dapat memakai GPT-OSS 20B, dengan Gemini sebagai cadangan, saat waktu masih tersedia. Nama yang dipilih harus berasal dari daftar bahan yang diberikan.
4. Sistem menyiapkan jumlah, satuan, harga satuan, subtotal, dan status pemeriksaan. Item seperti kembalian atau pembayaran disaring. Jika satuan perlu diubah, subtotal struk tetap menjadi acuan.
5. Pengguna meninjau draf, mengoreksi atau menambahkan baris, kemudian memilih **Konfirmasi struk** jika hasilnya sesuai. Konfirmasi adalah langkah yang mencatat stok masuk dan pengeluaran.

Pendekatan ini memisahkan pembacaan gambar dari pencocokan bahan. Foto memberi tahu apa yang tercetak, sedangkan daftar bahan memberi tahu nama mana yang sah untuk pencatatan stok. [Alur ekstraksi dan pencocokan](../app/services/ocr.py#L398), [layar Scan Struk](https://github.com/lapak-steak/frontend/blob/a7c8f6f/lapak%20steak/src/pages/ScanStruk.jsx#L115).

## Apa yang perlu diperiksa

| Bagian | Yang diperiksa pengguna |
| --- | --- |
| Nama bahan | Singkatan hasil scan sudah dikaitkan dengan bahan yang benar. |
| Jumlah dan satuan | Kuantitas dan satuan cocok dengan stok yang akan dicatat. |
| Harga dan subtotal | Harga yang dibaca dan subtotal sesuai dengan struk. |
| Baris perlu perhatian | Nama belum cocok, hasil kurang meyakinkan, atau satuan tidak sesuai. |
| Total pengeluaran | Total draf sesuai dengan item yang akan disimpan. |

Jika foto buram atau tidak ada item yang bisa dibaca, aplikasi menampilkan pesan keterbatasan. Pengguna dapat mengambil foto baru atau memasukkan stok secara manual. Jika model pencocokan ambigu gagal, hasil pembacaan yang tersisa tetap dapat ditinjau dan diperbaiki pengguna. [Susunan hasil OCR](../app/schemas/ocr.py), [uji pembacaan, pencocokan, dan perpindahan model](../tests/test_ocr.py).

Sistem menandai draf untuk ditinjau bila bahan tidak ditemukan di daftar, skor keyakinan di bawah 0,75, subtotal tidak positif, atau satuan tidak cocok. Skor ini membantu menentukan perhatian tambahan dan dapat berubah sesuai kebersihan foto serta kecocokan nama item.

## Contoh isi hasil

Cuplikan hasil yang tersimpan pada demo. `raw_name` mengikuti isi foto dan `matched_name` menunjukkan nama bahan yang dipakai aplikasi. `needs_manual_review` menandai perlunya perhatian tambahan. Pengguna tetap mengonfirmasi draf sebelum menyimpan.

```json
{
  "receipt_date": "2026-12-19",
  "items": [
    {
      "raw_name": "Ayam Fillet",
      "matched_name": "Ayam Fillet",
      "qty": 2,
      "unit": "kg",
      "unit_price": 40000,
      "subtotal": 80000,
      "confidence": 0.98
    },
    {
      "raw_name": "Wortel",
      "matched_name": "Wortel",
      "qty": 1,
      "unit": "kg",
      "unit_price": 12000,
      "subtotal": 12000,
      "confidence": 0.98
    }
  ],
  "total_amount": 92000,
  "needs_manual_review": false
}
```

[Lihat gambar struk sintetis yang diunggah pada demo](images/ocr/struk-demo.png).

![Hasil Scan Struk dengan dua baris bahan yang bisa dikoreksi dan total Rp92.000](images/ocr/tinjau-hasil-scan.png)

*Demo di aplikasi lokal. Hasil yang tersimpan mencatat Qwen 3.8 27B sebagai model pembaca foto. Dua baris dipetakan ke Ayam Fillet dan Wortel, lalu total Rp92.000 muncul sebelum konfirmasi. Database demo belum memiliki mutasi stok dari OCR karena draf berhenti di tahap peninjauan.*
