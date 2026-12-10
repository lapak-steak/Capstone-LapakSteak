import { Navigate, Route, Routes } from 'react-router-dom'
import { DemoProvider } from './context/DemoProvider'
import MainLayout from './components/layout/MainLayout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Kasir from './pages/Kasir'
import MenuKasir from './pages/MenuKasir'
import { BahanEditor } from './pages/BahanBaku'
import CatatStok, { StokEditor } from './pages/CatatStok'
import PrediksiBelanja from './pages/PrediksiBelanja'
import StokBahanBaku from './pages/StokBahanBaku'
import Keuangan, { KeuanganEditor } from './pages/Keuangan'
import AsistenAI from './pages/AsistenAI'
import AnalitikDS from './pages/AnalitikDS'
import Pengguna, { PenggunaEditor } from './pages/Pengguna'
import Bantuan from './pages/Bantuan'
import MonitoringFifo from './pages/MonitoringFifo'

export default function App() {
  return <DemoProvider><Routes>
    <Route path="/login" element={<Login />} />
    <Route element={<MainLayout />}>
      <Route index element={<Dashboard />} />
      <Route path="kasir" element={<Kasir />} />
      <Route path="kasir/menu" element={<MenuKasir />} />
      <Route path="bahan-baku" element={<StokBahanBaku />} />
      <Route path="bahan-baku/baru" element={<BahanEditor create />} />
      <Route path="bahan-baku/:id/:mode?" element={<BahanEditor />} />
      <Route path="catat-stok" element={<CatatStok />} />
      <Route path="catat-stok/baru/:type" element={<StokEditor create />} />
      <Route path="catat-stok/:id/:mode?" element={<StokEditor />} />
      <Route path="fifo" element={<MonitoringFifo />} />
      <Route path="rencana-belanja" element={<PrediksiBelanja />} />
      <Route path="rencana-belanja/*" element={<Navigate to="/rencana-belanja" replace />} />
      <Route path="prediksi-belanja" element={<Navigate to="/rencana-belanja" replace />} />
      <Route path="laporan-stok" element={<Navigate to="/catat-stok" replace />} />
      <Route path="keuangan" element={<Keuangan />} />
      <Route path="keuangan/baru" element={<KeuanganEditor create />} />
      <Route path="keuangan/pemasukan/baru" element={<KeuanganEditor key="income-create" type="income" create />} />
      <Route path="keuangan/pemasukan/:id/:mode?" element={<KeuanganEditor key="income-detail" type="income" />} />
      <Route path="keuangan/:id/:mode?" element={<KeuanganEditor />} />
      <Route path="asisten-ai" element={<AsistenAI />} />
      <Route path="analitik-ds" element={<AnalitikDS />} />
      <Route path="pengguna" element={<Pengguna />} />
      <Route path="pengguna/baru" element={<PenggunaEditor create />} />
      <Route path="pengguna/:id" element={<Navigate to="edit" replace />} />
      <Route path="pengguna/:id/edit" element={<PenggunaEditor />} />
      <Route path="bantuan" element={<Bantuan />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></DemoProvider>
}
