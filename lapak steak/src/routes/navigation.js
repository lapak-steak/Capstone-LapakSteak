import { ArrowDownUp, BookOpen, Box, CalendarClock, ConciergeBell, House, ShoppingCart, Sparkles, Users, Wallet } from 'lucide-react'

export const navigation = [
  ['', [['/', 'Beranda', House]]],
  ['Kegiatan harian', [['/kasir', 'Kasir', ConciergeBell], ['/catat-stok', 'Catat stok', ArrowDownUp], ['/fifo', 'Pantau Usia Simpan', CalendarClock]]],
  ['Laporan', [['/rencana-belanja', 'Prediksi Belanja', ShoppingCart], ['/keuangan', 'Keuangan', Wallet], ['/asisten-ai', 'Asisten AI', Sparkles]]],
  ['Pengaturan', [['/bahan-baku', 'Daftar Bahan & Harga', Box], ['/pengguna', 'Pengguna', Users], ['/bantuan', 'Bantuan', BookOpen]]],
]
