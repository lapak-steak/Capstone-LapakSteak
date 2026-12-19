# PRD XAI

[Kembali ke indeks](../../README.md)

## Masalah dan pengguna

Pemilik perlu tahu bahan apa yang harus dibeli dan apa yang menyebabkan selisih arus kas yang terlihat di laporan. Tabel menyediakan angka per baris. Panel XAI memberi ringkasan, menonjolkan angka yang penting, dan menghubungkannya dengan tindakan yang bisa dipertimbangkan. Staf juga dapat melihat panel untuk membaca konteks pekerjaan harian.

## Cakupan

| Kebutuhan | Pengalaman pengguna | Hasil yang dibutuhkan |
| --- | --- | --- |
| Menyiapkan belanja hari berikutnya | Buka Prediksi Belanja, baca daftar saran, lalu jalankan Analisis XAI Belanja. | Ringkasan, jumlah dan harga bahan yang tersedia, total estimasi, serta prioritas belanja atau pemakaian stok. |
| Membaca kondisi kas harian | Buka Keuangan, pilih tanggal, lalu jalankan Analisis XAI Harian. | Ringkasan pemasukan, pengeluaran dan arus kas, sorotan perbandingan, serta catatan untuk pemilik. |
| Menanyakan tren dengan kalimat sendiri | Buka Asisten AI dan ajukan pertanyaan berdasar periode. | Penjelasan sesuai rentang dan sumber data pertanyaan. [PRD Asisten AI](../chatbot/prd.md). |

Repo AI juga dapat menyusun perbandingan dua periode yang sama panjang untuk keuangan, stok dan waste, atau ringkasan bisnis. Kemampuan ini dijelaskan di [cara kerja XAI](cara-kerja.md) dengan bukti pengujian. Untuk pengalaman tanya-jawab tren di aplikasi, dokumentasi menggunakan tampilan Asisten AI.

## Kriteria penerimaan

- Rekap belanja menunjukkan bahan yang perlu dibeli, kuantitas, satuan, serta harga yang diketahui. Harga kosong terlihat sebagai harga belum tersedia. Jika sebagian harga belum diketahui, total diberi konteks anggaran parsial.
- Analisis harian menampilkan tanggal yang dipilih dalam WITA dan perbandingan dengan tujuh hari sebelumnya jika data mencukupi.
- Angka dan nama pokok dapat ditelusuri kembali ke sumber. Saran mempertahankan arti data, termasuk perbedaan antara **saran beli** dan **prioritas memakai stok**.
- Saat data kosong atau model gagal menghasilkan narasi yang lolos pemeriksaan, pengguna mendapat pesan keadaan atau ringkasan berdasarkan data yang tersedia.
- Bukti mencakup contoh keluaran, hasil di layar, data sumber, dan skenario pengujian. [Output XAI](output.md), [guardrail XAI](guardrail-dan-kondisi-gagal.md).
