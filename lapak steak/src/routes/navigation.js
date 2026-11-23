import { ArrowDownUp, BookOpen, Box, CalendarClock, ChartNoAxesColumn, ConciergeBell, House, ShoppingCart, Sparkles, Users, Wallet } from 'lucide-react'

export const navigation = [
  ['', [['/', 'Beranda', House]]],
  ['Kegiatan harian', [['/kasir', 'Kasir', ConciergeBell], ['/bahan-baku', 'Bahan baku', Box], ['/catat-stok', 'Catat stok', ArrowDownUp], ['/fifo', 'Pantau Usia Simpan', CalendarClock]]],
  ['Laporan', [['/rencana-belanja', 'Prediksi Belanja', ShoppingCart], ['/laporan-stok', 'Laporan stok', ChartNoAxesColumn], ['/keuangan', 'Keuangan', Wallet], ['/asisten-ai', 'Rekap XAI', Sparkles]]],
  ['Pengaturan', [['/pengguna', 'Pengguna', Users], ['/bantuan', 'Bantuan', BookOpen]]],
]
