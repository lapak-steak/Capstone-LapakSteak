import { useEffect, useRef, useState } from 'react'
import { Camera, ImagePlus, Trash2 } from 'lucide-react'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import { useDemo } from '../context/DemoContext.js'
import { useRequestKey } from '../hooks/useApiQuery'
import { apiError, dateOffset } from '../services/inventoryService'
import { confirmReceipt, uploadReceipt, waitForReceipt } from '../services/receiptOcr'
import { receiptRows } from '../services/receiptStock'
import { money } from '../utils/format'

const imageTypes = ['image/jpeg', 'image/png', 'image/webp']
const newRow = values => ({ key: crypto.randomUUID(), itemId: '', quantity: '', unitCost: '', ...values })

export default function ScanStruk({ onClose }) {
  const { ingredients, reloadStock, notify } = useDemo()
  const [upload, setUpload] = useState(null)
  const [job, setJob] = useState(null)
  const [rows, setRows] = useState(null)
  const [date, setDate] = useState(dateOffset)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const busy = useRef(false)
  const scanRequest = useRef(null)
  const requestKey = useRequestKey(job?.receipt_id)
  const active = ingredients.value?.filter(item => item.active) ?? []
  const options = [{ id: '', name: 'Pilih bahan' }, ...active.map(item => ({ id: item.id, name: item.name + ' (' + item.unit + ')' }))]
  const total = (rows ?? []).reduce((sum, row) => sum + Math.round(Number(row.quantity) * Number(row.unitCost) * 100), 0) / 100

  useEffect(() => () => scanRequest.current?.abort(), [])

  function choosePhoto(event) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file) return
    setUpload({ file, key: crypto.randomUUID() })
    setJob(null)
    setError('')
  }

  async function scan(event) {
    event.preventDefault()
    if (busy.current || !upload) return
    if (!imageTypes.includes(upload.file.type) || !upload.file.size || upload.file.size > 5 * 1024 * 1024) {
      setError('Pilih foto JPG, PNG, atau WebP berukuran maksimal 5 MB.')
      return
    }

    const controller = new AbortController()
    scanRequest.current = controller
    busy.current = true
    setStatus(job ? 'Mengecek hasil scan' : 'Mengunggah foto struk')
    setError('')
    try {
      const queued = job ?? await uploadReceipt(upload.file, upload.key, controller.signal)
      setJob(queued)
      setStatus('Membaca foto struk')
      const { state, result, error_code: code } = await waitForReceipt(queued.job_id, controller.signal)
      if (state === 'failed') {
        setJob(null)
        setUpload(current => ({ ...current, key: crypto.randomUUID() }))
        throw new Error(code === 'OCR_UNREADABLE' || code === 'OCR_INVALID_RESPONSE'
          ? 'Struk belum terbaca. Coba foto yang lebih jelas.'
          : 'Layanan baca struk sedang tidak tersedia. Coba lagi atau catat lewat Stok Masuk.')
      }
      const detected = receiptRows(result.items, active)
      setRows(detected.length ? detected.slice(0, 100).map(newRow) : [newRow()])
      const detectedDate = result.receipt_date
      const today = dateOffset()
      setDate(/^\d{4}-\d{2}-\d{2}$/.test(detectedDate) && detectedDate <= today ? detectedDate : today)
      if (detected.length > 100) setError('Maksimal 100 baris per struk. Periksa bahan yang perlu dicatat.')
    } catch (error) {
      if (!controller.signal.aborted) setError(apiError(error))
    } finally {
      scanRequest.current = null
      busy.current = false
      setStatus('')
    }
  }

  function updateRow(key, patch) {
    setRows(previous => previous.map(row => row.key === key ? { ...row, ...patch } : row))
  }

  function finish(message) {
    reloadStock()
    notify(message)
    onClose()
  }

  async function save(event) {
    event.preventDefault()
    if (busy.current || !rows.length) return
    busy.current = true
    setSaving(true)
    setSubmitted(true)
    setError('')
    try {
      const result = await confirmReceipt(job.receipt_id, date, rows, requestKey)
      finish(Number(result.total_expense) > 0
        ? 'Stok masuk dan pengeluaran ' + money(Number(result.total_expense)) + ' berhasil dicatat.'
        : 'Stok masuk dari struk berhasil dicatat.')
    } catch (error) {
      if (error.response?.data?.code === 'RECEIPT_ALREADY_CONFIRMED') finish('Struk ini sudah dicatat.')
      else setError(apiError(error))
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  return <Modal title="Scan struk" onClose={() => { if (!busy.current) onClose() }}>
    {rows === null ? <form className="form-grid" onSubmit={scan}>
      <p>Unggah foto struk belanja untuk mencatat stok masuk dan pengeluaran.</p>
      <div className="receipt-photo-options">
        <label className="button secondary receipt-photo-option">
          <input className="sr-only" type="file" accept={imageTypes.join(',')} capture="environment"
            aria-describedby="receipt-photo-format" onChange={choosePhoto} disabled={Boolean(status)} />
          <Camera size={18} aria-hidden="true" />Foto struk
        </label>
        <label className="button secondary receipt-photo-option">
          <input className="sr-only" type="file" accept={imageTypes.join(',')}
            aria-describedby="receipt-photo-format" onChange={choosePhoto} disabled={Boolean(status)} />
          <ImagePlus size={18} aria-hidden="true" />Pilih dari galeri
        </label>
      </div>
      <small id="receipt-photo-format">JPG, PNG, atau WebP · Maks. 5 MB</small>
      {upload && <p className="receipt-selected-file">{upload.file.name}</p>}
      {status && <p role="status">{status}…</p>}
      {error && <p className="danger" role="alert">{error}</p>}
      <Button type="submit" loading={Boolean(status)} disabled={!upload}>{job ? 'Cek hasil lagi' : 'Baca struk'}</Button>
    </form> : <form className="form-grid" onSubmit={save}>
      <p>Periksa bahan, jumlah, dan harga per satuan. Batas simpan mengikuti pengaturan tiap bahan.</p>
      <Input label="Tanggal penerimaan (WITA)" type="date" value={date} onChange={event => setDate(event.target.value)} max={dateOffset()} disabled={saving} required />
      {rows.map((row, index) => {
        const unit = active.find(item => item.id === row.itemId)?.unit
        return <fieldset disabled={saving} key={row.key} className="soft grid gap-3">
          <legend className="font-semibold">Bahan {index + 1}</legend>
          {row.source && <small>{row.source}</small>}
          <Input label="Bahan baku" options={options} value={row.itemId} onChange={event => updateRow(row.key, { itemId: event.target.value, quantity: '', unitCost: '' })} required />
          <Input label={unit ? 'Jumlah (' + unit + ')' : 'Jumlah'} type="number" inputMode="decimal" min="0.001" max="9999999" step="0.001" value={row.quantity} onChange={event => updateRow(row.key, { quantity: event.target.value })} required />
          <Input label={'Harga per ' + (unit || 'satuan') + ' (Rp)'} type="number" inputMode="decimal" min="0" max="9999999999" step="0.01" value={row.unitCost} onChange={event => updateRow(row.key, { unitCost: event.target.value })} required />
          <Button variant="danger-outline" className="compact" onClick={() => setRows(previous => previous.filter(item => item.key !== row.key))}><Trash2 size={16} aria-hidden="true" />Hapus baris</Button>
        </fieldset>
      })}
      <div className="actions">
        <Button variant="secondary" disabled={saving || rows.length >= 100} onClick={() => setRows(previous => [...previous, newRow()])}>Tambah bahan</Button>
        {!submitted && <Button variant="secondary" onClick={() => { setRows(null); setJob(null); setUpload(null); setError('') }}>Ganti foto</Button>}
      </div>
      <div className="receipt-save">
        {total > 0 && <p>Total pengeluaran <strong>{money(total)}</strong></p>}
        {error && <p className="danger" role="alert">{error}</p>}
        <Button type="submit" loading={saving} disabled={!rows.length}>Konfirmasi struk</Button>
      </div>
    </form>}
  </Modal>
}
