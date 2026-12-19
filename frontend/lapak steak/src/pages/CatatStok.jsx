import { useCallback, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Camera, Minus, Plus, X, ArrowLeft } from 'lucide-react'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel } from '../components/ui/Screen'
import RecordEditor from '../components/ui/RecordEditor'
import { useApiQuery, useRequestKey } from '../hooks/useApiQuery'
import ApiStatus from '../components/ui/ApiStatus'
import { apiError, dateOffset, getMovement, recordedTime, saveMovement } from '../services/inventoryService'
import { number } from '../utils/format'
import { validateOptionalDateInput } from '../utils/formValidation'
import ScanStruk from './ScanStruk'
import Button from '../components/ui/Button'
import LaporanStok from './LaporanStok'

const back = '/catat-stok'
const stockActions = [
  ['masuk', 'Stok Masuk', Plus, 'bg-[#007a56]'],
  ['pakai', 'Stok Terpakai', Minus, 'bg-[#b84300]'],
  ['buang', 'Bahan Rusak', X, 'bg-[#c31425]'],
]
const typeName = Object.fromEntries(stockActions)
const alternateUnits = { kg: 'g', liter: 'ml', l: 'ml' }
const expenseFormat = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 2 })
const mutationFields = { ingredient_id: 'itemId', qty: 'quantity', input_unit: 'inputUnit', expired_at: 'useBy', received_at: 'date', unit_cost: 'unitCost', notes: 'note' }

export default function CatatStok() {
  const { ingredients } = useDemo()
  const [scanOpen, setScanOpen] = useState(false)
  return <>
    <Heading title="Catat stok">
      <div className="actions">
        {stockActions.map(([id, label, Icon, color]) => <Link className={`button text-white ${color}`} key={id} to={'baru/' + id}><Icon size={16} aria-hidden="true" />{label}</Link>)}
        <Button variant="secondary" disabled={!ingredients.value?.some(row => row.active)} onClick={() => setScanOpen(true)}><Camera size={18} aria-hidden="true" />Scan struk</Button>
      </div>
    </Heading>
    <LaporanStok />
    {scanOpen && <ScanStruk onClose={() => setScanOpen(false)} />}
  </>
}

export function StokEditor({ create = false }) {
  const { key, state } = useLocation()
  return <StockRecord key={key} create={create} state={state} />
}

function StockRecord({ create, state }) {
  const { id, type } = useParams()
  const navigate = useNavigate()
  const { ingredients, notify, reloadStock } = useDemo()
  const date = state?.date
  const load = useCallback(signal => getMovement(id, date, signal), [id, date])
  const detail = useApiQuery(create ? null : load)
  const requestKey = useRequestKey()
  const [chosenItem, setChosenItem] = useState()
  const [chosenUnit, setChosenUnit] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unitCost, setUnitCost] = useState('')
  const [error, setError] = useState(null)

  if (!ingredients.value) return <ApiStatus {...ingredients} label="Memuat bahan baku…" />
  if (!create && detail.value === undefined) return <ApiStatus {...detail} label="Memuat catatan stok…" />
  if (create ? !Object.hasOwn(typeName, type) : !detail.value) {
    return <Panel title="Pencatatan tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  }

  const active = ingredients.value.filter(row => row.active)
  const record = detail.value
  const suggestedItem = active.find(row => row.id === state?.itemId)
  const itemId = chosenItem ?? suggestedItem?.id ?? ''
  const baseUnit = active.find(row => row.id === itemId)?.unit ?? ''
  const alternate = Object.hasOwn(alternateUnits, baseUnit) ? alternateUnits[baseUnit] : ''
  const unit = chosenUnit === alternate && alternate ? alternate : baseUnit
  const milliUnits = Math.round(Number(quantity) * (unit === baseUnit ? 1000 : 1))
  const unitCostCents = Math.round(Number(unitCost) * 100)
  const expense = Math.round(milliUnits * unitCostCents / 1000) / 100
  const clearError = () => setError(null)
  const fields = create ? [
    { key: 'itemId', label: 'Bahan baku', wide: true, value: itemId, onChange: event => { setChosenItem(event.target.value); setChosenUnit(''); clearError() }, options: [{ id: '', name: 'Pilih bahan' }, ...active.map(row => ({ id: row.id, name: row.name + ' · ' + number(row.stock) + ' ' + row.unit }))], required: true },
    { key: 'quantity', label: unit ? 'Jumlah (' + unit + ')' : 'Jumlah', type: 'number', inputMode: 'decimal', step: 'any', min: .000001, max: 9999999, required: true,
      onChange: event => { setQuantity(event.target.value); clearError() } },
    ...(alternate ? [{ key: 'inputUnit', label: 'Satuan', options: [baseUnit, alternate], value: unit, onChange: event => { setChosenUnit(event.target.value); clearError() } }] : []),
    ...(type === 'masuk' ? [
      {
        key: 'date', label: 'Tanggal penerimaan (WITA)', type: 'date', max: dateOffset(),
        onInput: clearError, onChange: clearError,
        onInvalid: event => {
          if (event.target.validity.badInput) {
            event.preventDefault()
            setError({ field: 'date', message: validateOptionalDateInput(event.target.value, { badInput: true, label: 'tanggal penerimaan' }) })
            event.target.focus()
          }
        },
      },
      {
        key: 'useBy', label: 'Batas simpan (kosongkan untuk otomatis)', type: 'date',
        hint: 'Tanggal terakhir bahan masih layak dipakai (kedaluwarsa pukul 00.00 WITA hari berikutnya).',
        onInput: clearError, onChange: clearError,
        onInvalid: event => {
          if (event.target.validity.badInput) {
            event.preventDefault()
            setError({ field: 'useBy', message: validateOptionalDateInput(event.target.value, { badInput: true, label: 'tanggal batas simpan' }) })
            event.target.focus()
          }
        },
      },
      { key: 'unitCost', label: `Harga per ${baseUnit || 'satuan dasar'} (Rp, opsional)`, type: 'number', min: 0, max: 9999999999, step: '0.01',
        onChange: event => { setUnitCost(event.target.value); clearError() },
        hint: <span aria-live="polite">{baseUnit && milliUnits > 0 && Number.isFinite(expense) && expense > 0
          ? `Estimasi pengeluaran di Keuangan: ${expenseFormat.format(expense)} (${number(milliUnits / 1000)} ${baseUnit} × harga per ${baseUnit}).`
          : 'Isi harga per satuan dasar untuk mencatat pengeluaran otomatis di Keuangan.'}</span> },
    ] : []),
    { key: 'note', label: 'Catatan (opsional)', multiline: true, maxLength: 500 },
  ] : [
    { key: 'name', label: 'Bahan baku' },
    { key: 'quantity', label: 'Jumlah', display: value => number(value) + ' ' + (ingredients.value.find(item => item.id === record.itemId)?.unit ?? '') },
    { key: 'note', label: 'Catatan' },
    { key: 'batchId', label: 'Kode batch' },
    { key: 'recordedBy', label: 'Dicatat oleh' },
    { key: 'recordedAt', label: 'Waktu pencatatan', display: recordedTime },
  ]

  async function submit(values, continueEntry = false, form = null) {
    if (type === 'masuk') {
      const dateBad = Boolean(form?.elements?.namedItem('date')?.validity?.badInput)
      const dateErr = validateOptionalDateInput(values.date, { badInput: dateBad, label: 'tanggal penerimaan' })
      if (dateErr) {
        setError({ field: 'date', message: dateErr })
        return
      }
      const useByBad = Boolean(form?.elements?.namedItem('useBy')?.validity?.badInput)
      const useByErr = validateOptionalDateInput(values.useBy, { badInput: useByBad, label: 'tanggal batas simpan' })
      if (useByErr) {
        setError({ field: 'useBy', message: useByErr })
        return
      }
    }
    if (values.useBy && values.useBy < (values.date || dateOffset())) {
      setError({ field: 'useBy', message: 'Batas simpan tidak boleh sebelum tanggal penerimaan.' })
      return
    }
    clearError()
    try {
      await saveMovement({ ...values, type }, requestKey)
      reloadStock()
      notify('Pencatatan stok disimpan.')
      if (continueEntry) navigate(back + '/baru/masuk', { replace: true })
      else navigate(back)
    } catch (error) {
      const response = error.response?.data
      const invalidField = response?.errors?.find(entry => Object.hasOwn(mutationFields, entry.field))
      const field = invalidField ? mutationFields[invalidField.field]
        : response?.code === 'INSUFFICIENT_STOCK' ? 'quantity' : undefined
      setError({ field, message: invalidField?.message || apiError(error) })
    }
  }

  return <RecordEditor compact={create} title={create ? 'Catat ' + typeName[type].toLowerCase() : 'Detail catatan stok'}
    section={create ? 'Isi catatan' : typeName[record.type]} back={back}
    fields={fields.map(field => error?.field === field.key ? { ...field, error: error.message, onChange: field.onChange ?? clearError } : field)}
    formError={error && !fields.some(field => field.key === error.field) ? error.message : undefined} record={record}
    onSave={create ? (values, form) => submit(values, false, form) : undefined}
    continueAction={create && type === 'masuk' ? { label: 'Simpan & Catat Bahan Lain', onSave: (values, form) => submit(values, true, form) } : undefined}
    submitLabel="Simpan catatan" />
}
