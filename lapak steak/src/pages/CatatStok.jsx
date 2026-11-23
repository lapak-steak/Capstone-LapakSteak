import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { Camera, Minus, Plus, X, Eye, ArrowLeft, Pencil } from 'lucide-react'
import { useDemo } from '../context/DemoContext.js'
import { OWNER } from '../services/access'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import DataTable from '../components/ui/DataTable'
import Input from '../components/ui/Input'
import Period, { usePeriod } from '../components/ui/Period'
import RecordEditor from '../components/ui/RecordEditor'
import { useRecordRoute } from '../hooks/useRecordRoute'
import { dateOffset } from '../data/mockInventory'
import { saveMovement } from '../services/inventoryService'
import { contains, dateLabel, number } from '../utils/format'
import ScanStruk from './ScanStruk'
import Button from '../components/ui/Button'

const back = '/catat-stok'
const stockActions = [
  ['masuk', 'Stok Masuk', Plus, 'bg-[#007a56]'],
  ['pakai', 'Stok Terpakai', Minus, 'bg-[#b84300]'],
  ['buang', 'Bahan Rusak', X, 'bg-[#c31425]'],
]
const typeName = Object.fromEntries(stockActions)
const witaTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Makassar' })
const recordedTime = value => value ? witaTime.format(new Date(value)) + ' WITA' : '—'

export default function CatatStok() {
  const { data } = useDemo()
  const period = usePeriod(7)
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const rows = data.moves.filter(row => period.includes(row.date) && contains(query, row.name, row.note) && (!type || row.type === type)).sort((a, b) => b.date.localeCompare(a.date))
  return <>
    <Heading title="Catat stok">
      <div className="actions">
        {stockActions.map(([id, label, Icon, color]) => <Link className={`button text-white ${color}`} key={id} to={'baru/' + id}><Icon size={16} aria-hidden="true" />{label}</Link>)}
        <Button variant="secondary" onClick={() => setScanOpen(true)}><Camera size={18} aria-hidden="true" />Scan struk</Button>
      </div>
    </Heading>
    <Panel title="Riwayat stok">
      <div className="toolbar mb-4"><Input type="search" label="Cari bahan" placeholder="Nama bahan" value={query} onChange={event => setQuery(event.target.value)} /><Input label="Jenis catatan" options={[{ id: '', name: 'Semua jenis' }, ...stockActions.map(([id, name]) => ({ id, name }))]} value={type} onChange={event => setType(event.target.value)} /><Period period={period} /></div>
      <DataTable rows={rows} empty="Tidak ada catatan stok untuk filter ini." columns={[
      ['Tanggal stok', row => <>
        {dateLabel(row.date)}
        <small>{row.recordedAt ? 'Dicatat ' + recordedTime(row.recordedAt) : 'Jam pencatatan belum tersedia'}</small>
      </>], ['Bahan baku', row => row.name],
      ['Jenis', row => <Badge tone={row.type === 'masuk' ? 'green' : row.type === 'buang' ? 'danger' : 'orange'}>{typeName[row.type]}</Badge>],
      ['Jumlah', row => number(row.quantity) + ' ' + row.unit], ['Catatan', row => row.note || '—'],
      ['Dicatat oleh', row => row.recordedBy || '—'],
      ['Pilihan', row => <Link className="button secondary compact" to={row.id}><Eye size={16} aria-hidden="true" />Detail</Link>],
    ]} /></Panel>
    {scanOpen && <ScanStruk onClose={() => setScanOpen(false)} />}
  </>
}

export function StokEditor({ create = false }) {
  const { session } = useDemo()
  const { type } = useParams()
  const { state } = useLocation()
  const { record, id, mode, save, data } = useRecordRoute('moves', back)
  const active = data.inventory.filter(row => row.active)
  if (create ? !typeName[type] : !record) return <Panel title="Pencatatan tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  const edit = create || (mode === 'edit' && record.tracked)
  const movementType = type ?? record.type
  const suggestedItem = create && type === 'masuk' ? active.find(row => row.id === state?.itemId) : undefined
  const fields = [
    { key: 'itemId', label: 'Bahan baku', initial: suggestedItem?.id, options: [{ id: '', name: 'Pilih bahan' }, ...active.map(row => ({ id: row.id, name: row.name + ' · ' + number(row.stock) + ' ' + row.unit }))], required: true, display: (_, row) => row.name },
    { key: 'date', label: 'Tanggal stok', type: 'date', required: true, max: dateOffset(), initial: dateOffset(), display: dateLabel },
    ...(movementType === 'masuk' ? [{ key: 'useBy', label: 'Batas simpan (opsional)', type: 'date', display: value => value ? dateLabel(value) : 'Belum diketahui' }] : []),
    { key: 'quantity', label: 'Jumlah', type: 'number', step: 'any', min: .001, required: true, display: (value, row) => number(value) + ' ' + row.unit },
    { key: 'note', label: 'Catatan (opsional)', multiline: true, maxLength: 500 },
    ...(!edit ? [
      { key: 'recordedBy', label: 'Dicatat oleh' },
      { key: 'recordedAt', label: 'Waktu pencatatan', display: recordedTime },
    ] : []),
  ]
  return <RecordEditor compact={edit} title={create ? 'Catat ' + typeName[type].toLowerCase() : edit ? 'Koreksi catatan stok' : 'Detail catatan stok'} section={edit ? 'Isi catatan' : typeName[movementType]} back={back}
    fields={edit && !create ? fields.filter(field => field.key !== 'itemId') : fields} record={record}
    onSave={edit ? values => save(() => saveMovement({ ...values, itemId: values.itemId ?? record.itemId, type: type ?? record.type, quantity: Number(values.quantity) }, record), 'Pencatatan stok disimpan.') : undefined}
    submitLabel="Simpan catatan">
    {record?.allocations?.length > 0 && <p className="mt-4">Batch terpakai: {record.allocations.map(entry => entry.batchId.slice(0, 12) + ' (' + number(entry.quantity) + ' ' + record.unit + ')').join(', ')}</p>}
    {record?.tracked ? session.role === OWNER && <Link className="button secondary mt-4" to={back + '/' + id + '/edit'}><Pencil size={16} aria-hidden="true" />Koreksi catatan</Link> : <p className="mt-4">Riwayat lama tersimpan tanpa jejak batch.</p>}
  </RecordEditor>
}
