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
import { apiError, disableIngredient, expiryTime, getIngredient, recordedTime, saveIngredient } from '../services/inventoryService'
import { listMenus } from '../services/orderService'
import ApiStatus from '../components/ui/ApiStatus'
import { contains, money, number } from '../utils/format'

const back = '/bahan-baku'
const newCategoryOption = 'new'
const categoryPrefix = 'category:'
const categoryNames = (inventory, current = '') => [...new Set([...inventory.map(row => row.category), current].filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, 'id'))
const fields = [
  { key: 'name', label: 'Nama bahan baku', required: true, minLength: 2, maxLength: 100, wide: true },
  { key: 'category', label: 'Kategori', maxLength: 50 },
  { key: 'unit', label: 'Satuan', required: true, maxLength: 20, pattern: '[a-zA-Z0-9._\\-]+', placeholder: 'Pilih atau ketik satuan', suggestions: ['kg', 'ons', 'gram', 'liter', 'ml', 'pcs', 'buah', 'butir', 'pack', 'botol'] },
  { key: 'stock', label: 'Stok layak pakai', required: true, type: 'number', min: 0, step: 'any', initial: 0, display: (value, row) => number(value) + ' ' + row.unit },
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
  const { ingredients } = useDemo()
  const [filters, setFilters] = useState({ search: '', category: 'Semua Kategori' })
  const [params, setParams] = useSearchParams()
  const change = key => ({ value: filters[key], onChange: event => setFilters({ ...filters, [key]: event.target.value }) })
  const statusFilter = statusOptions.find(option => option.id === params.get('status'))?.id ?? ''
  function changeStatus(event) {
    const next = new URLSearchParams(params)
    const value = event.target.value
    if (value) next.set('status', value)
    else next.delete('status')
    setParams(next, { replace: true })
  }
  const inventory = ingredients.value
  if (!inventory) return <ApiStatus {...ingredients} label="Memuat bahan baku…" />
  const rows = inventory.filter(row => {
    if (!contains(filters.search, row.name, row.supplier)) return false
    if (filters.category !== 'Semua Kategori' && filters.category !== row.category) return false
    return !statusFilter || (statusFilter === 'aktif' ? row.active : status(row).toLowerCase() === statusFilter)
  })
  return <>
    {!embedded && <Heading title="Bahan baku"><Link to="baru" className="button primary min-w-40">Tambah bahan</Link></Heading>}
    <Panel className="toolbar ingredient-filters"><Input type="search" aria-label="Cari bahan" placeholder="Cari nama bahan..." {...change('search')} /><Input aria-label="Kategori" options={['Semua Kategori', ...categoryNames(inventory)]} {...change('category')} /><Input aria-label="Status" options={statusOptions} value={statusFilter} onChange={changeStatus} /></Panel>
    <Panel><DataTable title="Daftar bahan baku"
      resetKey={JSON.stringify([filters.search, filters.category, statusFilter])} rows={rows} columns={[
      ['Nama bahan', row => <strong>{row.name}</strong>],
      ['Sisa / batas aman', row => <><strong className={status(row) === 'Aman' ? 'green' : 'danger'}>{number(row.stock)} {row.unit}</strong><small>Batas {number(row.minimum)} {row.unit}</small></>],
      ['Harga beli', row => row.price == null ? '—' : money(row.price) + ' /' + row.unit],
      ['Status', statusBadge],
      ['Pilihan', row => <span className="actions table-record-actions">
        <Link className="button table-action-icon table-action-edit" to={row.id + '/edit'} aria-label={'Ubah ' + row.name} title="Ubah"><Pencil size={16} aria-hidden="true" /></Link>
        <Link className="button table-action-icon table-action-detail" to={row.id} aria-label={'Detail ' + row.name} title="Detail"><Eye size={16} aria-hidden="true" /></Link>
      </span>],
    ]} /></Panel>
  </>
}

export function BahanEditor({ create = false }) {
  const { id, mode } = useParams()
  return <IngredientEditor key={id + '/' + mode} create={create} id={id} mode={mode} />
}

function IngredientEditor({ create, id, mode }) {
  const navigate = useNavigate()
  const { ingredients, notify, reloadStock } = useDemo()
  const load = useCallback(signal => getIngredient(id, signal), [id])
  const detail = useApiQuery(create ? null : load)
  const requestKey = useRequestKey()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [categoryChoice, setCategoryChoice] = useState(null)
  const lock = useRef(false)
  const record = detail.value
  const edit = mode === 'edit' || create
  const hasStock = record && (record.stock > 0 || record.activeBatches.length > 0)
  const menus = useApiQuery(!create && edit && record && record.baseUnitLocked == null && !hasStock ? listMenus : null)
  const unitLockReason = record?.baseUnitLocked === true ? 'Satuan dikunci karena bahan sudah digunakan pada stok atau resep.'
    : record?.baseUnitLocked === false ? ''
    : hasStock ? 'Satuan dikunci karena bahan masih memiliki stok.'
    : menus.value?.some(menu => menu.recipes.some(recipe => recipe.ingredient_id === id)) ? 'Satuan dikunci karena bahan dipakai dalam resep menu.'
    : menus.error ? 'Satuan dikunci sementara karena resep gagal diperiksa.'
    : !menus.value ? 'Memeriksa apakah bahan dipakai dalam resep menu…' : ''
  const unitLocked = Boolean(!create && edit && unitLockReason)

  if (!create && detail.status === 404) return <Panel title="Bahan tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  if (!create && !record) return <ApiStatus {...detail} label="Memuat detail bahan…" />

  const detailFields = record?.expiredStock == null ? fields : [
    ...fields,
    { key: 'expiredStock', label: 'Stok kedaluwarsa', display: (value, row) => number(value) + ' ' + row.unit },
  ]
  const categories = categoryNames(ingredients.value ?? [], record?.category)
  const category = categoryChoice ?? (record?.category ? categoryPrefix + record.category : '')
  const categoryOptions = [
    { id: '', name: 'Pilih kategori (opsional)' },
    ...categories.map(name => ({ id: categoryPrefix + name, name })),
    { id: newCategoryOption, name: '+ Tambah kategori baru' },
  ]
  const editFields = fields.filter(field => field.key !== 'stock').flatMap(field => {
    if (field.key === 'unit' && unitLocked) {
      return [{ ...field, disabled: true, suggestions: undefined, hint: unitLockReason }]
    }
    if (field.key !== 'category') return [field]
    const select = { key: field.key, label: field.label, options: categoryOptions, value: category, onChange: event => setCategoryChoice(event.target.value) }
    return category === newCategoryOption
      ? [select, { key: 'newCategory', label: 'Nama kategori baru', required: true, maxLength: 50 }]
      : [select]
  })

  async function submit(values) {
    const selected = values.category === newCategoryOption ? values.newCategory.trim() : values.category.slice(categoryPrefix.length)
    if (values.category === newCategoryOption && !selected) return notify('Isi nama kategori baru.', true)
    const categoryName = values.category === newCategoryOption
      ? categories.find(name => name.toLocaleLowerCase('id') === selected.toLocaleLowerCase('id')) ?? selected : selected
    try {
      await saveIngredient({ ...values, category: categoryName, unit: unitLocked ? record.unit : values.unit }, id, requestKey)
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

  return <><RecordEditor title={create ? 'Tambah bahan baku' : edit ? 'Edit bahan baku' : 'Detail bahan baku'} section="Informasi bahan baku" back={back}
    fields={edit ? editFields : detailFields} record={record} onSave={edit ? submit : undefined} summary={!edit && statusBadge(record)} submitLabel="Simpan bahan">
    <div className="actions mt-5"><Link className="button secondary" to={back + '/' + id + '/edit'}><Pencil size={16} aria-hidden="true" />Ubah</Link>
      {record?.active && <Button variant="danger-button" onClick={() => setConfirm(true)}>Nonaktifkan bahan</Button>}
    </div>
  </RecordEditor>
  {!edit && <Panel className="mx-auto w-full max-w-[960px]">
    <DataTable title="Batch stok (FIFO)" rows={record.activeBatches} empty="Belum ada batch dengan sisa stok." columns={[
      ['Tanggal masuk', row => recordedTime(row.receivedAt)],
      ['Sisa stok', row => `${number(row.remaining)} ${row.unit}`],
      ['Batas simpan', row => expiryTime(row.expiryAt)],
      ['Status', row => <Badge tone={row.status.tone === 'orange' ? 'warning' : row.status.tone}>{row.status.label}</Badge>],
    ]} />
  </Panel>}
  {confirm && <Confirm title="Nonaktifkan bahan baku" busy={busy} onClose={() => setConfirm(false)} onConfirm={deactivate}>{record.name}. Riwayat pergerakan stok tetap tersedia.</Confirm>}</>
}
