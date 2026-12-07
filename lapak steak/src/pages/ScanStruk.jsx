import { useRef, useState } from 'react'
import { Camera, ImagePlus, Trash2 } from 'lucide-react'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import { useDemo } from '../context/DemoContext.js'
import { dateOffset } from '../data/mockInventory'
import { apiError, saveMovement } from '../services/inventoryService'
import { receiptRows } from '../services/receiptStock'

const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

function newRow(values = {}) {
  return { key: crypto.randomUUID(), itemId: '', quantity: '', useBy: '', ...values }
}

export default function ScanStruk({ onClose }) {
  const { ingredients, reloadStock, notify } = useDemo()
  const [text, setText] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [scanning, setScanning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [file, setFile] = useState(null)
  const busy = useRef(false)
  const requests = useRef(new Map())
  const [saving, setSaving] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [date, setDate] = useState(dateOffset)
  const active = ingredients.value?.filter(item => item.active) ?? []
  const options = [{ id: '', name: 'Pilih bahan' }, ...active.map(item => ({ id: item.id, name: item.name + ' (' + item.unit + ')' }))]

  function choosePhoto(event) {
    const photo = event.currentTarget.files[0]
    if (photo) {
      setFile(photo)
      setError('')
    }
    event.currentTarget.value = ''
  }

  async function scan(event) {
    event.preventDefault()
    if (busy.current) return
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

  async function save(event) {
    event.preventDefault()
    if (busy.current || !rows.length) return
    busy.current = true
    setSaving(true)
    setSubmitted(true)
    setError('')
    let saved = 0
    try {
      for (const row of rows) {
        const requestKey = data => {
          const payload = JSON.stringify(data)
          const previous = requests.current.get(row.key)
          if (previous?.payload === payload) return previous.id
          const id = crypto.randomUUID()
          requests.current.set(row.key, { payload, id })
          return id
        }
        await saveMovement({ ...row, date, type: 'masuk', note: 'Penerimaan dari scan struk' }, requestKey)
        saved += 1
        requests.current.delete(row.key)
        setRows(previous => previous.filter(item => item.key !== row.key))
      }
      notify('Stok masuk dari struk berhasil dicatat.')
      onClose()
    } catch (error) {
      setError((saved ? saved + ' baris tersimpan. ' : '') + apiError(error))
    } finally {
      if (saved) reloadStock()
      busy.current = false
      setSaving(false)
    }
  }
  return <Modal title="Scan struk" onClose={() => { if (!busy.current) onClose() }}>
    {rows === null ? <form className="form-grid" onSubmit={scan}>
      <p>Unggah foto struk pembelian untuk mengisi catatan Stok Masuk.</p>
      <div className="receipt-photo-options">
        <label className="button secondary receipt-photo-option">
          <input className="sr-only" type="file" accept={imageTypes.join(',')} capture="environment"
            aria-describedby="receipt-photo-format" onChange={choosePhoto} disabled={scanning} />
          <Camera size={18} aria-hidden="true" />Foto struk
        </label>
        <label className="button secondary receipt-photo-option">
          <input className="sr-only" type="file" accept={imageTypes.join(',')}
            aria-describedby="receipt-photo-format" onChange={choosePhoto} disabled={scanning} />
          <ImagePlus size={18} aria-hidden="true" />Pilih dari galeri
        </label>
      </div>
      <small id="receipt-photo-format">JPG, PNG, atau WebP · Maks. 5 MB</small>
      {file && <p className="receipt-selected-file" role="status">{file.name}</p>}
      {scanning && <p role="status">{progress ? 'Membaca struk · ' + progress + '%' : 'Menyiapkan pemindaian…'}</p>}
      {scanning && <div className="skeleton-preview" aria-hidden="true"><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line short" /></div>}
      {error && <p className="danger" role="alert">{error}</p>}
      <Button type="submit" loading={scanning} disabled={!file}>Baca struk</Button>
    </form> : <form className="form-grid" onSubmit={save}>
      <p>Pastikan bahan, jumlah, dan satuan sesuai struk. Tambahkan baris yang belum terbaca.</p>
      <Input label="Tanggal penerimaan (WITA)" type="date" value={date} onChange={event => setDate(event.target.value)} max={dateOffset()} disabled={saving} required />
      {text && <details><summary className="cursor-pointer font-semibold">Lihat teks hasil scan</summary><p className="soft mt-2 whitespace-pre-wrap">{text}</p></details>}
      {rows.map((row, index) => <fieldset disabled={saving} key={row.key} className="soft grid gap-3">
        <legend className="font-semibold">Bahan {index + 1}</legend>
        {row.source && <small>{row.source}</small>}
        <Input label="Bahan baku" options={options} value={row.itemId} onChange={event => updateRow(row.key, { itemId: event.target.value, quantity: '' })} required />
        <Input label={'Jumlah' + (row.itemId ? ' (' + (active.find(item => item.id === row.itemId)?.unit ?? '') + ')' : '')} type="number" inputMode="decimal" min=".000001" step="any" value={row.quantity} onChange={event => updateRow(row.key, { quantity: event.target.value })} required />
        <Input label="Batas simpan (kosongkan untuk otomatis)" type="date" value={row.useBy} onChange={event => updateRow(row.key, { useBy: event.target.value })} />
        <Button variant="danger-outline" className="compact" onClick={() => setRows(previous => previous.filter(item => item.key !== row.key))}><Trash2 size={16} aria-hidden="true" />Hapus baris</Button>
      </fieldset>)}
      <div className="actions">
        <Button variant="secondary" disabled={saving} onClick={() => setRows(previous => [...previous, newRow()])}>Tambah bahan</Button>
        {!submitted && <Button variant="secondary" onClick={() => { setRows(null); setError(''); setFile(null) }}>Scan ulang</Button>}
      </div>
      <div className="receipt-save">
        {error && <p className="danger" role="alert">{error}</p>}
        <Button type="submit" loading={saving} disabled={!rows.length}>Simpan stok masuk</Button>
      </div>
    </form>}
  </Modal>
}
