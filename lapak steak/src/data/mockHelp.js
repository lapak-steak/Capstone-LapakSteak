export const guides = [
  {
    title: 'Buat pesanan',
    menu: 'Kasir',
    path: '/kasir',
    description: 'Masukkan pesanan makan di tempat atau bungkus.',
    steps: [
      'Pilih Makan di tempat atau Bungkus.',
      'Pilih menu, ketuk pilihan saus dan karbo bila ada, lalu tekan Tambah.',
      'Periksa jumlah pesanan dan tambahkan catatan bila perlu.',
      'Tekan Simpan Pesanan.',
    ],
  },
  {
    title: 'Catat perubahan stok',
    menu: 'Catat stok',
    path: '/catat-stok',
    description: 'Catat bahan yang diterima, dipakai, atau rusak.',
    steps: [
      'Pilih Stok Masuk, Stok Terpakai, atau Bahan Rusak.',
      'Pilih bahan dan isi jumlah sesuai satuan yang tertera.',
      'Periksa tanggal stok. Batas simpan dihitung dari masa simpan bahan jika tidak diisi.',
      'Tekan Simpan catatan.',
    ],
  },
  {
    title: 'Catat stok dari struk',
    menu: 'Catat stok',
    path: '/catat-stok',
    description: 'Gunakan foto struk untuk mengisi bahan dan jumlah.',
    steps: [
      'Tekan Scan struk dengan ikon kamera, lalu pilih foto JPG, PNG, atau WebP maksimal 5 MB.',
      'Tekan Baca struk dan tunggu hasilnya.',
      'Cocokkan nama, jumlah, dan satuan dengan struk. Koreksi atau tambah bahan jika perlu.',
      'Tekan Simpan stok masuk setelah semua baris benar.',
    ],
  },
  {
    title: 'Cek batas simpan bahan',
    menu: 'Pantau Usia Simpan',
    path: '/fifo',
    description: 'Temukan bahan yang perlu dipakai lebih dulu atau dibuang.',
    steps: [
      'Pilih Mendekati Batas untuk melihat bahan yang batas simpannya hampir habis.',
      'Jika bahan masih layak, utamakan batch yang masuk lebih dulu. Gunakan tombol Pakai bila tersedia.',
      'Untuk batch kedaluwarsa, pilih Catat terbuang lalu konfirmasi.',
    ],
  },
  {
    title: 'Lihat bahan yang perlu dibeli',
    menu: 'Prediksi Belanja',
    path: '/rencana-belanja',
    description: 'Cek hasil prediksi terjadwal dan jumlah bahan yang disarankan.',
    steps: [
      'Buka Prediksi Belanja untuk melihat hasil dan jadwal berikutnya.',
      'Lihat kolom Saran Beli untuk mengetahui bahan dan jumlah yang disarankan.',
      'Setelah bahan diterima, buka Catat stok dan pilih Stok Masuk.',
    ],
  },
  {
    title: 'Pahami alasan saran belanja',
    menu: 'Rekap XAI',
    path: '/asisten-ai',
    description: 'Lihat bagaimana pemakaian dan sisa stok memengaruhi saran beli.',
    steps: [
      'Pilih bahan yang ingin diperiksa.',
      'Bandingkan perkiraan pemakaian dengan stok saat prediksi dihitung.',
      'Buka Lihat alasan lengkap bila perlu.',
    ],
  },
  {
    title: 'Buat akun karyawan',
    menu: 'Pengguna',
    path: '/pengguna',
    description: 'Pemilik usaha membuat akun sebelum karyawan bisa masuk.',
    steps: [
      'Masuk dengan akun Pemilik Usaha, lalu pilih Tambah Akun Karyawan.',
      'Isi nama lengkap, nama pengguna, dan kata sandi awal. Email bersifat opsional.',
      'Simpan akun, lalu berikan nama pengguna dan kata sandi awal kepada karyawan melalui cara yang aman.',
    ],
  },
  {
    title: 'Lihat laporan stok',
    menu: 'Catat stok',
    path: '/catat-stok',
    description: 'Cari catatan stok berdasarkan tanggal, nama bahan, atau jenis.',
    steps: [
      'Di Riwayat dan laporan stok, pilih tanggal awal dan akhir.',
      'Cari nama bahan atau ketuk filter jenis mutasi.',
      'Tekan Unduh Excel jika ingin membuka rincian di Excel.',
    ],
  },
]
