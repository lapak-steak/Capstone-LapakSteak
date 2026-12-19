const crypto = require('node:crypto');

const GUIDEBOOK_CHUNKS = [
  {
    source_key: 'kasir:buat-pesanan-variants',
    feature_area: 'kasir',
    title: 'Cara Membuat Pesanan Kasir dan Memilih Varian Menu',
    content:
      'Halaman Kasir (/kasir) digunakan untuk mencatat pesanan pelanggan secara cepat. Pilih kategori atau cari menu pada panel Pilih Menu, lalu ketuk tombol tambah (+). Jika menu memiliki varian seperti pilihan karbo (Nasi atau Kentang) atau penyajian minuman (Panas, Dingin, atau Tanpa Es), pilih varian yang diminta pelanggan sebelum menekan Tambah ke pesanan. Pada panel Pesanan aktif, pilih jenis layanan Makan di tempat atau Bungkus, sesuaikan jumlah porsi dengan tombol + atau -, dan isi nama pemesan atau catatan bila perlu. Ketuk Simpan Pesanan untuk menyelesaikan transaksi.',
  },
  {
    source_key: 'kasir:auto-deduction-fifo-rules',
    feature_area: 'kasir',
    title: 'Aturan Otomatis Pemotongan Stok FIFO dan Pencatatan Keuangan dari Kasir',
    content:
      'Setiap pesanan yang disimpan di Kasir otomatis mencatat dua hal secara transaksional: (1) pemasukan penjualan di halaman Keuangan dengan sumber Kasir, dan (2) pengurangan stok bahan baku di Sistem Stok sesuai resep per porsi menggunakan metode FIFO (First-In, First-Out) dari batch layak pakai tertua terlebih dahulu. Khusus varian menu, sistem menyesuaikan potongan bahan secara cerdas: Es Batu tidak dipotong ketika pelanggan memilih minuman Panas atau Tanpa Es, dan Kentang atau Nasi disesuaikan menurut pilihan karbo. Oleh karena itu, staf tidak perlu mencatat ulang pemakaian bahan tersebut secara manual di Stok Terpakai.',
  },
  {
    source_key: 'kasir:riwayat-dan-atur-menu',
    feature_area: 'kasir',
    title: 'Mengelola Menu, Resep Per Porsi, dan Ketersediaan Menu',
    content:
      'Melalui submenu Atur Menu (/kasir/menu), Pemilik Usaha atau staf yang berwenang dapat menambah menu makanan, minuman, atau add-ons baru dengan harga minimal Rp1 serta mengunggah foto JPG, PNG, atau WebP. Untuk memastikan stok terpotong otomatis saat terjual, lengkapi takaran resep pada tombol Tambah resep atau Atur resep dalam satuan dasar bahan (misalnya 0,15 kg untuk 150 gram daging). Menu yang bahan bakunya habis dapat dinonaktifkan sementara lewat Edit -> Nonaktifkan menu sehingga tombol tambahnya terkunci di layar Kasir.',
  },
  {
    source_key: 'kasir:riwayat-detail-pesanan',
    feature_area: 'kasir',
    title: 'Melihat Riwayat dan Detail Pesanan Kasir',
    content:
      'Bagian Riwayat Pesanan pada halaman Kasir menampilkan daftar transaksi terbaru lengkap dengan nomor transaksi, jenis layanan (Makan di tempat atau Bungkus), total pembayaran, waktu pencatatan dalam WITA, dan nama pencatat. Ketuk salah satu baris pesanan untuk membuka rincian item menu, jumlah porsi, pilihan varian, serta catatan pemesan. Gunakan tombol Sebelumnya dan Berikutnya untuk menelusuri halaman riwayat transaksi.',
  },
  {
    source_key: 'kasir:ubah-batalkan-pesanan-aktif',
    feature_area: 'kasir',
    title: 'Cara Mengubah Varian, Mengurangi Item, atau Membatalkan Pesanan Aktif di Kasir',
    content:
      'Sebelum menekan Simpan Pesanan di halaman Kasir (/kasir), pesanan pada panel Pesanan Aktif masih bebas diubah atau dikosongkan. Gunakan tombol tambah (+) atau kurang (-) untuk menyesuaikan porsi, atau pilih Hapus untuk mengeluarkan satu menu. Jika ingin mengganti varian menu seperti Panas, Dingin, Nasi, atau Kentang, hapus baris menu tersebut lalu tambahkan kembali dengan varian yang tepat. Untuk mengosongkan seluruh daftar pesanan yang belum tersimpan, ketuk Batalkan pesanan lalu konfirmasi.',
  },
  {
    source_key: 'stok:daftar-bahan-dan-harga-acuan',
    feature_area: 'stok',
    title: 'Mendaftarkan Bahan Baku Baru dan Mengatur Harga Acuan (default_unit_cost)',
    content:
      'Halaman Daftar Bahan & Harga (/bahan-baku) menyimpan master bahan baku operasional. Untuk mendaftarkan bahan baru, tekan Tambah bahan lalu isi Nama bahan baku, Satuan dasar (misalnya kg, liter, pcs, atau butir), Kategori, Batas aman stok minimum, serta Masa simpan (dalam hari). Mengisi Harga beli per satuan (default_unit_cost) sangat disarankan karena nilai ini dipakai sebagai harga acuan pada estimasi anggaran Prediksi Belanja dan perhitungan nilai kerugian bahan rusak (waste). Satuan dasar akan terkunci setelah bahan memiliki batch stok atau terhubung ke resep menu.',
  },
  {
    source_key: 'stok:kelola-dan-nonaktifkan-bahan',
    feature_area: 'stok',
    title: 'Mengubah Harga Bahan, Melihat Batch FIFO Bahan, dan Menonaktifkan Bahan Baku',
    content:
      'Di halaman Daftar Bahan & Harga (/bahan-baku), ketuk ikon pensil (Ubah) pada baris bahan untuk memperbarui batas aman, masa simpan, pemasok, atau harga beli acuan (default_unit_cost). Jika satuan dasar terkunci, artinya bahan sudah memiliki batch stok atau terikat ke resep menu sehingga harus memakai satuan yang ada. Ketuk ikon mata untuk membuka Detail bahan baku dan daftar Batch stok (FIFO). Bahan yang tidak lagi digunakan dapat disembunyikan lewat Detail -> Nonaktifkan bahan dan dicari kembali memakai filter Nonaktif tanpa menghapus riwayat mutasinya.',
  },
  {
    source_key: 'stok:catat-stok-masuk-dan-auto-expense',
    feature_area: 'stok',
    title: 'Cara Mencatat Stok Masuk dari Belanja dan Konversi Satuan Otomatis',
    content:
      'Untuk mencatat penerimaan barang belanja, buka Catat Stok (/catat-stok) lalu pilih tab Stok Masuk. Pilih bahan baku, isi jumlah yang diterima, dan pilih satuan. Jika bahan memakai satuan dasar kg atau liter lalu Anda memilih g atau ml, sistem mengonversinya otomatis ke satuan dasar (contoh 500 g menjadi 0,5 kg). Periksa tanggal penerimaan (zona waktu WITA) dan batas simpan. Jika kolom harga satuan diisi di atas nol, sistem otomatis membuat batch stok baru sekaligus mencatat transaksi pengeluaran di halaman Keuangan sehingga Anda tidak perlu mencatat ulang belanja yang sama di Keuangan.',
  },
  {
    source_key: 'stok:catat-terpakai-dan-rusak',
    feature_area: 'stok',
    title: 'Mencatat Stok Terpakai Tambahan dan Bahan Rusak (Waste)',
    content:
      'Menu Stok Terpakai digunakan khusus untuk pemakaian dapur di luar pesanan Kasir, seperti tes rasa atau pemakaian non-penjualan, dan memotong batch layak pakai tertua secara FIFO. Sementara itu, menu Bahan Rusak (wasted) digunakan untuk mencatat bahan yang busuk, tumpah, atau kedaluwarsa. Jika ingin membuang seluruh sisa dari satu batch spesifik yang sudah lewat masa simpan, gunakan tombol Catat terbuang langsung di halaman Pantau Usia Simpan (/fifo) agar batch tersebut tertutup bersih.',
  },
  {
    source_key: 'stok:scan-struk-ocr',
    feature_area: 'stok',
    title: 'Menggunakan Fitur Scan Struk Belanja (OCR) dan Konfirmasi Pengeluaran',
    content:
      'Di halaman Catat Stok, tab Scan Struk memungkinkan Anda mengunggah foto nota belanja (JPG, PNG, atau WebP maksimal 5 MB). Ketuk Baca struk agar AI mengekstrak daftar bahan, kuantitas, satuan, dan harga satuan. Wajib periksa kecocokan nama bahan baku, tanggal terima, dan nominal harga sebelum menekan Konfirmasi struk. Anda dapat menambah atau menghapus baris bila ada item yang kurang terbaca. Setelah dikonfirmasi, batch stok masuk tercatat otomatis beserta pengeluaran bahan baku di halaman Keuangan jika total belanja lebih dari nol.',
  },
  {
    source_key: 'stok:riwayat-mutasi-dan-ekspor-excel',
    feature_area: 'stok',
    title: 'Membaca Riwayat Mutasi Stok dan Unduh Laporan Excel',
    content:
      'Bagian Riwayat dan Laporan Stok di /catat-stok menyediakan filter Dari tanggal, Sampai tanggal, pencarian nama bahan, dan filter jenis mutasi (Stok masuk, Stok terpakai, atau Bahan rusak). Angka mutasi positif menandakan penambahan stok, sedangkan angka negatif menandakan pengurangan stok. Tekan ikon mata pada kolom Detail untuk melihat pencatat, sumber mutasi (manual, cashier, atau ocr), serta catatan. Tombol Unduh Excel menghasilkan berkas rekap mutasi sesuai filter aktif.',
  },
  {
    source_key: 'fifo:cara-kerja-dan-status-batch',
    feature_area: 'fifo',
    title: 'Cara Kerja Monitoring FIFO dan Arti Status SAFE, WARNING, EXPIRED',
    content:
      'Halaman Pantau Usia Simpan (/fifo) menerapkan prinsip First-In, First-Out agar batch yang masuk lebih awal dipakai terlebih dahulu. Setiap batch memiliki tiga status berdasarkan tanggal kedaluwarsa zona waktu WITA: (1) SAFE berarti usia simpan masih aman; (2) WARNING (ditandai badge kuning/oranye) berarti batch mendekati batas simpan dalam kurang dari 2 hari atau telah melewati 70 persen masa simpannya sehingga wajib diprioritaskan di dapur; (3) EXPIRED (ditandai badge merah) berarti batch sudah melewati batas kedaluwarsa.',
  },
  {
    source_key: 'fifo:pembatasan-batch-expired',
    feature_area: 'fifo',
    title: 'Mengapa Batch EXPIRED Diblokir untuk Pemakaian dan Hanya Boleh Dicatat Waste',
    content:
      'Untuk menjaga keamanan pangan (food safety), batch berstatus EXPIRED secara otomatis tidak dihitung dalam stok layak pakai (usable_stock) dan diblokir dari pemotongan transaksi Kasir maupun pencatatan Stok Terpakai. Namun jika sisa stoknya masih di atas nol (expired_unwasted_qty > 0), batch tersebut harus segera dikeluarkan dari gudang dengan memilih filter Kedaluwarsa di /fifo lalu menekan tombol Catat terbuang agar status gudang bersih dan nilai kerugian waste tercatat akurat.',
  },
  {
    source_key: 'fifo:multi-batch-per-bahan',
    feature_area: 'fifo',
    title: 'Memahami Banyak Batch dalam Satu Bahan Baku',
    content:
      'Satu bahan baku seperti Daging Sirloin dapat memiliki beberapa batch penerimaan sekaligus dengan tanggal masuk dan batas simpan yang berbeda-beda. Total stok layak pakai di ringkasan adalah penjumlahan seluruh batch yang belum kedaluwarsa dan masih memiliki sisa di atas nol. Saat terjadi pemotongan FIFO, sistem mengurangi batch dengan tanggal kedaluwarsa atau penerimaan terlama terlebih dahulu sebelum berpindah ke batch berikutnya.',
  },
  {
    source_key: 'keuangan:catat-manual-dan-auto-source',
    feature_area: 'keuangan',
    title: 'Mencatat Pemasukan dan Pengeluaran Manual serta Membedakan Transaksi Otomatis',
    content:
      'Halaman Keuangan (/keuangan) merekam seluruh arus kas usaha. Pemasukan dari Kasir serta pengeluaran belanja dari Stok Masuk dan Scan Struk tercatat otomatis oleh sistem dengan label sumber masing-masing. Gunakan tombol Catat pemasukan atau Catat pengeluaran hanya untuk transaksi di luar jalur otomatis, misalnya setoran modal, biaya listrik, sewa tempat, atau gaji. Saat mencatat, isi Keterangan, Kategori, Nominal (Rp), Tanggal, dan Metode pembayaran.',
  },
  {
    source_key: 'keuangan:grafik-arus-kas-dan-excel',
    feature_area: 'keuangan',
    title: 'Cara Membaca Grafik Arus Kas, Filter Periode, dan Ekspor Keuangan',
    content:
      'Pada halaman Keuangan, pilih rentang periode Bulan ini, 30 Hari, Kuartal, atau Rentang tanggal khusus. Kartu ringkasan menampilkan Uang masuk, Uang keluar, dan Selisih arus kas (surplus atau defisit). Grafik Arus kas harian memvisualisasikan pergerakan kas per hari dalam zona WITA, sedangkan rincian kategori menampilkan pos biaya atau sumber pendapatan terbesar. Anda dapat menekan Unduh Excel untuk mengunduh rekap kategori dan arus kas harian sesuai periode filter.',
  },
  {
    source_key: 'keuangan:finance-xai-panel',
    feature_area: 'keuangan',
    title: 'Cara Menggunakan dan Membaca Analisis XAI Harian di Halaman Keuangan',
    content:
      'Panel Analisis XAI Harian (FinanceXaiPanel) di halaman Keuangan merangkum kondisi arus kas pada satu tanggal target WITA beserta perbandingannya terhadap rata-rata 7 hari terakhir (baseline_7d). Pilih tanggal analisis yang diinginkan lalu tekan Analisis XAI Harian. Panel menampilkan Headline kondisi kas, Ringkasan Laporan Staf, Sorotan Utama dengan arah perubahan, serta Catatan untuk Pemilik. Gunakan tombol Perbarui jika ada transaksi baru pada hari yang sama.',
  },
  {
    source_key: 'prediksi:jadwal-dan-kolom-tabel',
    feature_area: 'prediksi',
    title: 'Cara Membaca Halaman Prediksi Belanja dan Arti Setiap Kolomnya',
    content:
      'Halaman Prediksi Belanja (/rencana-belanja) membantu perencanaan pembelian bahan baku untuk tanggal kebutuhan (umumnya besok zona WITA). Kolom Stok saat dihitung menunjukkan saldo layak pakai ketika prediksi terakhir dijalankan; Perkiraan terpakai adalah proyeksi kebutuhan dari histori pemakaian 8 minggu; dan Saran beli adalah kuantitas yang disarankan untuk dibeli agar stok tetap di atas batas aman. Total estimasi anggaran dihitung dari perkalian Saran beli dengan harga satuan acuan (default_unit_cost).',
  },
  {
    source_key: 'prediksi:status-stale-dan-harga-belum-tersedia',
    feature_area: 'prediksi',
    title: 'Arti Status Stale (Stok Berubah) dan Harga Belum Tersedia di Prediksi Belanja',
    content:
      'Jika muncul pemberitahuan bahwa stok telah berubah sejak prediksi terakhir dihitung (status stale), artinya ada transaksi kasir atau mutasi stok baru setelah jadwal prediksi dibuat. Anda dapat mencocokkan angka saran dengan sisa stok terbaru atau menekan Perbarui bila tersedia. Jika beberapa bahan bertanda Harga belum tersedia atau anggaran disebut parsial, berarti bahan tersebut belum memiliki default_unit_cost di Daftar Bahan & Harga; sistem tidak pernah mengarang Rp0 palsu untuk bahan tanpa harga.',
  },
  {
    source_key: 'prediksi:shopping-xai-panel',
    feature_area: 'prediksi',
    title: 'Cara Membaca Rekap XAI Daftar Belanja (ShoppingXaiPanel)',
    content:
      'Panel Rekap XAI Daftar Belanja di /rencana-belanja memberikan penjelasan berbasis XAI mengenai prioritas pembelian. Tekan Analisis XAI Belanja untuk melihat Ringkasan Eksekutif, Rincian Estimasi Anggaran (atau catatan anggaran parsial), Tindakan Prioritas berdasarkan batch hampir kedaluwarsa, stok di bawah batas aman, serta riwayat bahan rusak 7 hari terakhir, dan alasan rinci per bahan. Jika muncul label Estimasi statistik, artinya layanan menggunakan perhitungan statistik lokal.',
  },
  {
    source_key: 'umum:asisten-ai-unified-chatbot',
    feature_area: 'umum',
    title: 'Cara Menggunakan Asisten AI Lapak Steak (/asisten-ai)',
    content:
      'Halaman Asisten AI (/asisten-ai) adalah chatbot bisnis terpadu yang terhubung aman ke data nyata Lapak Steak lintas empat domain: Keuangan (arus kas, kategori pengeluaran, omzet menu), Stok & FIFO (stok kritis, batch mendekati kedaluwarsa, nilai kerugian waste), Prediksi Belanja & Harga (estimasi anggaran besok dan prioritas bahan), serta Guidebook Panduan Aplikasi. Ketuk chip pertanyaan cepat atau ketik pertanyaan bebas Anda. Setiap jawaban dilengkapi badge sumber sitasi (Data Keuangan, Stok & FIFO, Prediksi ML, atau Guidebook) sebagai bukti transparansi XAI.',
  },
  {
    source_key: 'umum:beranda-kpi-dan-waste-rate',
    feature_area: 'umum',
    title: 'Cara Membaca KPI Beranda dan Persentase Bahan Terbuang (waste_rate_pct)',
    content:
      'Beranda (/) menyajikan kondisi operasional utama secara ringkas: jumlah bahan aktif, bahan dengan stok di bawah batas aman, batch yang perlu dicek usia simpannya, serta panel Ringkasan Penjualan dan Stok untuk periode 7, 14, atau 30 hari. Persentase bahan terbuang (waste_rate_pct) dihitung berbasis perbandingan nilai Rupiah bahan rusak terhadap total nilai pemakaian dan kerusakan, bukan mencampur satuan kg dengan pcs secara langsung. Kartu aktivitas terbaru mencatat riwayat aksi staf dalam zona WITA.',
  },
  {
    source_key: 'umum:beranda-notifikasi-dan-grafik-stok',
    feature_area: 'umum',
    title: 'Membaca Grafik Persediaan Beranda dan Notifikasi Lonceng Stok',
    content:
      'Pada panel Ringkasan Penjualan dan Stok di Beranda (/), pilih rentang 7, 14, atau 30 hari untuk membandingkan batang Masuk dan Terpakai per hari serta grafik Pemakaian per kategori. Ketuk ikon lonceng Notifikasi di bilah atas untuk segera memeriksa daftar bahan di bawah batas aman lalu pilih Detail bahan untuk melihat informasinya. Dari kartu Perlu cek usia simpan, Anda juga dapat menekan Lihat batch untuk langsung membuka Pantau Usia Simpan.',
  },
  {
    source_key: 'umum:akun-masuk-lupa-sandi-keluar',
    feature_area: 'umum',
    title: 'Cara Masuk (Login), Pemulihan Kata Sandi, dan Keluar dari Aplikasi',
    content:
      'Untuk masuk ke Lapak Steak, isi Nama pengguna dan Kata sandi di halaman Masuk lalu centang Ingat saya bila memakai perangkat pribadi. Jika lupa kata sandi atau belum memiliki akun, ketuk Bantuan masuk: akun staf dapat dibuatkan atau diatur ulang kata sandinya oleh Pemilik Usaha di menu Pengguna (/pengguna), sedangkan Pemilik Usaha yang terkunci dapat menghubungi administrator sistem. Untuk keluar (logout), tekan ikon Keluar di sebelah profil pada sidebar lalu konfirmasi.',
  },
  {
    source_key: 'umum:rbac-owner-vs-staff',
    feature_area: 'umum',
    title: 'Perbedaan Hak Akses Pemilik Usaha (Owner) dan Staf (Staff)',
    content:
      'Lapak Steak membedakan dua peran pengguna. Pemilik Usaha (owner) memiliki akses penuh ke seluruh modul operasional termasuk halaman Pengguna (/pengguna) untuk membuat, mengedit, mereset kata sandi, serta mengaktifkan atau menonaktifkan akun staf, dan melihat catatan analitik lengkap. Staf (staff) dapat menjalankan operasional harian seperti Kasir, Catat Stok, Daftar Bahan, Pantau Usia Simpan, Keuangan, Prediksi Belanja, dan Asisten AI, namun menu Pengguna dibatasi khusus untuk Pemilik Usaha. Akun Pemilik Usaha yang aktif dilindungi agar tidak dapat dinonaktifkan sendiri.',
  },
  {
    source_key: 'umum:keamanan-ai-dan-batasan-chatbot',
    feature_area: 'umum',
    title: 'Batas Keamanan Asisten AI dan Aksi yang Tidak Bisa Dilakukan via Chat',
    content:
      'Asisten AI Lapak Steak berjalan dengan akses baca saja (read-only) melalui fungsi analitik terverifikasi dan tidak memiliki akses ke tabel akun pengguna maupun kata sandi. Chatbot tidak dapat mengubah data secara langsung seperti menghapus transaksi keuangan, mengurangi stok dapur, mengubah harga menu, atau mengonfirmasi struk. Semua perubahan data operasional wajib dilakukan oleh pengguna melalui formulir resmi pada halaman terkait agar jejak audit dan pencatat tetap terjaga.',
  },
  {
    source_key: 'umum:playbook-operasional-harian-mingguan',
    feature_area: 'umum',
    title: 'Playbook Operasional Harian, Mingguan, dan Bulanan untuk Owner dan Staf',
    content:
      'Ritme kerja ideal di Lapak Steak dibagi per waktu: (1) Pagi sebelum buka: cek ikon lonceng Notifikasi Beranda dan filter Perlu Perhatian di /fifo untuk mendahulukan bahan WARNING; (2) Saat belanja datang: catat Stok Masuk atau Scan Struk di /catat-stok; (3) Jam operasional: input seluruh pesanan di /kasir dan nonaktifkan menu habis di /kasir/menu; (4) Sore atau tutup toko: bersihkan batch kedaluwarsa lewat Catat terbuang di /fifo, input Stok Terpakai non-jual dan biaya tetap manual, lalu cek Analisis XAI Harian di /keuangan; (5) Malam pukul 21:00 WITA: periksa /rencana-belanja dan konsultasi modal ke /asisten-ai; (6) Mingguan dan akhir bulan: evaluasi waste_rate_pct Beranda, unduh laporan Excel, dan audit akun di /pengguna.',
  },
  {
    source_key: 'umum:studi-kasus-manfaat-owner-beranda',
    feature_area: 'umum',
    title: 'Studi Kasus dan Manfaat Beranda bagi Owner serta Ambang Stok Menipis',
    content:
      'Pemilik Usaha memakai Beranda (/) setiap pagi dan akhir pekan untuk menangkap sinyal kebocoran tanpa membuka banyak halaman. Studi kasus: saat Porsi terjual tinggi tetapi Persentase bahan terbuang (waste_rate_pct) naik ke 9,4% dengan grafik Stok masuk melonjak sebelum sayur kedaluwarsa, Owner langsung tahu masalahnya adalah pembelian menumpuk, bukan sepi pelanggan. Ambang status Menipis dihitung bila stok layak pakai kurang dari (<) Batas aman minimum; bahan berstatus Nonaktif tidak ikut dihitung pada KPI Beranda maupun Prediksi Belanja.',
  },
  {
    source_key: 'kasir:koreksi-pesanan-sudah-tersimpan',
    feature_area: 'kasir',
    title: 'Finalitas Nota Kasir, Cara Koreksi Salah Input Pasca-Simpan, dan Order Ojol',
    content:
      'Transaksi Kasir (POS-...) yang sudah ditekan Simpan Pesanan bersifat final demi audit dan tidak bisa diedit atau dihapus langsung. Jika kasir terlanjur salah input, lakukan penyesuaian manual: catat kembali bahan ke Stok Masuk bila pesanan batal dimasak atau catat Stok Terpakai bila ada tambahan bahan, lalu catat selisih uang di /keuangan (Catat pengeluaran untuk refund/koreksi dengan mencantumkan nomor POS terkait). Untuk pesanan GoFood atau ShopeeFood, staf tetap menginputnya di /kasir dengan memilih layanan Bungkus dan menulis sumber platform di nama pemesan/catatan karena sistem tidak sinkron webhook dua arah ke aplikasi ojek daring.',
  },
  {
    source_key: 'kasir:studi-kasus-manfaat-owner-kasir-menu',
    feature_area: 'kasir',
    title: 'Manfaat Kasir dan Atur Menu bagi Owner serta Proteksi Saat Batch EXPIRED',
    content:
      'Bagi Owner, integrasi /kasir dan /kasir/menu menghilangkan pencatatan ganda antara penjualan dan gudang sekaligus memudahkan audit selisih takaran resep BOM terhadap stok fisik. Pesanan yang sedang dirakit kasir tetap aman tersimpan di draft saat berpindah menu sementara. Bila Kasir menolak pesanan dengan pesan stok tidak mencukupi padahal kemasan terlihat masih ada di kulkas, penyebab tersering adalah batch sisa tersebut sudah berstatus EXPIRED (otomatis diblokir FIFO) atau stok belanja baru belum diinput ke Stok Masuk.',
  },
  {
    source_key: 'stok:dampak-harga-kosong-dan-default-unit-cost',
    feature_area: 'stok',
    title: 'Hubungan Harga Stok Masuk dengan default_unit_cost, Harga Kosong, dan Anti-Dobel',
    content:
      'Harga beli per satuan yang diisi saat Stok Masuk atau Scan Struk disimpan sebagai harga modal batch bersangkutan (dipakai menghitung kerugian waste aktual) dan mencatat pengeluaran otomatis ke Keuangan hanya bila nilainya lebih dari nol. Mengisi harga saat Stok Masuk tidak menimpa Harga beli acuan (default_unit_cost) di /bahan-baku, sehingga Owner memperbarui harga acuan standar secara terpisah. Jika harga dikosongkan atau Rp0, stok tetap masuk tetapi tidak membuat transaksi pengeluaran di Keuangan. Sistem juga memakai kunci idempotensi transaksi (requestKey) serta sidik hash foto struk agar klik ganda saat internet lambat atau unggah struk yang sama tidak tercatat ganda.',
  },
  {
    source_key: 'stok:studi-kasus-manfaat-owner-stok-ocr',
    feature_area: 'stok',
    title: 'Studi Kasus Scan Struk dan Catat Stok bagi Owner serta Kolom Excel Stok',
    content:
      'Owner memakai Scan Struk setiap pulang belanja supermarket dengan nota panjang (misal 12 item): alih-alih mengetik satu per satu selama 10 menit, cukup unggah foto nota JPG/PNG/WebP (maks 5 MB, maks 100 baris), periksa hasil baca AI, lalu Konfirmasi struk dalam hitungan detik (berkas PDF tidak didukung). Di menu Riwayat dan laporan stok (/catat-stok), Owner memisahkan pemakaian penjualan Kasir, pemakaian dapur non-jual (tes rasa/karyawan via Stok Terpakai), dan Bahan Rusak. Tombol Unduh Excel menghasilkan laporan-stok.xlsx berisi kolom Tanggal, Bahan baku, Jenis, Jumlah, Satuan, dan Catatan sesuai filter aktif.',
  },
  {
    source_key: 'fifo:studi-kasus-manfaat-owner-fifo',
    feature_area: 'fifo',
    title: 'Kapan Menggunakan Monitoring FIFO dan Manfaatnya bagi Pemilik Usaha',
    content:
      'Halaman Pantau Usia Simpan (/fifo) wajib dibuka pada dua momen harian: pagi saat briefing dapur (tab Perlu Perhatian) agar koki memprioritaskan batch status WARNING seperti Daging Sirloin di Chiller yang sisa 1 hari, dan malam saat tutup toko (tab Kedaluwarsa) untuk membersihkan batch busuk dengan tombol Catat terbuang. Bagi Owner, fitur ini membasmi bahan segar membusuk di belakang rak karena tertimpa stok baru, mencegah sajian tidak layak ke pelanggan, dan menghitung kerugian bahan rusak berbasis harga modal batch asli.',
  },
  {
    source_key: 'keuangan:kategori-metode-excel-dan-wita',
    feature_area: 'keuangan',
    title: 'Kategori Keuangan, Metode Pembayaran, Cutoff 00:00 WITA, dan Isi Excel Keuangan',
    content:
      'Kategori Pemasukan resmi terdiri dari Penjualan (otomatis dari kasir masuk sebagai Penjualan Kasir), Setoran modal, dan Pendapatan lain. Kategori Pengeluaran terdiri dari Bahan baku (otomatis dari Stok Masuk/Scan Struk atau manual), Operasional, Utilitas, dan Lainnya, dengan Metode pembayaran Tunai, Transfer bank, QRIS, atau Lainnya. Sistem hanya berfungsi sebagai pembukuan internal dan bukan EDC/payment gateway otomatis ke bank. Seluruh cutoff hari laporan memakai zona waktu 00:00 WITA (Asia/Makassar). Tombol Unduh Excel menghasilkan laporan-keuangan.xlsx dengan 3 bagian dalam satu lembar: Ringkasan Utama, Rekap per Kategori, dan Rekap Arus Kas Harian lengkap dengan rumus SUM.',
  },
  {
    source_key: 'keuangan:studi-kasus-manfaat-owner-keuangan',
    feature_area: 'keuangan',
    title: 'Studi Kasus Audit Anomali Kas dan Kapan Owner Membuka Analisis XAI Harian',
    content:
      'Owner membuka halaman Keuangan (/keuangan) setiap tutup kasir dan akhir bulan untuk memisahkan kas hasil jualan, modal restok bahan, dan biaya tetap seperti sewa atau listrik. Studi kasus: ketika saldo hari Kamis mendadak defisit padahal toko ramai, menjalankan Analisis XAI Harian langsung menunjukkan apakah Pemasukan Harian sebenarnya tetap surplus terhadap rata-rata 7 hari sementara Pengeluaran melonjak akibat pembayaran utilitas atau belanja besar di kategori tertentu. Jika data transaksi pembanding 7 hari belum mencapai 2 hari aktif (status sparse), AI jujur menyembunyikan persentase tren.',
  },
  {
    source_key: 'prediksi:rumus-perhitungan-prediksi-dan-fallback',
    feature_area: 'prediksi',
    title: 'Cara Sistem Menghitung Saran Beli Prediksi Belanja dan Mode Cadangan Saat AI Sibuk',
    content:
      'Saran beli di Prediksi Belanja (/rencana-belanja) dihitung dari histori pemakaian 56 hari (8 minggu) sebelum tanggal target WITA dengan memprioritaskan rata-rata hari yang sama dalam 4 minggu terakhir (misal sesama hari Sabtu), lalu jatuh ke rata-rata pemakaian aktif atau 0,25 kali batas aman bila belum ada histori. Nilai ditambah stok pengaman 90% (faktor deviasi 1,28), disesuaikan terhadap masa simpan bahan, dikurangi stok layak pakai bersih (stok aktif minus stok hampir kedaluwarsa), lalu dibulatkan ke atas per 0,5 untuk kg/liter dan per 1 untuk pcs/butir. Jika layanan AI Gemini/Groq sibuk atau kuota habis, fitur inti Kasir, Stok, FIFO, Keuangan, dan Excel tetap berjalan 100% normal dan halaman AI beralih mulus ke Estimasi statistik / Mode Cadangan.',
  },
  {
    source_key: 'prediksi:studi-kasus-manfaat-owner-prediksi',
    feature_area: 'prediksi',
    title: 'Kapan Owner Membuka Prediksi Belanja dan Manfaatnya Mengatur Modal Harian',
    content:
      'Owner idealnya membuka Prediksi Belanja (/rencana-belanja) setiap malam sekitar pukul 21:00 WITA sebelum pergi ke pasar keesokan subuh. Dengan membandingkan Stok saat dihitung, Perkiraan terpakai, Saran beli, dan panel Analisis XAI Belanja, Owner dapat menghentikan kebiasaan menyetok sayuran dan daging untuk 7 hari berdasarkan tebakan, menyiapkan uang tunai sesuai Estimasi anggaran (atau memantau anggaran parsial bila harga acuan belum lengkap), dan mengerem pembelian bahan yang dalam 7 hari terakhir tinggi waste-nya.',
  },
  {
    source_key: 'umum:troubleshooting-sesi-akun-dan-sidebar-ai',
    feature_area: 'umum',
    title: 'Troubleshooting Label Rekap XAI, Sesi Sandi Baru, dan Tanya Anggaran di Chat',
    content:
      'Beberapa kendala umum yang sering ditanyakan Owner: (1) Menu sidebar bertuliskan Rekap XAI menuju halaman yang sama dengan judul Asisten AI (/asisten-ai) versi chatbot interaktif terbaru; (2) Jika Owner atau staf mengganti kata sandi akunnya sendiri di /pengguna, sesi login langsung berakhir otomatis dan wajib masuk ulang memakai sandi baru; (3) Tombol nonaktifkan akun disembunyikan pada akun Pemilik Usaha yang aktif agar akses admin utama tidak pernah terkunci; (4) Di Asisten AI, Owner tidak boleh menyuruh chatbot memalsukan harga bahan (misal anggap harga daging Rp10.000 lalu hitung ulang), tetapi tetap boleh menanyakan prioritas belanja memakai batas anggaran resmi (misal kalau dana cuma Rp500.000, beli apa dulu).',
  },
];

function computeContentHash(title, content) {
  return crypto
    .createHash('sha256')
    .update(`${String(title || '').trim()}\n${String(content || '').trim()}`, 'utf8')
    .digest('hex');
}

module.exports = {
  GUIDEBOOK_CHUNKS,
  computeContentHash,
};
