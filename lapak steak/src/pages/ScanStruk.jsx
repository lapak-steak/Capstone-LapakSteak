import { useRef, useState } from 'react'
import { ChevronDown, Trash2 } from 'lucide-react'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import { useDemo } from '../context/DemoContext.js'
import { dateOffset } from '../data/mockInventory'
import { saveReceiptStock } from '../services/inventoryService'
import { receiptRows } from '../services/receiptStock'

const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

function newRow(values = {}) {
  return { key: crypto.randomUUID(), itemId: '', quantity: '', useBy: '', ...values }
}

export default function ScanStruk({ onClose }) {
  const { data, run } = useDemo()
  const [text, setText] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [scanning, setScanning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [fileName, setFileName] = useState('')
  const busy = useRef(false)
  const active = data.inventory.filter(item => item.active)
  const options = [{ id: '', name: 'Pilih bahan' }, ...active.map(item => ({ id: item.id, name: item.name + ' (' + item.unit + ')' }))]

  async function scan(event) {
    event.preventDefault()
    if (busy.current) return
    const file = new FormData(event.currentTarget).get('receipt')
    if (!imageTypes.includes(file?.type) || file.size > 5 * 1024 * 1024) {
      setError('Pilih foto JPG, PNG, atau WebP berukuran maksimal 5 MB.')
      return
    }

    busy.current = true
    setScanning(true)
    setProgress(0)
    setError('')
    let worker
    try {
      const { createReceiptWorker } = await import('../services/receiptOcr')
      worker = await createReceiptWorker(message => {
        if (message.status === 'recognizing text') setProgress(Math.round(message.progress * 100))
      })
      const { data: result } = await worker.recognize(file)
      const detected = receiptRows(result.text, active)
      setText(result.text.trim())
      setRows(detected.length ? detected.map(newRow) : [newRow()])
      if (!detected.length) setError('Bahan belum bisa dicocokkan. Periksa teks struk dan pilih bahan secara manual.')
    } catch {
      setError('Struk belum berhasil dibaca. Coba foto yang lebih jelas atau catat lewat Stok Masuk.')
    } finally {
      busy.current = false
      setScanning(false)
      await worker?.terminate()
    }
  }

  function updateRow(key, patch) {
    setRows(previous => previous.map(row => row.key === key ? { ...row, ...patch } : row))
  }

  function save(event) {
    event.preventDefault()
    const { date } = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    const saved = run(() => {
      try {
        return saveReceiptStock(rows.map(({ itemId, quantity, useBy }) => ({ itemId, quantity, useBy })), date)
      } catch (error) {
        setError(error.message)
        throw error
      }
    }, 'Stok masuk dari struk berhasil dicatat.')
    if (saved) onClose()
  }

  return <Modal title="Scan struk" onClose={() => { if (!busy.current) onClose() }}>
    {rows === null ? <form className="form-grid" onSubmit={scan}>
      <p>Unggah foto struk pembelian untuk mengisi catatan Stok Masuk.</p>
      <label className="grid gap-2 font-semibold">
        <span>Foto struk</span>
        <input className="peer sr-only" name="receipt" type="file" accept="image/png,image/jpeg,image/webp"
          aria-describedby="receipt-photo-format" onChange={event => setFileName(event.target.files[0]?.name ?? '')} disabled={scanning} />
        <span className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--line)] px-3 font-normal peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--primary)] peer-disabled:cursor-wait peer-disabled:opacity-60">
          <span className="truncate">{fileName || 'Pilih foto'}</span>
          <ChevronDown size={16} className="shrink-0" aria-hidden="true" />
        </span>
        <small id="receipt-photo-format" className="font-normal">JPG, PNG, atau WebP · Maks. 5 MB</small>
      </label>
      {scanning && <p role="status">{progress ? 'Membaca struk · ' + progress + '%' : 'Menyiapkan pemindaian…'}</p>}
      {scanning && <div className="skeleton-preview" aria-hidden="true"><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line short" /></div>}
      {error && <p className="danger" role="alert">{error}</p>}
      <Button type="submit" loading={scanning} disabled={!fileName}>Baca struk</Button>
    </form> : <form className="form-grid" onSubmit={save}>
      <p>Pastikan bahan, jumlah, dan satuan sesuai struk. Tambahkan baris yang belum terbaca.</p>
      <Input label="Tanggal stok" name="date" type="date" defaultValue={dateOffset()} max={dateOffset()} required />
      {text && <details><summary className="cursor-pointer font-semibold">Lihat teks hasil scan</summary><p className="soft mt-2 whitespace-pre-wrap">{text}</p></details>}
      {rows.map((row, index) => <fieldset key={row.key} className="soft grid gap-3">
        <legend className="font-semibold">Bahan {index + 1}</legend>
        {row.source && <small>{row.source}</small>}
        <Input label="Bahan baku" options={options} value={row.itemId} onChange={event => updateRow(row.key, { itemId: event.target.value, quantity: '' })} required />
        <Input label={'Jumlah' + (row.itemId ? ' (' + (active.find(item => item.id === row.itemId)?.unit ?? '') + ')' : '')} type="number" min=".000001" step="any" value={row.quantity} onChange={event => updateRow(row.key, { quantity: event.target.value })} required />
        <Input label="Batas simpan (kosongkan untuk otomatis)" type="date" value={row.useBy} onChange={event => updateRow(row.key, { useBy: event.target.value })} />
        <Button variant="danger-outline" className="compact" onClick={() => setRows(previous => previous.filter(item => item.key !== row.key))}><Trash2 size={16} aria-hidden="true" />Hapus baris</Button>
      </fieldset>)}
      {error && <p className="danger" role="alert">{error}</p>}
      <div className="actions">
        <Button variant="secondary" onClick={() => setRows(previous => [...previous, newRow()])}>Tambah bahan</Button>
        <Button variant="secondary" onClick={() => { setRows(null); setError(''); setFileName('') }}>Scan ulang</Button>
        <Button type="submit" disabled={!rows.length}>Simpan stok masuk</Button>
      </div>
    </form>}
  </Modal>
}
