import { Pencil, Eye, ArrowLeft } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import DataTable from '../components/ui/DataTable'
import RecordEditor from '../components/ui/RecordEditor'
import Confirm from '../components/ui/Confirm'
import { useApiQuery, useRequestKey } from '../hooks/useApiQuery'
import { apiError, disableIngredient, getIngredient, saveIngredient } from '../services/inventoryService'
import ApiStatus from '../components/ui/ApiStatus'
import { OWNER } from '../services/access'
import { contains, money, number } from '../utils/format'

const back = '/bahan-baku'
const fields = [
  { key: 'name', label: 'Nama bahan baku', required: true, minLength: 2, maxLength: 100, wide: true },
  { key: 'category', label: 'Kategori', maxLength: 50 },
  { key: 'unit', label: 'Satuan', required: true, maxLength: 20, pattern: '[a-zA-Z0-9._\\-]+', placeholder: 'Pilih atau ketik satuan', suggestions: ['kg', 'ons', 'gram', 'liter', 'ml', 'pcs', 'buah', 'butir', 'pack', 'botol'] },
  { key: 'stock', label: 'Stok saat ini', required: true, type: 'number', min: 0, step: 'any', initial: 0, display: (value, row) => number(value) + ' ' + row.unit },
  { key: 'minimum', label: 'Batas aman (sesuai satuan)', required: true, type: 'number', min: 0, max: 9999999, step: 'any', initial: 0, display: (value, row) => number(value) + ' ' + row.unit },
  { key: 'shelf_life_days', label: 'Masa simpan (hari)', required: true, type: 'number', min: 1, max: 3650, step: 1, display: value => value ? value + ' hari' : 'Belum diisi' },
  { key: 'location', label: 'Disimpan di', maxLength: 50, suggestions: ['Freezer', 'Chiller', 'Gudang', 'Dapur'] },
  { key: 'price', label: 'Harga beli per satuan (Rp)', type: 'number', min: 0, max: 9999999999, step: '0.01', display: value => value == null ? '—' : money(value) },
  { key: 'supplier', label: 'Pemasok / sumber', maxLength: 100, wide: true },
]
const status = row => !row.active ? 'Nonaktif' : row.stock < row.minimum ? 'Menipis' : 'Aman'
const statusBadge = row => <Badge tone={{ Aman: 'green', Menipis: 'danger', Nonaktif: 'neutral' }[status(row)]}>{status(row)}</Badge>
const statusOptions = [
  { id: '', name: 'Semua Status' }, { id: 'aktif', name: 'Aktif' }, { id: 'aman', name: 'Aman' },
  { id: 'menipis', name: 'Menipis' }, { id: 'nonaktif', name: 'Nonaktif' },
]

export default function BahanBaku({ embedded = false }) {
  const { ingredients, session } = useDemo()
  const owner = session.role === OWNER
  const [filters, setFilters] = useState({ search: '', category: 'Semua Kategori' })
  const [params, setParams] = useSearchParams()
  const [page, setPage] = useState(1)
  const change = key => ({ value: filters[key], onChange: event => { setFilters({ ...filters, [key]: event.target.value }); setPage(1) } })
  const statusFilter = statusOptions.find(option => option.id === params.get('status'))?.id ?? ''
  function changeStatus(event) {
    const next = new URLSearchParams(params)
    const value = event.target.value
    if (value) next.set('status', value)
    else next.delete('status')
    setPage(1)
    setParams(next, { replace: true })
  }
  const inventory = ingredients.value
  if (!inventory) return <ApiStatus {...ingredients} label="Memuat bahan baku…" />
  const rows = inventory.filter(row => {
    if (!contains(filters.search, row.name, row.supplier)) return false
    if (filters.category !== 'Semua Kategori' && filters.category !== row.category) return false
    return !statusFilter || (statusFilter === 'aktif' ? row.active : status(row).toLowerCase() === statusFilter)
  })
  const max = Math.max(1, Math.ceil(rows.length / 6))
  const current = Math.min(page, max)
  return <>
    {!embedded && <Heading title="Bahan baku">{owner && <Link to="baru" className="button primary min-w-40">Tambah bahan</Link>}</Heading>}
    <Panel className="toolbar"><Input type="search" aria-label="Cari bahan" placeholder="Cari nama bahan..." {...change('search')} /><Input aria-label="Kategori" options={['Semua Kategori', ...new Set(inventory.map(row => row.category).filter(Boolean))]} {...change('category')} /><Input aria-label="Status" options={statusOptions} value={statusFilter} onChange={changeStatus} /></Panel>
    <Panel title="Daftar bahan baku"><DataTable rows={rows.slice((current - 1) * 6, current * 6)} columns={[
      ['Nama bahan', row => <strong>{row.name}</strong>],
      ['Sisa / batas aman', row => <><strong className={status(row) === 'Aman' ? 'green' : 'danger'}>{number(row.stock)} {row.unit}</strong><small>Batas {row.minimum} {row.unit}</small></>],
      ...(owner ? [['Harga beli', row => row.price == null ? '—' : money(row.price) + ' /' + row.unit]] : []),
      ['Status', statusBadge],
      ...(owner ? [['Pilihan', row => <span className="actions table-record-actions">
        <Link className="button table-action-icon table-action-edit" to={row.id + '/edit'} aria-label={'Ubah ' + row.name} title="Ubah"><Pencil size={16} aria-hidden="true" /></Link>
        <Link className="button table-action-icon table-action-detail" to={row.id} aria-label={'Detail ' + row.name} title="Detail"><Eye size={16} aria-hidden="true" /></Link>
      </span>]] : []),
    ]} /><div className="heading mt-3"><small>{rows.length ? 'Menampilkan ' + ((current - 1) * 6 + 1) + '–' + Math.min(current * 6, rows.length) + ' dari ' + rows.length + ' bahan' : '0 bahan'}</small><div className="actions"><Button variant="secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>Sebelumnya</Button><Badge>{current}</Badge><Button variant="secondary" disabled={current === max} onClick={() => setPage(current + 1)}>Berikutnya</Button></div></div></Panel>
  </>
}

export function BahanEditor({ create = false }) {
  const { id, mode } = useParams()
  const navigate = useNavigate()
  const { notify, reloadStock } = useDemo()
  const load = useCallback(signal => getIngredient(id, signal), [id])
  const detail = useApiQuery(create ? null : load)
  const requestKey = useRequestKey()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const record = detail.value

  if (!create && detail.status === 404) return <Panel title="Bahan tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  if (!create && !record) return <ApiStatus {...detail} label="Memuat detail bahan…" />

  const edit = mode === 'edit' || create
  async function submit(values) {
    try {
      await saveIngredient(values, id, requestKey)
      reloadStock()
      notify('Bahan baku disimpan.')
      navigate(back)
    } catch (error) {
      notify(apiError(error), true)
    }
  }

  async function deactivate() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      await disableIngredient(id)
      reloadStock()
      setConfirm(false)
      notify('Bahan baku dinonaktifkan.')
      navigate(back)
    } catch (error) {
      notify(apiError(error), true)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <><RecordEditor key={id + mode} title={create ? 'Tambah bahan baku' : edit ? 'Edit bahan baku' : 'Detail bahan baku'} section="Informasi bahan baku" back={back}
    fields={edit ? fields.filter(field => field.key !== 'stock') : fields} record={record} onSave={edit ? submit : undefined} summary={!edit && statusBadge(record)} submitLabel="Simpan bahan">
    <div className="actions mt-5"><Link className="button secondary" to={back + '/' + id + '/edit'}><Pencil size={16} aria-hidden="true" />Ubah</Link>
      {record?.active && <Button variant="danger-button" onClick={() => setConfirm(true)}>Nonaktifkan bahan</Button>}
    </div>
  </RecordEditor>{confirm && <Confirm title="Nonaktifkan bahan baku" busy={busy} onClose={() => setConfirm(false)} onConfirm={deactivate}>{record.name}. Riwayat pergerakan stok tetap tersedia.</Confirm>}</>
}
