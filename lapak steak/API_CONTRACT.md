# Usulan kontrak API Lapak Steak

`npm install` memasang dependensi. Jalankan `npm run dev` untuk demo atau `npm run build` untuk menghasilkan folder `dist/`. Akun awal adalah `yulia` (Pemilik Usaha) dan `budi` (Karyawan). Keduanya memakai kata sandi demo `demo1234`. Mode demo menyimpan data di browser.

Nama endpoint berikut merupakan usulan untuk dibahas. `src/services/api.js` membaca `VITE_API_BASE_URL` saat adapter backend diintegrasikan. Komponen saat ini menggunakan operasi mock pada `demoService.js`, `inventoryService.js`, dan `orderService.js`. Untuk integrasi, ubah operasi konteks agar menunggu respons async sebelum memperbarui data dan memunculkan toast. Sediakan loading dan retry pada operasi jaringan.

Untuk integrasi, gunakan `backend/docs/openapi.yaml` sebagai sumber endpoint. Daftar di bawah merupakan usulan awal yang perlu dicocokkan. Koreksi riwayat stok dan pembatalan transaksi kasir yang tersimpan ditunda sampai versi berikutnya. Masa simpan bahan baru dicatat sebagai `shelf_life_days` dalam hari. Demo menghitung tanggal batas simpan dari tanggal penerimaan dan masa simpan jika batas tidak diisi. Backend menghitung waktu kedaluwarsa berdasarkan timestamp penerimaan.

## Format umum

- Gunakan ID string stabil dan satuan eksplisit. Nominal IDR berupa bilangan bulat. Kuantitas berupa angka desimal positif sesuai presisi satuan.
- Gunakan `YYYY-MM-DD` untuk tanggal kerja Asia/Makassar dan ISO 8601 berzona waktu untuk timestamp.
- Respons daftar yang diusulkan adalah `{ "data": [], "page": 1, "pageSize": 20, "total": 0 }`. Respons objek adalah `{ "data": {} }`.
- Respons kesalahan yang diusulkan adalah `{ "code": "VALIDATION_ERROR", "message": "Periksa isian", "fields": { "quantity": "Jumlah harus positif" } }`. Sepakati 400/422 untuk validasi, 401/403 untuk autentikasi/otorisasi, 404 untuk data yang hilang, dan 409 untuk konflik.

## Operasi yang perlu disepakati

| Operasi | Metode dan rute usulan | Request / filter | Response data |
| --- | --- | --- | --- |
| Sesi | POST /auth/session | username, password | user berisi id, name, role. Sepakati cookie HttpOnly atau mekanisme sesi lain dengan backend. |
| Sesi aktif / keluar | GET /auth/session dan DELETE /auth/session | sesi | profil atau status keluar |
| Ringkasan | GET /dashboard | date | lowStock, orderCount, shoppingEstimate, usageSeries |
| Menu | GET /products dan PATCH /products/{id} | search, category atau active | id, name, category, price, active, options[{key, name, values}] |
| Pesanan | GET /orders dan POST /orders | from, to, status atau type, table, name, note, items[{productId, quantity, selections}] | id, type, table, name, note, date, status, items dengan snapshot nama, harga dan opsi terpilih |
| Pembatalan | POST /orders/{id}/cancel | reason opsional | pesanan dengan status dibatalkan |
| Bahan baku | GET/POST /inventory dan GET/PATCH /inventory/{id} | search, category, active atau name, category, unit, minimum, price, supplier, location, active. stock awal pada pembuatan. | id dan atribut bahan, termasuk stock |
| Pergerakan | GET/POST /stock-movements dan GET/PATCH /stock-movements/{id} | from, to, type, itemId atau itemId, type, quantity, date, useBy (penerimaan), note. Koreksi dapat mengubah tanggal, jumlah, batas simpan dan catatan. | id, itemId, type, quantity, date, useBy, stockAfter, allocations[{batchId, quantity}] |
| Batch FIFO | GET /stock-batches | itemId, status, remaining | id, itemId, receivedOn, useBy, remaining, unit |
| Draft belanja | GET/POST /purchase-plans dan GET/PATCH/DELETE /purchase-plans/{id} | from, to atau itemId, quantity, date, note | id dan atribut draft, dengan satuan dan estimasi biaya |
| Analitik stok | GET /stock-reports | from, to, itemId, search | ringkasan per satuan, tren, pergerakan, wastage |
| Pengeluaran | GET/POST /expenses dan GET/PATCH/DELETE /expenses/{id} | from, to atau name, category, amount, date, note | id dan atribut pengeluaran |
| Pemasukan | GET/POST /incomes dan GET/PATCH/DELETE /incomes/{id} | from, to atau name, category, amount, date, method, source, receiptId opsional | id dan atribut pemasukan, termasuk metadata bukti jika tersedia |
| Ringkasan keuangan | GET /finance | from, to | pemasukan tercatat, pengeluaran, selisih arus kas, seri harian, estimasi nilai pesanan terpisah |
| Akun | GET/POST /users dan GET/PATCH /users/{id} | search, role, active atau name, username, email, role, active | id dan atribut karyawan tanpa sandi |
| Reset akun | POST /users/{id}/password-reset | id dari path | status permintaan reset |
| Asisten dan catatan pemasok | GET/POST /consultations, POST /consultations/{id}/messages, GET/PUT /supplier-claims/{id} | question atau supplier, note | sesi dan pesan, atau draft klaim |
| Prediksi belanja | GET /shopping-recommendations | date, itemId | horizon, unit, forecastQuantity, usableStock, recommendedQuantity, source |

## Perilaku yang perlu diselaraskan

- Jenis pesanan demo adalah makan di tempat, bungkus, dan online. Nomor meja wajib untuk makan di tempat. Kasir hanya menyimpan dan membatalkan pesanan. Kuantitas menu menggunakan bilangan bulat.
- Jenis pergerakan stok memakai enum `masuk`, `pakai`, dan `buang`. Penerimaan membuat batch. Pemakaian mengambil batch FIFO yang masih dalam batas simpan, sedangkan pembuangan dapat mengurangi batch yang melewati batas simpan. Backend perlu memperbarui saldo, batch, alokasi dan riwayat secara atomik, menolak stok negatif, dan mencatat audit koreksi. Demo menandai batch mulai dua hari sebelum batas simpan. Saldo lama dipertahankan dengan usia simpan belum diketahui.
- Pemilik mengakses seluruh fitur aktif. Karyawan hanya mengakses Kasir untuk menyimpan dan membatalkan pesanan, mengosongkan meja, serta mengaktifkan dan menonaktifkan menu. Penambahan menu hanya bisa dilakukan pemilik. Backend harus menerapkan otorisasi yang sama pada setiap endpoint. Identitas demo dan pembatasan browser berlaku untuk simulasi.
- Estimasi belanja demo memakai rerata pemakaian tujuh hari. Saat integrasi, tampilkan hasil layanan prediksi beserta horizon, satuan, sumber dan status kegagalannya.
- Sepakati idempotensi untuk simpan pesanan, mutasi stok dan operasi yang dapat diulang saat jaringan terputus.
- Nilai pesanan di demo ditampilkan sebagai estimasi terpisah. Arus kas mengambil pemasukan dan pengeluaran yang tercatat. Bukti JPG, PNG, WebP atau PDF dibatasi 1 MB di demo dan disimpan di browser. Sepakati unggah berizin dan penyimpanan bukti saat integrasi.
- Nomor dukungan opsional dapat diatur lewat `VITE_SUPPORT_WHATSAPP`.
