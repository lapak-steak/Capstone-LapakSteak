# Output XAI

[PRD XAI](prd.md) · [Indeks](../../README.md)

Tim memakai *structured output* agar narasi AI memiliki bagian yang mudah dikenali. LangChain menjelaskan pola keluaran dengan struktur tetap. Lapak Steak menerapkannya pada ringkasan, sorotan, dan saran agar aplikasi dapat meletakkan bagian yang tepat di kartu yang tepat. Pemilik bisa segera menemukan angka, konteks, dan tindakan. [LangChain structured output](https://docs.langchain.com/oss/python/langchain/structured-output), [Google structured output](https://aistudio.google.com/docs/structured-output).

## Rekap belanja

| Bagian | Isinya | Yang dibaca di aplikasi |
| --- | --- | --- |
| `executive_summary` | Inti belanja untuk tanggal target. | Ringkasan sebelum rincian. |
| `budget_overview` | Jumlah bahan, anggaran yang bisa dihitung, status harga kosong, dan catatan. | Estimasi anggaran dan keterangan jika anggaran parsial. |
| `shopping_bullets` | Nama bahan, jumlah beli, satuan, harga, subtotal, dan penjelasan singkat. | Baris bahan dengan jumlah dan harga yang diketahui. |
| `priority_actions` | Tindakan yang diprioritaskan berdasarkan data stok atau kebutuhan belanja. | Daftar prioritas bila tersedia. |
| `explanations` | Penjelasan per bahan beserta faktor pendukung. | Rincian yang dibawa hasil layanan. Panel rekap menampilkan ringkasan, anggaran, daftar belanja, dan prioritas. |

Berikut cuplikan hasil yang tersimpan pada demo, dengan satu dari dua baris belanja. Biaya Ayam Fillet adalah 7,5 kg × Rp40.000 dan biaya Wortel 2 kg × Rp12.000. Jumlahnya Rp324.000, sama dengan kartu anggaran.

```json
{
  "target_date": "2026-12-20",
  "executive_summary": "Disarankan membeli 2 bahan untuk 20 Desember 2026 dengan total estimasi anggaran Rp324.000.",
  "budget_overview": {
    "total_items_to_buy": 2,
    "total_estimated_budget": 324000,
    "has_unpriced_items": false,
    "note": "Estimasi anggaran dihitung dari harga satuan acuan bahan baku."
  },
  "shopping_bullets": [
    {
      "ingredient_name": "Ayam Fillet",
      "recommended_buy_qty": 7.5,
      "base_unit": "kg",
      "unit_cost": 40000,
      "estimated_subtotal": 300000,
      "price_available": true
    }
  ],
  "guardrail_reason": "schema_invalid"
}
```

[Bentuk rekap](../../app/schemas/xai_recap.py#L110), [tampilan Rekap XAI](https://github.com/lapak-steak/frontend/blob/a7c8f6f/lapak%20steak/src/pages/PrediksiBelanja.jsx#L95).

![Rekap XAI belanja dengan ringkasan, biaya per bahan, dan tindakan FIFO](../images/xai/rekap-belanja.png)

*Data demo dari aplikasi lokal. Catatan hasil menyatakan bentuk narasi model tidak valid. Panel memakai hasil cadangan berlabel **Estimasi statistik**, dengan anggaran Rp324.000, rincian bahan, dan tindakan FIFO.*

## Analisis harian

| Bagian | Isinya |
| --- | --- |
| `headline` | Judul yang menyebut temuan utama. |
| `staff_report_summary` | Ringkasan arus kas untuk dibaca cepat. |
| `highlights` | Topik, nilai, arah perubahan, pembanding tujuh hari, dan detail. |
| `notes_for_owner` | Catatan yang bisa ditindaklanjuti oleh pemilik. |
| `data_status` | Penanda apakah data cukup, terbatas, atau kosong. |

Cuplikan hasil yang tersimpan pada demo. Panel menampilkan tiga sorotan. Contoh ini memperlihatkan satu di antaranya.

```json
{
  "target_date": "2026-12-19",
  "headline": "Rekap Keuangan Harian Lapak Steak Tanggal 2026-12-19",
  "staff_report_summary": "Laporan keuangan harian Lapak Steak untuk tanggal 2026-12-19 mencatat total pemasukan sebesar Rp600.000 dan total pengeluaran sebesar Rp220.000, menghasilkan arus kas bersih sebesar Rp380.000.",
  "highlights": [
    {
      "topic": "income",
      "label": "Total Pemasukan",
      "value_formatted": "Rp600.000",
      "comparison_to_7d": "-12,64%",
      "direction": "down",
      "detail": "Pemasukan dari 1 transaksi penjualan melalui QRIS."
    }
  ],
  "notes_for_owner": ["Pengeluaran terbesar tercatat pada kategori bahan_baku sebesar Rp180.000 atau 81,8% dari total pengeluaran."],
  "data_status": "sufficient"
}
```

Panel XAI menentukan penempatan judul, teks tebal, kartu, dan daftar. Sintaks Markdown digunakan pada [jawaban Asisten AI](../chatbot/output.md). [Bentuk analisis harian](../../app/schemas/xai_finance.py#L54), [tampilan Keuangan](https://github.com/lapak-steak/frontend/blob/a7c8f6f/lapak%20steak/src/pages/Keuangan.jsx#L126).

![Analisis XAI Harian dengan tiga sorotan arus kas dan catatan untuk pemilik](../images/xai/analisis-harian.png)

*Data demo dari aplikasi lokal. Hasil yang tersimpan mencatat Gemini 3.5 Flash-Lite sebagai model narasi. Label **Ringkasan AI** menyertai tiga sorotan, persentase pembanding, dan catatan untuk pemilik.*

## Perbandingan periode tetap

Keluaran menyertakan dua rentang tanggal, metrik setiap periode, ringkasan, temuan, saran, dan keadaan data. Berikut cuplikan berbasis kasus uji pembanding mingguan dengan masukan terkendali. Tes memeriksa pemasukan Rp5.000.000 dan Rp4.000.000 melalui perubahan 25% dengan arah naik. [Bentuk keluaran](../../app/schemas/xai_timeseries.py#L16), [kasus uji pembanding mingguan](../../tests/test_xai_timeseries.py#L119).

```json
{
  "period": "weekly",
  "analysis_type": "finance",
  "window": {
    "current_start": "2026-12-06",
    "current_end": "2026-12-12",
    "previous_start": "2026-11-29",
    "previous_end": "2026-12-05"
  },
  "key_metrics": [{
    "key": "total_income",
    "label": "Total Pemasukan",
    "current_value": 5000000,
    "previous_value": 4000000,
    "delta_pct": 25,
    "direction": "up",
    "unit": "IDR"
  }],
  "data_status": "sparse"
}
```

`sparse` menandai pembanding dengan hari aktif terbatas pada kasus tersebut. Untuk hasil yang terlihat pengguna saat bertanya lewat chat, lihat [demo tren di Asisten AI](../chatbot/alur-dan-data.md#analisis-tren-di-asisten-ai).
