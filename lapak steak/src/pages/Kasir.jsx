import { useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { Beef, Coffee, Droplet, Soup, Egg, Sandwich, Settings2 } from 'lucide-react'
import { useDemo } from '../context/DemoContext.js'
import { OWNER } from '../services/access'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import DataTable from '../components/ui/DataTable'
import { orderTypes } from '../data/mockOrders'
import { cancelOrder, saveOrder } from '../services/orderService'
import { contains, dateLabel, money, total } from '../utils/format'

const initial = { type: orderTypes[0], table: '', name: '', note: '' }
const emptyDraft = { query: '', category: '', lines: [], form: initial }
const productIcons = { 'iced-tea': Coffee, 'mineral-water': Droplet, 'melted-cheese': Sandwich, egg: Egg, 'extra-sauce': Soup }
const orderTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Makassar' })
const formatOrderTime = value => orderTime.format(new Date(value)) + ' WITA'

function MenuCard({ product, onAdd }) {
  const [photoFailed, setPhotoFailed] = useState(false)
  const Icon = productIcons[product.id] ?? Beef
  return <form className="panel flex flex-col gap-3 p-4" onSubmit={event => {
    event.preventDefault()
    onAdd(product, Object.fromEntries(new FormData(event.currentTarget)))
  }}>
    {product.photo && !photoFailed
      ? <img className="menu-photo" src={product.photo} alt="" loading="lazy" decoding="async" onError={() => setPhotoFailed(true)} />
      : <div className="menu-placeholder" aria-hidden="true"><span><Icon size={28} /></span></div>}
    <div><strong>{product.name}</strong><p className="orange font-bold">{money(product.price)}</p></div>
    {product.options?.map(option => <Input key={option.key} name={option.key} label={option.name} defaultValue="" required
      options={[{ id: '', name: 'Pilih ' + option.name.toLowerCase() }, ...option.values]} />)}
    <Button type="submit" className="mt-auto" variant="secondary">Tambah</Button>
  </form>
}

export default function Kasir() {
  const { data, run, notify, session } = useDemo()
  const { cashierDraft, setCashierDraft } = useOutletContext()
  const { query, category, lines, form } = cashierDraft ?? emptyDraft
  const [cancel, setCancel] = useState(null)
  const [cancelReason, setCancelReason] = useState('')
  function confirmCancellation(event) {
    event.preventDefault()
    if (cancel.id) {
      if (!run(() => cancelOrder(cancel.id, cancelReason), 'Pesanan dibatalkan.')) return
    } else {
      reset()
      notify('Pesanan aktif dibatalkan.')
    }
    setCancel(null)
  }
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const saveLock = useRef(false)
  const [leaving, setLeaving] = useState([])
  const timers = useRef(new Set())
  useEffect(() => {
    const running = timers.current
    return () => running.forEach(clearTimeout)
  }, [])
  const available = data.products.filter(row => row.active)
  const categories = [...new Set(available.map(row => row.category))]
  const products = available.filter(row => contains(query, row.name, ...(row.options ?? []).flatMap(option => option.values)) && (!category || row.category === category))
  const visibleLines = [...lines]
  for (const entry of leaving) {
    if (!lines.some(line => line.key === entry.line.key)) visibleLines.splice(entry.index, 0, { ...entry.line, leaving: true })
  }
  function update(key, value) {
    setCashierDraft(previous => {
      const draft = previous ?? emptyDraft
      return { ...draft, [key]: typeof value === 'function' ? value(draft[key]) : value }
    })
  }
  function field(key) { return { value: form[key], onChange: event => {
    const { value } = event.target
    update('form', previous => ({ ...previous, [key]: value }))
  } } }
  function add(product, selections) {
    const key = JSON.stringify([product.id, selections])
    setLeaving(previous => previous.filter(entry => entry.line.key !== key))
    update('lines', previous => previous.some(row => row.key === key)
      ? previous.map(row => row.key === key ? { ...row, quantity: row.quantity + 1 } : row)
      : [...previous, { key, id: product.id, name: product.name, selections, quantity: 1 }])
  }
  function quantity(key, next) {
    if (next <= 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const index = lines.findIndex(line => line.key === key)
      if (index >= 0) {
        const entry = { line: lines[index], index }
        setLeaving(previous => [...previous, entry])
        const timer = setTimeout(() => {
          timers.current.delete(timer)
          setLeaving(previous => previous.filter(item => item !== entry))
        }, 160)
        timers.current.add(timer)
      }
    }
    update('lines', previous => next > 0 ? previous.map(row => row.key === key ? { ...row, quantity: next } : row) : previous.filter(row => row.key !== key))
  }
  function reset() {
    setCashierDraft(previous => ({ ...previous, lines: [], form: initial }))
    setLeaving([])
  }
  function submit(event) {
    event.preventDefault()
    if (saveLock.current || lines.length === 0) return
    saveLock.current = true
    setSaving(true)
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      if (run(() => saveOrder(form, lines), 'Pesanan berhasil disimpan.')) { reset(); setSaved(true) }
      saveLock.current = false
      setSaving(false)
    }, 0)
    timers.current.add(timer)
  }
  return <>
    <Heading title="Kasir — Input Pesanan">{session.role === OWNER && <Link className="button primary" to="menu"><Settings2 size={18} aria-hidden="true" />Atur menu</Link>}</Heading>
    <Panel className="actions">{orderTypes.map(type => <Button key={type} variant={form.type === type ? 'primary' : 'secondary'} aria-pressed={form.type === type} onClick={() => update('form', previous => ({ ...previous, type }))}>{type}</Button>)}</Panel>
    <div className="grid items-start gap-6 xl:grid-cols-[1.62fr_1fr]">
      <Panel title="Pilih menu">
        <Input aria-label="Cari menu" placeholder="Cari menu..." value={query} onChange={event => update('query', event.target.value)} type="search" />
        <div className="actions my-4">{['', ...categories].map(value => <Button key={value} variant={category === value ? 'primary' : 'secondary'} onClick={() => update('category', value)} aria-pressed={category === value}>{value || 'Semua Menu'}</Button>)}</div>
        {!products.length && <p className="empty">Menu tidak ditemukan.</p>}
        <div className="grid gap-4 sm:grid-cols-2">{products.map(product => <MenuCard key={product.id} product={product} onAdd={add} />)}</div>
      </Panel>
      <Panel title="Pesanan aktif"><Badge>{form.type}</Badge>
        <form onSubmit={submit} className="form-grid mt-4">
          {!visibleLines.length && <p className="empty">Tambahkan menu untuk memulai pesanan.</p>}
          {visibleLines.map(line => <section key={line.key} className={`soft order-line ${line.leaving ? 'order-line-leaving' : ''}`} inert={line.leaving || undefined}><strong>{line.name}</strong>
            {Object.keys(line.selections).length > 0 && <small>{Object.values(line.selections).join(' · ')}</small>}
            <div className="heading mt-3">
            <button className="danger" type="button" onClick={() => quantity(line.key, 0)}>Hapus</button>
            <div className="actions"><Button variant="secondary" aria-label={'Kurangi ' + line.name} onClick={() => quantity(line.key, line.quantity - 1)}>−</Button><span className="order-quantity" key={line.quantity}>{line.quantity}</span><Button variant="secondary" aria-label={'Tambah ' + line.name} onClick={() => quantity(line.key, line.quantity + 1)}>+</Button></div>
          </div></section>)}
          <div className="heading"><p>Ringkasan pesanan</p><strong aria-live="polite">{lines.length} pilihan • {total(lines, row => row.quantity)} item</strong></div>
          {form.type === orderTypes[0] && <Input label="Nomor meja" placeholder="Contoh: 04" required maxLength={12} {...field('table')} />}
          <Input label="Nama pemesan (opsional)" placeholder="Masukkan nama pemesan" maxLength={100} {...field('name')} />
          <Input multiline label="Catatan pesanan (opsional)" placeholder="Contoh: tanpa pedas, saus terpisah" maxLength={500} {...field('note')} />
          <Button type="submit" loading={saving} disabled={!lines.length}>Simpan Pesanan</Button>
          <button type="button" className="danger" onClick={() => setCancel({})}>Batalkan pesanan</button>
        </form>
      </Panel>
    </div>
    <Panel title="Riwayat pesanan"><DataTable rows={data.orders} columns={[
      ['Pesanan', row => row.id],
      ['Waktu pesanan', row => row.createdAt ? formatOrderTime(row.createdAt) : <>{dateLabel(row.date)}<small>Jam belum tersedia</small></>],
      ['Pemesan', row => row.name || '—'],
      ['Jenis pesanan', row => row.type],
      ['Isi pesanan', row => <ul className="grid gap-1">{row.items.map((item, index) => <li key={index}>
        {item.quantity} × {item.name}
        {!!item.options?.length && <small>{item.options.map(option => option.value).join(' · ')}</small>}
      </li>)}</ul>],
      ['Status', row => <>{row.status}{row.cancellation && <>
        <small>{row.cancellation.name} · {formatOrderTime(row.cancellation.at)}</small>
        <small>Alasan: {row.cancellation.reason}</small>
      </>}</>],
      ['Pilihan', row => row.status === 'Tersimpan' && <Button variant="text" onClick={() => { setCancelReason(''); setCancel(row) }}>Batalkan</Button>],
    ]} /></Panel>
    {saved && <Modal title="Pesanan berhasil disimpan" onClose={() => setSaved(false)}><Button onClick={() => setSaved(false)}>Selesai</Button></Modal>}
    {cancel && <Modal title="Batalkan pesanan" onClose={() => setCancel(null)}>
      <form className="grid gap-4" onSubmit={confirmCancellation}>
        <p>{cancel.id ? 'Batalkan pesanan ' + cancel.id + '?' : 'Kosongkan pesanan aktif?'}</p>
        {cancel.id && <Input multiline label="Alasan pembatalan" required maxLength={250} value={cancelReason} onChange={event => setCancelReason(event.target.value)} />}
        <div className="actions">
          <Button variant="secondary" onClick={() => setCancel(null)}>Kembali</Button>
          <Button type="submit" variant="danger-button" disabled={Boolean(cancel.id) && !cancelReason.trim()}>Batalkan pesanan</Button>
        </div>
      </form>
    </Modal>}
  </>
}
