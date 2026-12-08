import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Heading } from '../components/ui/Screen'
import { useDemo } from '../context/DemoContext.js'
import { OWNER } from '../services/access'
import BahanBaku from './BahanBaku'

export default function StokBahanBaku() {
  const { session } = useDemo()
  return <>
    <Heading title="Daftar Bahan & Harga" subtitle={<>Catat belanja harian lewat <Link className="link" to="/catat-stok">Catat Stok</Link>.</>}>
      {session.role === OWNER && <Link to="/bahan-baku/baru" className="button primary"><Plus size={18} aria-hidden="true" />Tambah bahan</Link>}
    </Heading>
    <BahanBaku embedded />
  </>
}
