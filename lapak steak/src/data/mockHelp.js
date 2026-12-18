export const helpTopics = [
  {
    title: 'Beranda',
    path: '/',
    guides: [
      {
        title: 'Cek ringkasan dan peringatan stok',
        steps: [
          'Buka Beranda dan lihat jumlah bahan aktif, stok menipis, serta batch yang mendekati batas simpan atau kedaluwarsa.',
          'Ketuk kartu ringkasan untuk membuka daftar dengan filter yang sesuai.',
          'Cek Stok perlu ditambah untuk membandingkan sisa stok dengan batas aman. Gunakan Lihat prediksi belanja untuk melihat saran pembelian.',
          'Di Perlu cek usia simpan, pilih Lihat batch untuk memeriksa daftar batch yang memerlukan perhatian.',
        ],
      },
      {
        title: 'Baca ringkasan penjualan dan stok',
        steps: [
          'Di Beranda, pilih periode pada panel Ringkasan Penjualan dan Stok dan bandingkan porsi terjual dengan estimasi nilai bahan terbuang.',
          'Pilih Lihat rincian untuk melihat jumlah transaksi kasir, persentase bahan terbuang, dan menu terlaris berdasarkan jumlah porsi.',
        ],
      },
      {
        title: 'Baca grafik persediaan',
        steps: [
          'Di panel Ringkasan Penjualan dan Stok, pilih periode 7, 14, atau 30 hari untuk ringkasan dan grafik stok.',
          'Bandingkan batang Masuk dan Terpakai untuk melihat perubahan stok harian dalam kg.',
          'Lihat Pemakaian per kategori (kg) untuk membaca total pemakaian dan persentase setiap kategori pada periode yang sama.',
        ],
      },
      {
        title: 'Lihat aktivitas terbaru',
        steps: [
          'Buka bagian Aktivitas terbaru di Beranda.',
          'Baca ringkasan tindakan, nama pencatat jika tersedia, dan waktu pencatatan dalam WITA.',
          'Pilih Lihat lainnya jika tersedia. Pilih Lihat lebih sedikit untuk kembali ke tampilan ringkas.',
        ],
      },
      {
        title: 'Buka notifikasi stok',
        steps: [
          'Ketuk ikon lonceng Notifikasi di bagian atas halaman.',
          'Periksa bahan di bawah batas aman. Pilih Detail bahan untuk melihat informasinya.',
          'Ketuk di luar panel untuk menutup notifikasi.',
        ],
      },
    ],
  },
  {
    title: 'Kasir',
    path: '/kasir',
    guides: [
      {
        title: 'Buat dan simpan pesanan',
        steps: [
          'Cari menu di Pilih menu atau pilih kategori. Ketuk tombol + pada menu yang dipesan.',
          'Jika muncul pilihan karbo atau penyajian, pilih yang diminta pelanggan, misalnya Panas, Dingin, atau Tanpa Es. Ketuk Tambah ke pesanan.',
          'Buka Pesanan aktif. Di HP, tombol Lihat pesanan membawa kamu ke bagian ini.',
          'Pilih Makan di tempat atau Bungkus. Periksa jumlah dan total, lalu isi nama pemesan atau catatan jika perlu.',
          'Ketuk Simpan Pesanan. Setelah muncul konfirmasi, pilih Selesai.',
        ],
        note: 'Pesanan tersimpan mencatat penjualan di Keuangan dan mengurangi stok sesuai resep. Catat hanya pemakaian tambahan di Stok Terpakai.',
      },
      {
        title: 'Ubah atau batalkan pesanan aktif',
        steps: [
          'Di Pesanan aktif, gunakan tombol + atau − untuk mengubah jumlah. Pilih Hapus untuk mengeluarkan satu menu.',
          'Untuk mengganti pilihan pada sebuah menu, hapus barisnya lalu tambahkan lagi dengan pilihan yang benar.',
          'Untuk mengosongkan seluruh pesanan aktif, pilih Batalkan pesanan dan konfirmasi sebelum pesanan disimpan.',
        ],
      },
      {
        title: 'Lihat riwayat dan detail pesanan',
        steps: [
          'Gulir ke bagian Riwayat pesanan di halaman Kasir.',
          'Gunakan Sebelumnya atau Berikutnya jika pesanan berada di halaman lain.',
          'Ketuk baris pesanan untuk melihat menu, jumlah, pilihan, nama pencatat, serta nama pemesan atau catatan jika diisi.',
          'Ketuk baris yang sama untuk menutup detail.',
        ],
      },
    ],
  },
  {
    title: 'Atur menu',
    path: '/kasir/menu',
    guides: [
      {
        title: 'Tambah menu makanan, minuman, atau tambahan',
        steps: [
          'Dari Kasir, buka Atur menu dan ketuk Tambah menu.',
          'Isi Nama menu, pilih Kategori, lalu isi Harga (Rp) minimal Rp1.',
          'Untuk minuman yang bisa disajikan panas atau dingin, centang Sediakan pilihan Panas dan Dingin.',
          'Jika perlu, pilih foto JPG, PNG, atau WebP, lalu cek pratinjau. Ketuk Simpan menu.',
          'Lengkapi resep jika menu perlu mengurangi stok saat terjual.',
        ],
      },
      {
        title: 'Ubah nama, harga, atau foto menu',
        steps: [
          'Cari menu di Ketersediaan menu dan pilih Edit.',
          'Ubah nama atau harga sesuai kebutuhan. Harga minimal Rp1.',
          'Untuk mengganti foto, pilih berkas baru dan periksa pratinjau. Pilih Hapus pilihan jika ingin memakai foto sebelumnya.',
          'Ketuk Simpan perubahan.',
        ],
      },
      {
        title: 'Atur ketersediaan menu',
        steps: [
          'Pada menu yang ingin diubah, pilih Edit.',
          'Di Ketersediaan menu, pilih Nonaktifkan menu saat menu tidak bisa dipesan, atau Aktifkan menu untuk menjualnya kembali.',
          'Periksa status Tersedia atau Nonaktif. Menu nonaktif tetap terlihat di daftar Kasir dengan tombol tambah terkunci.',
        ],
      },
      {
        title: 'Tambah atau ubah resep per porsi',
        steps: [
          'Pada menu yang akan diatur, pilih Tambah resep atau Atur resep.',
          'Pilih Bahan baku, lalu isi Jumlah per porsi sesuai satuan yang muncul. Contohnya, masukkan 0,15 kg untuk 150 g.',
          'Pilih Tambah bahan untuk setiap bahan berikutnya. Periksa kembali jumlah sebelum menekan Simpan resep.',
        ],
        note: 'Kasir menggunakan takaran per porsi untuk menghitung stok yang dikurangi ketika pesanan disimpan.',
      },
    ],
  },
  {
    title: 'Catat stok',
    path: '/catat-stok',
    guides: [
      {
        title: 'Catat stok masuk dari belanja',
        steps: [
          'Pilih Stok Masuk, lalu pilih Bahan baku. Jika bahan belum terdaftar, tambahkan dulu di Daftar Bahan & Harga.',
          'Pilih satuan dan isi jumlah yang diterima. Untuk bahan dengan satuan dasar kg atau liter, pilihan g atau ml akan dikonversi otomatis.',
          'Periksa Tanggal penerimaan (WITA). Isi Batas simpan jika sudah diketahui atau kosongkan agar dihitung dari masa simpan bahan.',
          'Jika pengeluaran ingin dicatat otomatis di Keuangan, isi harga per satuan dasar dan cek estimasinya. Untuk 500 g dengan harga Rp40.000 per kg, estimasinya Rp20.000.',
          'Pilih Simpan catatan atau Simpan & Catat Bahan Lain untuk melanjutkan dengan bahan berikutnya.',
        ],
        note: 'Jika pengeluaran sudah tercatat otomatis, hindari mencatat belanja yang sama lagi di Keuangan.',
      },
      {
        title: 'Catat bahan yang dipakai',
        steps: [
          'Pilih Stok Terpakai untuk pemakaian yang belum tercatat lewat Kasir.',
          'Pilih bahan, satuan, dan jumlah yang benar-benar dipakai. Tambahkan catatan jika perlu.',
          'Pilih Simpan catatan, lalu cek hasilnya pada filter Stok terpakai di riwayat.',
        ],
      },
      {
        title: 'Catat bahan rusak atau terbuang',
        steps: [
          'Pilih Bahan Rusak.',
          'Pilih bahan dan masukkan jumlah yang dibuang sesuai satuannya. Isi alasan di Catatan jika perlu.',
          'Pilih Simpan catatan dan cek riwayat pada filter Bahan rusak.',
        ],
        note: 'Untuk mencatat sisa dari satu batch kedaluwarsa tertentu, gunakan Catat terbuang di Pantau Usia Simpan.',
      },
      {
        title: 'Scan struk belanja',
        keywords: 'OCR pindai nota unggah',
        steps: [
          'Pilih Scan struk. Gunakan Foto struk atau Pilih dari galeri untuk berkas JPG, PNG, atau WebP maksimal 5 MB.',
          'Ketuk Baca struk. Jika hasil belum tersedia, gunakan Cek hasil lagi.',
          'Periksa tanggal penerimaan, bahan yang dipilih, jumlah, satuan, dan harga per satuan. Gunakan Tambah bahan atau Hapus baris untuk mengoreksi hasil pembacaan.',
          'Periksa Total pengeluaran jika muncul, lalu pilih Konfirmasi struk.',
          'Cek stok masuk di riwayat. Jika total pengeluaran lebih dari nol, cek juga catatannya di Keuangan.',
        ],
      },
      {
        title: 'Cari dan buka detail catatan stok',
        steps: [
          'Di Riwayat dan laporan stok, atur Dari tanggal dan Sampai tanggal.',
          'Isi Cari bahan atau pilih filter Stok masuk, Stok terpakai, atau Bahan rusak.',
          'Baca Jumlah mutasi. Angka positif menambah stok dan angka negatif mengurangi stok.',
          'Pilih ikon mata pada kolom Detail untuk memeriksa jumlah, waktu, catatan, serta siapa yang mencatat.',
        ],
      },
      {
        title: 'Unduh laporan stok ke Excel',
        steps: [
          'Tentukan rentang tanggal di Riwayat dan laporan stok.',
          'Pilih jenis mutasi dan cari bahan jika ingin membatasi isi laporan.',
          'Setelah hasil muncul, pilih Unduh Excel. Berkas berisi seluruh catatan yang cocok dengan filter.',
        ],
      },
    ],
  },
  {
    title: 'Pantau Usia Simpan',
    path: '/fifo',
    guides: [
      {
        title: 'Periksa usia simpan dan detail batch',
        steps: [
          'Mulai dari Perlu Perhatian untuk melihat batch yang mendekati batas simpan atau kedaluwarsa. Pilih Aman atau Semua Batch untuk melihat cakupan lain.',
          'Periksa Sisa Stok dan Batas Simpan. Pilih Detail batch untuk melihat tanggal masuk, jumlah awal, lokasi jika tersedia, dan harga modal.',
          'Untuk bahan yang masih layak, prioritaskan batch yang masuk lebih dahulu sesuai FIFO. Catat pemakaian yang belum tercatat Kasir lewat Stok Terpakai.',
        ],
        note: 'Batch adalah stok dari satu penerimaan bahan. Satu bahan bisa memiliki beberapa batch dengan batas simpan berbeda.',
      },
      {
        title: 'Catat batch kedaluwarsa sebagai terbuang',
        steps: [
          'Pilih filter Kedaluwarsa dan cari batch yang akan dibuang.',
          'Pilih Catat terbuang pada batch bahan yang masih aktif. Periksa nama, sisa stok, dan batas simpan pada konfirmasi.',
          'Ketuk Simpan catatan untuk mencatat seluruh sisa batch yang dipilih.',
          'Periksa hasilnya di Catat stok menggunakan filter Bahan rusak.',
        ],
      },
    ],
  },
  {
    title: 'Prediksi Belanja',
    path: '/rencana-belanja',
    guides: [
      {
        title: 'Baca saran belanja terjadwal',
        steps: [
          'Periksa Target kebutuhan, Terakhir dihitung, dan Jadwal berikutnya.',
          'Pada Saran belanja, bandingkan Stok saat dihitung dengan Perkiraan terpakai, lalu lihat jumlah pada Saran beli.',
          'Cek Estimasi anggaran. Jika harga belum lengkap, lengkapi harga acuan di Daftar Bahan & Harga.',
          'Jika stok berubah sejak prediksi dihitung, cocokkan saran dengan stok aktual sebelum belanja. Setelah bahan datang, catat melalui Stok Masuk.',
        ],
      },
      {
        title: 'Analisis daftar belanja dengan XAI',
        steps: [
          'Di bagian Rekap XAI Daftar Belanja, pilih Analisis XAI Belanja.',
          'Baca alasan pembelian, jumlah yang disarankan, dan estimasi anggaran. Jika estimasi ditandai parsial, sebagian bahan belum memiliki harga acuan.',
          'Periksa Tindakan Prioritas bila tersedia. Gunakan Perbarui untuk meminta ringkasan terbaru.',
        ],
      },
    ],
  },
  {
    title: 'Keuangan',
    path: '/keuangan',
    guides: [
      {
        title: 'Catat pemasukan manual',
        steps: [
          'Pilih Catat pemasukan untuk uang masuk yang belum tercatat, misalnya setoran modal.',
          'Isi Keterangan, Kategori, Nominal (Rp), dan Tanggal.',
          'Pilih Metode pembayaran dan isi Diterima dari jika informasinya ada. Ketuk Simpan.',
        ],
        note: 'Penjualan dari pesanan yang disimpan di Kasir sudah tercatat otomatis.',
      },
      {
        title: 'Catat pengeluaran manual',
        steps: [
          'Pilih Catat pengeluaran untuk biaya yang belum tercatat, misalnya listrik atau perlengkapan.',
          'Isi Keterangan, Kategori, Nominal (Rp), dan Tanggal.',
          'Pilih Metode pembayaran dan isi Dibayar kepada jika informasinya ada. Ketuk Simpan.',
        ],
        note: 'Cek transaksi otomatis dari Stok Masuk dan Scan struk sebelum mencatat ulang biaya belanja bahan.',
      },
      {
        title: 'Periksa arus kas dan detail transaksi',
        steps: [
          'Pilih periode Bulan ini, 30 Hari, Kuartal, atau Rentang tanggal. Untuk Rentang tanggal, isi Dari tanggal dan Sampai tanggal.',
          'Bandingkan Uang masuk, Uang keluar, dan Selisih arus kas. Lihat grafik Arus kas harian dan rincian Uang dipakai untuk.',
          'Di Transaksi keuangan terkini, cari transaksi atau pilih kategori.',
          'Ketuk ikon mata di kolom Dokumen untuk melihat informasi transaksi, termasuk sumber dan nama pencatat bila tersedia.',
        ],
      },
      {
        title: 'Unduh laporan keuangan ke Excel',
        steps: [
          'Pilih periode laporan yang ingin diunduh.',
          'Tekan Unduh Excel. Isi laporan mengikuti periode yang dipilih.',
          'Buka berkas untuk melihat ringkasan pemasukan dan pengeluaran, rekap per kategori, serta rekap arus kas harian.',
        ],
      },
      {
        title: 'Baca Analisis XAI Harian',
        steps: [
          'Di panel Analisis XAI Harian, pilih tanggal analisis (WITA).',
          'Tekan Analisis XAI Harian dan periksa kondisi kas, sorotan, serta perbandingan tujuh hari jika data tersedia.',
          'Gunakan Perbarui jika ada transaksi baru yang perlu dimasukkan ke ringkasan.',
        ],
      },
    ],
  },
  {
    title: 'Asisten AI',
    path: '/asisten-ai',
    guides: [
      {
        title: 'Tanya tentang stok, belanja, atau keuangan',
        steps: [
          'Pilih salah satu contoh pertanyaan, atau ketik pertanyaan lalu pilih Kirim.',
          'Sebutkan periode atau nama bahan jika pertanyaannya tentang data tertentu.',
          'Baca jawaban dan sumber datanya jika tersedia.',
        ],
      },
      {
        title: 'Buka riwayat atau mulai chat baru',
        steps: [
          'Buka Riwayat dan pilih percakapan yang ingin dilanjutkan. Di desktop, daftar riwayat ada di sisi kiri.',
          'Pilih Chat baru untuk memulai percakapan baru.',
        ],
      },
    ],
  },
  {
    title: 'Daftar Bahan & Harga',
    path: '/bahan-baku',
    guides: [
      {
        title: 'Daftarkan bahan baku baru',
        steps: [
          'Pilih Tambah bahan, kemudian isi Nama bahan baku dan Satuan, misalnya kg, liter, atau butir.',
          'Jika perlu, pilih Kategori yang tersedia atau gunakan + Tambah kategori baru.',
          'Isi Batas aman dalam satuan bahan dan Masa simpan dalam hari. Tambahkan lokasi, harga per satuan, atau pemasok jika ada.',
          'Pilih Simpan bahan. Catat jumlah awal yang diterima lewat Catat stok, lalu Stok Masuk.',
        ],
      },
      {
        title: 'Temukan bahan dan cek sisa stok',
        steps: [
          'Cari nama bahan atau gunakan filter kategori dan status.',
          'Periksa jumlah Sisa / batas aman, Harga beli, dan Status.',
          'Tekan ikon mata untuk membuka Detail bahan baku. Periksa tanggal masuk, sisa, batas simpan, dan status di Batch stok (FIFO).',
        ],
      },
      {
        title: 'Ubah informasi atau harga bahan',
        steps: [
          'Pada Daftar bahan baku, pilih ikon pensil Ubah.',
          'Perbarui data yang diperlukan, misalnya harga beli per satuan, batas aman, masa simpan, atau pemasok.',
          'Jika satuan terkunci karena bahan punya stok atau digunakan dalam resep, lanjutkan dengan satuan yang ditampilkan.',
          'Pilih Simpan bahan.',
        ],
      },
      {
        title: 'Nonaktifkan bahan yang tidak dipakai',
        steps: [
          'Buka Detail bahan baku melalui ikon mata.',
          'Pilih Nonaktifkan bahan dan konfirmasi tindakan.',
          'Gunakan filter Nonaktif untuk mencari bahan tersebut. Riwayat pergerakan stoknya tetap tersedia.',
        ],
      },
    ],
  },
  {
    title: 'Pengguna',
    path: '/pengguna',
    guides: [
      {
        title: 'Buat akun staf',
        steps: [
          'Sebagai Pemilik Usaha, buka Pengguna dan pilih Tambah Akun Karyawan.',
          'Isi Nama lengkap dan Nama pengguna yang unik. Email bersifat opsional.',
          'Isi Kata sandi awal minimal delapan karakter dan ulangi di Konfirmasi kata sandi awal. Gunakan ikon mata untuk memeriksa pengetikan bila perlu.',
          'Ketuk Simpan, lalu sampaikan nama pengguna dan kata sandi awal kepada staf secara pribadi.',
        ],
      },
      {
        title: 'Edit akun atau atur ulang kata sandi',
        keywords: 'reset password lupa',
        steps: [
          'Cari akun dengan nama atau gunakan filter Peran dan Status. Pilih ikon pensil pada akun yang ingin diubah.',
          'Ubah Nama lengkap atau Email bila diperlukan. Nama pengguna hanya bisa dibaca.',
          'Untuk mengganti atau mengatur ulang sandi, isi Kata sandi baru dan Konfirmasi kata sandi baru. Kosongkan keduanya jika hanya mengubah profil.',
          'Ketuk Simpan. Jika mengubah sandi akun yang sedang kamu pakai, masuk kembali dengan sandi baru.',
        ],
      },
      {
        title: 'Aktifkan atau nonaktifkan akun staf',
        steps: [
          'Buka Edit akun pengguna lewat ikon pensil pada daftar akun.',
          'Lihat Peran dan Status di Ringkasan. Pilih Nonaktifkan akun atau Aktifkan akun, lalu pilih Konfirmasi.',
          'Untuk mencari akun yang sudah dinonaktifkan, atur filter Status ke Nonaktif.',
        ],
        note: 'Akun Pemilik Usaha yang aktif dilindungi dari penonaktifan.',
      },
    ],
  },
  {
    title: 'Akun & akses',
    guides: [
      {
        title: 'Masuk ke aplikasi',
        keywords: 'login',
        steps: [
          'Di halaman Masuk, isi Nama pengguna dan Kata sandi akunmu.',
          'Jika memakai perangkat pribadi, kamu bisa mencentang Ingat saya.',
          'Tekan Masuk untuk membuka Beranda.',
        ],
      },
      {
        title: 'Minta akun atau pulihkan kata sandi',
        keywords: 'lupa password reset login',
        steps: [
          'Pada halaman Masuk, pilih Bantuan masuk.',
          'Untuk staf, minta pemilik usaha membuatkan akun atau mengatur ulang kata sandi melalui menu Pengguna.',
          'Untuk Pemilik Usaha yang kehilangan akses, hubungi administrator sistem untuk pemulihan akun.',
        ],
      },
      {
        title: 'Keluar dari aplikasi',
        keywords: 'logout',
        steps: [
          'Buka sidebar. Di HP, gunakan tombol menu di bagian atas.',
          'Tekan ikon Keluar di sebelah profil.',
          'Pilih Keluar pada konfirmasi. Untuk melanjutkan sesi, pilih Batal.',
        ],
      },
    ],
  },
]
