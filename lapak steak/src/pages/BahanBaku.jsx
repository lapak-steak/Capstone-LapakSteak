import { Pencil, Eye, ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import DataTable from '../components/ui/DataTable'
import StatCard from '../components/ui/StatCard'
import RecordEditor from '../components/ui/RecordEditor'
import Confirm from '../components/ui/Confirm'
import { useRecordRoute } from '../hooks/useRecordRoute'
import { saveRecord } from '../services/demoService'
import { OWNER } from '../services/access'
import { contains, money, number } from '../utils/format'

const back = '/bahan-baku'
const fields = [
  { key: 'name', label: 'Nama bahan baku', required: true, maxLength: 120, wide: true },
  { key: 'category', label: 'Kategori', required: true, maxLength: 80 },
  { key: 'unit', label: 'Satuan', required: true, maxLength: 20, placeholder: 'Pilih atau ketik satuan', suggestions: ['kg', 'ons', 'gram', 'liter', 'ml', 'pcs', 'buah', 'butir', 'pack', 'botol'] },
  { key: 'stock', label: 'Stok saat ini', required: true, type: 'number', min: 0, step: 'any', initial: 0, display: (value, row) => number(value) + ' ' + row.unit },
  { key: 'minimum', label: 'Batas aman (sesuai satuan)', required: true, type: 'number', min: 0, step: 'any', display: (value, row) => number(value) + ' ' + row.unit },
  { key: 'shelf_life_days', label: 'Masa simpan (hari)', required: true, type: 'number', min: 1, step: 1, display: value => value ? value + ' hari' : 'Belum diisi' },
  { key: 'location', label: 'Disimpan di', required: true, options: [{ id: '', name: 'Pilih lokasi' }, 'Freezer', 'Chiller', 'Gudang', 'Dapur'] },
  { key: 'price', label: 'Harga beli per satuan (Rp)', required: true, currency: true, placeholder: 'Contoh: 25.000', display: money },
  { key: 'supplier', label: 'Pemasok / sumber', maxLength: 120, wide: true },
]
const status = row => !row.active ? 'Nonaktif' : row.stock < row.minimum ? 'Menipis' : 'Aman'
const statusBadge = row => <Badge tone={{ Aman: 'green', Menipis: 'danger', Nonaktif: 'neutral' }[status(row)]}>{status(row)}</Badge>

export default function BahanBaku() {
  const { data, session } = useDemo()
  const owner = session.role === OWNER
  const [filters, setFilters] = useState({ search: '', category: 'Semua Kategori', status: 'Semua Status' })
  const [page, setPage] = useState(1)
  const change = key => ({ value: filters[key], onChange: event => { setFilters({ ...filters, [key]: event.target.value }); setPage(1) } })
  const rows = data.inventory.filter(row => contains(filters.search, row.name, row.supplier) && (filters.category === 'Semua Kategori' || filters.category === row.category) && (filters.status === 'Semua Status' || filters.status === status(row)))
  const max = Math.max(1, Math.ceil(rows.length / 6))
  const current = Math.min(page, max)
  return <>
    <Heading title="Bahan baku">{owner && <Link to="baru" className="button primary min-w-40">Tambah bahan</Link>}</Heading>
    <div className="grid gap-4 sm:grid-cols-3"><StatCard label="Jumlah bahan" value={data.inventory.length} /><StatCard label="Stok Aman" value={data.inventory.filter(row => status(row) === 'Aman').length} tone="green" /><StatCard label="Stok menipis" value={data.inventory.filter(row => status(row) === 'Menipis').length} tone="danger" /></div>
    <Panel className="toolbar"><Input type="search" aria-label="Cari bahan" placeholder="Cari nama bahan..." {...change('search')} /><Input aria-label="Kategori" options={['Semua Kategori', ...new Set(data.inventory.map(row => row.category))]} {...change('category')} /><Input aria-label="Status" options={['Semua Status', 'Aman', 'Menipis', 'Nonaktif']} {...change('status')} /></Panel>
    <Panel title="Daftar bahan baku"><DataTable rows={rows.slice((current - 1) * 6, current * 6)} columns={[
      ['Nama bahan', row => <strong>{row.name}</strong>],
      ['Sisa / batas aman', row => <><strong className={status(row) === 'Aman' ? 'green' : 'danger'}>{number(row.stock)} {row.unit}</strong><small>Batas {row.minimum} {row.unit}</small></>],
      ...(owner ? [['Harga beli', row => money(row.price) + ' /' + row.unit]] : []),
      ['Status', statusBadge],
      ...(owner ? [['Pilihan', row => <span className="actions"><Link className="button secondary compact" to={row.id + '/edit'}><Pencil size={16} aria-hidden="true" />Ubah</Link><Link className="button secondary compact" to={row.id}><Eye size={16} aria-hidden="true" />Detail</Link></span>]] : []),
    ]} /><div className="heading mt-3"><small>{rows.length ? 'Menampilkan ' + ((current - 1) * 6 + 1) + '–' + Math.min(current * 6, rows.length) + ' dari ' + rows.length + ' bahan' : '0 bahan'}</small><div className="actions"><Button variant="secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>Sebelumnya</Button><Badge>{current}</Badge><Button variant="secondary" disabled={current === max} onClick={() => setPage(current + 1)}>Berikutnya</Button></div></div></Panel>
  </>
}

export function BahanEditor({ create = false }) {
  const { id, mode, record, save, close, notify, data } = useRecordRoute('inventory', back)
  const [confirm, setConfirm] = useState(false)
  if (!create && !record) return <Panel title="Bahan tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  const edit = mode === 'edit' || create
  function submit(values) {
    values.name = values.name.trim()
    values.category = values.category.trim()
    values.unit = values.unit.trim()
    if (!values.name || !values.category || !values.unit) return notify('Nama, kategori, dan satuan wajib diisi.', true)
    if (data.inventory.some(row => row.id !== id && row.name.toLowerCase() === values.name.toLowerCase())) return notify('Nama bahan sudah digunakan.', true)
    const { stock, minimum, price } = values
    const shelfLife = Number(values.shelf_life_days)
    if (!Number.isSafeInteger(shelfLife) || shelfLife < 1) return notify('Masa simpan minimal 1 hari.', true)
    const amount = Number(price.replace(/\./g, ''))
    if (!Number.isSafeInteger(amount)) return notify('Harga beli terlalu besar.', true)
    save(() => saveRecord('inventory', { ...values, stock: Number(stock), minimum: Number(minimum), price: amount, shelf_life_days: shelfLife, active: record?.active ?? true }, id), 'Bahan baku disimpan.')
  }
  return <><RecordEditor key={id + mode} title={create ? 'Tambah bahan baku' : edit ? 'Edit bahan baku' : 'Detail bahan baku'} section="Informasi bahan baku" back={back} fields={edit && record ? fields.filter(field => field.key !== 'stock') : fields} record={record} onSave={edit ? values => submit({ stock: record?.stock, ...values }) : undefined} summary={!edit && record && statusBadge(record)} submitLabel="Simpan bahan">
    <div className="actions mt-5"><Link className="button secondary" to={back + '/' + id + '/edit'}><Pencil size={16} aria-hidden="true" />Ubah</Link><Button variant="danger-button" onClick={() => setConfirm(true)}>{record?.active ? 'Nonaktifkan bahan' : 'Aktifkan bahan'}</Button></div>
  </RecordEditor>{confirm && <Confirm title={record.active ? 'Nonaktifkan bahan baku' : 'Aktifkan bahan baku'} onClose={() => setConfirm(false)} onConfirm={() => save(() => saveRecord('inventory', { ...record, active: !record.active }), 'Status bahan diperbarui.')}>{record.name}. Riwayat pergerakan stok tetap tersedia.</Confirm>}</>
}
