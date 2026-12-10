import { ArrowDownUp, BookOpen, Box, CalendarClock, ChartNoAxesCombined, ConciergeBell, House, ShoppingCart, Sparkles, Users, Wallet } from 'lucide-react'

export const navigation = [
  ['', [['/', 'Beranda', House]]],
  ['Kegiatan harian', [['/kasir', 'Kasir', ConciergeBell], ['/catat-stok', 'Catat stok', ArrowDownUp], ['/fifo', 'Pantau Usia Simpan', CalendarClock]]],
  ['Laporan', [['/rencana-belanja', 'Prediksi Belanja', ShoppingCart], ['/keuangan', 'Keuangan', Wallet], ['/asisten-ai', 'Rekap XAI', Sparkles], ['/analitik-ds', 'Analitik DS', ChartNoAxesCombined]]],
  ['Pengaturan', [['/bahan-baku', 'Daftar Bahan & Harga', Box], ['/pengguna', 'Pengguna', Users], ['/bantuan', 'Bantuan', BookOpen]]],
]
