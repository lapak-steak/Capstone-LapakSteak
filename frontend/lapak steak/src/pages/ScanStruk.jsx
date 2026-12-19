import { useEffect, useRef, useState } from 'react'
import { Camera, ImagePlus, Trash2 } from 'lucide-react'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import { useDemo } from '../context/DemoContext.js'
import { useRequestKey } from '../hooks/useApiQuery'
import { apiError, dateOffset } from '../services/inventoryService'
import { confirmReceipt, uploadReceipt, waitForReceipt } from '../services/receiptOcr'
import {
  analyzeReceiptRows,
  applyReceiptIngredientChange,
  applyReceiptQuantityChange,
  applyReceiptUnitCostChange,
  cancelPendingIngredientChange,
  computeReceiptTotals,
  confirmPendingIngredientChange,
  receiptRows,
  validateReceiptSubmission,
} from '../services/receiptStock'
import { money, number } from '../utils/format'

const imageTypes = ['image/jpeg', 'image/png', 'image/webp']
const newRow = (values = {}) => ({
  key: crypto.randomUUID(),
  source: '',
  detectedQty: 0,
  detectedUnit: '',
  detectedUnitPrice: 0,
  detectedSubtotal: 0,
  confidence: null,
  itemId: '',
  quantity: '',
  unitCost: '',
  quantityEdited: false,
  unitCostEdited: false,
  autoCalculatedUnitCost: false,
  pendingIngredientChange: null,
  ...values,
})

function formatDetectedSummary(row) {
  if (!row.source) return ''
  const parts = [row.source]
  if (row.detectedQty > 0) {
    parts.push(`${number(row.detectedQty)}${row.detectedUnit ? ` ${row.detectedUnit}` : ''}`)
  }
  if (row.detectedUnitPrice > 0) {
    parts.push(`@ ${money(row.detectedUnitPrice)}`)
  }
  if (row.detectedSubtotal > 0) {
    parts.push(`Subtotal ${money(row.detectedSubtotal)}`)
  } else {
    parts.push('Harga tidak terbaca')
  }
  return parts.join(' · ')
}

export default function ScanStruk({ onClose }) {
  const { ingredients, reloadStock, notify } = useDemo()
  const [upload, setUpload] = useState(null)
  const [job, setJob] = useState(null)
  const [rows, setRows] = useState(null)
  const [scanMeta, setScanMeta] = useState({ reused: false, receiptTotal: 0, needsManualReview: false })
  const [confirmRemoveUnmatched, setConfirmRemoveUnmatched] = useState(false)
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
  const analysis = analyzeReceiptRows(rows ?? [], active)
  const totals = computeReceiptTotals(rows ?? [])
  const total = totals.totalAmount
  const receiptTotal = scanMeta.receiptTotal
  const totalDiff = receiptTotal > 0 ? Math.round((total - receiptTotal) * 100) / 100 : 0

  useEffect(() => () => scanRequest.current?.abort(), [])

  function choosePhoto(event) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file) return
    setUpload({ file, key: crypto.randomUUID() })
    setJob(null)
    setScanMeta({ reused: false, receiptTotal: 0, needsManualReview: false })
    setConfirmRemoveUnmatched(false)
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
      setStatus(queued.reused ? 'Membuka hasil scan sebelumnya' : 'Membaca foto struk')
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
      setScanMeta({
        reused: Boolean(queued.reused),
        receiptTotal: Number(result.total_amount) > 0 ? Number(result.total_amount) : 0,
        needsManualReview: Boolean(result.needs_manual_review),
      })
      setConfirmRemoveUnmatched(false)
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

  function mutateRow(key, updater) {
    setError('')
    setRows(previous => previous.map(row => row.key === key ? updater(row) : row))
  }

  function removeUnmatchedRows() {
    setError('')
    setRows(previous => previous.filter(row => !(!row.itemId && Boolean(row.source))))
    setConfirmRemoveUnmatched(false)
  }

  function finish(message) {
    reloadStock()
    notify(message)
    onClose()
  }

  async function save(event) {
    event.preventDefault()
    if (busy.current) return

    const validationError = validateReceiptSubmission({
      rows: rows ?? [],
      date,
      today: dateOffset(),
      ingredients: active,
    })
    if (validationError) {
      setError(validationError)
      return
    }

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
    </form> : <form className="form-grid" onSubmit={save} noValidate>
      <p>Periksa hasil bacaan struk, lengkapi data yang kosong, lalu simpan. Batas simpan mengikuti pengaturan tiap bahan.</p>

      {scanMeta.reused && <div className="notice receipt-notice" role="status">
        <strong>Hasil scan sebelumnya dibuka kembali.</strong> Struk ini belum dikonfirmasi ke stok, sehingga Anda bisa langsung memeriksa dan menyimpannya tanpa memindai ulang.
      </div>}

      {(scanMeta.needsManualReview || analysis.attentionCount > 0) && <div className="notice receipt-summary-bar" role="status">
        <div>
          <strong>Perlu diperiksa sebelum disimpan</strong>
          <small>
            {analysis.attentionCount > 0
              ? `${analysis.attentionCount} baris memiliki catatan (bahan belum cocok, satuan berbeda, harga kosong, atau perlu dicek).`
              : 'Cocokkan daftar bahan, jumlah, dan harga dengan struk fisik Anda.'}
          </small>
        </div>
        {analysis.unmatchedCount > 0 && !confirmRemoveUnmatched && <Button
          variant="secondary"
          className="compact"
          disabled={saving}
          onClick={() => setConfirmRemoveUnmatched(true)}
        >
          Hapus yang tidak cocok ({analysis.unmatchedCount})
        </Button>}
      </div>}

      {confirmRemoveUnmatched && analysis.unmatchedCount > 0 && <div className="receipt-confirm-box" role="alert">
        <p><strong>Hapus {analysis.unmatchedCount} baris yang belum cocok bahan?</strong></p>
        <small>Pastikan tidak ada bahan baku dapur yang valid di dalamnya. Bahan valid yang belum dikenali AI masih bisa dipilih manual lewat dropdown bahan baku.</small>
        <div className="actions">
          <Button variant="danger-outline" className="compact" disabled={saving} onClick={removeUnmatchedRows}>
            Ya, hapus {analysis.unmatchedCount} baris
          </Button>
          <Button variant="secondary" className="compact" disabled={saving} onClick={() => setConfirmRemoveUnmatched(false)}>
            Batal
          </Button>
        </div>
      </div>}

      <Input label="Tanggal penerimaan (WITA)" type="date" value={date} onChange={event => { setError(''); setDate(event.target.value) }} max={dateOffset()} disabled={saving} required />

      {rows.length === 0 && <div className="soft receipt-empty-note" role="status">
        <p>Belum ada baris bahan yang akan dicatat.</p>
        <small>Tekan <strong>Tambah bahan</strong> untuk menambahkan manual, atau <strong>Ganti foto</strong> untuk memindai struk lain.</small>
      </div>}

      {rows.map((row, index) => {
        const rowState = analysis.rowStates[index]
        const unit = rowState?.ingredient?.unit
        const detectedSummary = formatDetectedSummary(row)
        return <fieldset disabled={saving} key={row.key} className="soft grid gap-3">
          <legend className="font-semibold">Bahan {index + 1}</legend>

          {detectedSummary && <div className="receipt-detected">
            <small><strong>Terbaca di struk:</strong> {detectedSummary}</small>
          </div>}

          {rowState?.badges.length > 0 && <div className="receipt-badges">
            {rowState.badges.map(badge => (
              <span key={badge.code} className={`badge ${badge.tone === 'orange' ? '' : badge.tone}`}>{badge.label}</span>
            ))}
          </div>}

          {rowState?.hints.length > 0 && <div className="receipt-hints">
            {rowState.hints.map((hint, hintIdx) => <small key={hintIdx}>{hint}</small>)}
          </div>}

          <Input
            label="Bahan baku"
            options={options}
            value={row.itemId}
            onChange={event => mutateRow(row.key, current => applyReceiptIngredientChange(current, event.target.value, active))}
            required
          />

          {row.pendingIngredientChange && <div className="receipt-confirm-box" role="alert">
            <p><strong>Satuan bahan berubah ({row.pendingIngredientChange.prevUnit} → {row.pendingIngredientChange.nextUnit})</strong></p>
            <small>
              Mengubah bahan ke <strong>{row.pendingIngredientChange.nextName} ({row.pendingIngredientChange.nextUnit})</strong> akan mereset jumlah dan harga yang sudah Anda isi karena satuannya tidak kompatibel.
            </small>
            <div className="actions">
              <Button
                variant="danger-outline"
                className="compact"
                disabled={saving}
                onClick={() => mutateRow(row.key, current => confirmPendingIngredientChange(current, active))}
              >
                Ubah bahan &amp; reset angka
              </Button>
              <Button
                variant="secondary"
                className="compact"
                disabled={saving}
                onClick={() => mutateRow(row.key, cancelPendingIngredientChange)}
              >
                Batal
              </Button>
            </div>
          </div>}

          <Input
            label={unit ? 'Jumlah (' + unit + ')' : 'Jumlah'}
            type="number"
            inputMode="decimal"
            min="0.001"
            max="9999999"
            step="0.001"
            value={row.quantity}
            onChange={event => mutateRow(row.key, current => applyReceiptQuantityChange(current, event.target.value))}
            required
          />

          <Input
            label={'Harga per ' + (unit || 'satuan') + ' (Rp)'}
            type="number"
            inputMode="decimal"
            min="0"
            max="9999999999"
            step="0.01"
            value={row.unitCost}
            onChange={event => mutateRow(row.key, current => applyReceiptUnitCostChange(current, event.target.value))}
            hint={row.autoCalculatedUnitCost && row.detectedSubtotal > 0
              ? `Dihitung otomatis dari subtotal struk ${money(row.detectedSubtotal)} ÷ jumlah. Masih bisa diubah manual.`
              : undefined}
            required
          />

          <Button variant="danger-outline" className="compact" onClick={() => {
            setError('')
            setRows(previous => previous.filter(item => item.key !== row.key))
          }}><Trash2 size={16} aria-hidden="true" />Hapus baris</Button>
        </fieldset>
      })}

      <div className="actions">
        <Button variant="secondary" disabled={saving || rows.length >= 100} onClick={() => { setError(''); setRows(previous => [...previous, newRow()]) }}>Tambah bahan</Button>
        {!submitted && <Button variant="secondary" onClick={() => {
          setRows(null)
          setJob(null)
          setUpload(null)
          setScanMeta({ reused: false, receiptTotal: 0, needsManualReview: false })
          setConfirmRemoveUnmatched(false)
          setError('')
        }}>Ganti foto</Button>}
      </div>

      <div className="receipt-save">
        <div className="receipt-totals">
          {receiptTotal > 0 && <p>Total terbaca di struk <strong>{money(receiptTotal)}</strong></p>}
          <p>Total yang akan dicatat <strong>{money(total)}</strong></p>
          {receiptTotal > 0 && Math.abs(totalDiff) >= 1 && <small className="receipt-diff">
            Selisih dengan total struk: <strong>{money(Math.abs(totalDiff))}</strong> ({totalDiff > 0 ? 'lebih tinggi' : 'lebih rendah'} dari struk). Periksa kembali daftar bahan, jumlah, dan harga sebelum menyimpan.
          </small>}
        </div>
        {error && <p className="danger" role="alert">{error}</p>}
        <Button type="submit" loading={saving} disabled={!rows.length}>Konfirmasi struk</Button>
      </div>
    </form>}
  </Modal>
}
