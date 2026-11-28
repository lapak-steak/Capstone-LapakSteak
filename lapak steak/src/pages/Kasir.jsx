import { useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { Beef, Coffee, Droplet, Soup, Egg, Sandwich, Settings2, Plus, Trash2, CircleX, Armchair, ArrowLeft } from 'lucide-react'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import DataTable from '../components/ui/DataTable'
import { orderTypes } from '../data/mockOrders'
import { cancelOrder, confirmOrderReceived, occupiesTable, orderTableId, releaseTable, removeTable, saveOrder, saveTable } from '../services/orderService'
import { contains, dateLabel, money, total } from '../utils/format'

const initial = { type: orderTypes[0], table: '', name: '', note: '' }
const emptyDraft = { query: '', category: '', lines: [], form: initial }
const productIcons = { 'iced-tea': Coffee, 'mineral-water': Droplet, 'melted-cheese': Sandwich, egg: Egg, 'extra-sauce': Soup }
const orderTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Makassar' })
const formatOrderTime = value => orderTime.format(new Date(value)) + ' WITA'

function MenuCard({ product, onAdd }) {
  const [photoFailed, setPhotoFailed] = useState(false)
  const Icon = productIcons[product.id] ?? Beef
  return <form className="panel menu-card" onSubmit={event => {
    event.preventDefault()
    onAdd(product, Object.fromEntries(new FormData(event.currentTarget)))
  }}>
    <div className="menu-card-heading">
      {product.photo && !photoFailed
        ? <img className="menu-photo" src={product.photo} alt="" loading="lazy" decoding="async" onError={() => setPhotoFailed(true)} />
        : <div className="menu-placeholder" aria-hidden="true"><span><Icon size={23} /></span></div>}
      <div><h3>{product.name}</h3><p className="orange font-bold">{money(product.price)}</p></div>
    </div>
    {product.options?.map(option => <fieldset key={option.key} className="min-w-0">
      <legend className="mb-1 text-sm font-semibold">{option.name}</legend>
      <div className="menu-variants">
        {option.values.map(value => <label key={value} className="cashier-option">
          <input className="sr-only" type="radio" name={option.key} value={value} required />
          <span>{value}</span>
        </label>)}
      </div>
    </fieldset>)}
    <Button type="submit" className="menu-add" variant="secondary" aria-label={'Tambah ' + product.name}><Plus size={16} aria-hidden="true" />Tambah</Button>
  </form>
}

export default function Kasir() {
  const { data, run, notify } = useDemo()
  const { cashierDraft, setCashierDraft } = useOutletContext()
  const { query, category, lines, form } = cashierDraft ?? emptyDraft
  const [cancel, setCancel] = useState(null)
  const [receiving, setReceiving] = useState(null)
  const [managingTables, setManagingTables] = useState(false)
  const [editingTable, setEditingTable] = useState(null)
  const [tableName, setTableName] = useState('')
  const [deletingTable, setDeletingTable] = useState(null)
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
  const occupiedTables = new Set(data.orders.filter(occupiesTable).map(orderTableId))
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
    <Heading title="Kasir — Input Pesanan"><Link className="button primary" to="menu"><Settings2 size={18} aria-hidden="true" />Atur menu</Link></Heading>
    <div className="cashier-container"><div className="cashier-layout">
      <Panel title="Pilih menu" className="cashier-menu-panel">
        <Input aria-label="Cari menu" placeholder="Cari menu..." value={query} onChange={event => update('query', event.target.value)} type="search" />
        <div className="actions my-4">{['', ...categories].map(value => <Button key={value} variant={category === value ? 'primary' : 'secondary'} onClick={() => update('category', value)} aria-pressed={category === value}>{value || 'Semua Menu'}</Button>)}</div>
        <div className="cashier-menu-list" tabIndex={0} aria-label="Daftar menu">
          {!products.length && <p className="empty">Menu tidak ditemukan.</p>}
          {categories.map(name => {
            const categoryProducts = products.filter(product => product.category === name)
            if (!categoryProducts.length) return null
            return <section key={name} className="menu-category">
              <h3 className="menu-category-title">{name}</h3>
              <div className="menu-grid">{categoryProducts.map(product => <MenuCard key={product.id} product={product} onAdd={add} />)}</div>
            </section>
          })}
        </div>
      </Panel>
      <Panel title="Pesanan aktif">
        <div className="actions" role="group" aria-label="Jenis pesanan">
          {orderTypes.map(type => <Button key={type} variant={form.type === type ? 'primary' : 'secondary'} aria-pressed={form.type === type} onClick={() => update('form', previous => ({ ...previous, type, table: type === previous.type ? previous.table : '' }))}>{type}</Button>)}
        </div>
        <form onSubmit={submit} className="form-grid mt-4">
          {!visibleLines.length && <p className="empty">Tambahkan menu untuk memulai pesanan.</p>}
          {visibleLines.map(line => <section key={line.key} className={`soft order-line ${line.leaving ? 'order-line-leaving' : ''}`} inert={line.leaving || undefined}><strong>{line.name}</strong>
            {Object.keys(line.selections).length > 0 && <small>{Object.values(line.selections).join(' · ')}</small>}
            <div className="heading mt-3">
            <Button variant="danger-outline" className="compact" onClick={() => quantity(line.key, 0)}><Trash2 size={16} aria-hidden="true" />Hapus</Button>
            <div className="actions"><Button variant="secondary" aria-label={'Kurangi ' + line.name} onClick={() => quantity(line.key, line.quantity - 1)}>−</Button><span className="order-quantity" key={line.quantity}>{line.quantity}</span><Button variant="secondary" aria-label={'Tambah ' + line.name} onClick={() => quantity(line.key, line.quantity + 1)}>+</Button></div>
          </div></section>)}
          <div className="heading"><p>Ringkasan pesanan</p><strong aria-live="polite">{lines.length} pilihan • {total(lines, row => row.quantity)} item</strong></div>
          {form.type === orderTypes[0] && <fieldset>
            <legend className="mb-2 text-sm font-semibold">Pilih meja</legend>
            <Button variant="secondary" className="compact mb-2" onClick={() => { setEditingTable(null); setTableName(''); setManagingTables(true) }}>Atur meja</Button>
            {!data.tables.length && <p className="empty">Belum ada meja. Tambahkan melalui Atur meja.</p>}
            <div className="cashier-tables">
              {data.tables.map(table => {
                const occupied = occupiedTables.has(table.id)
                return <label key={table.id} className="cashier-option">
                  <input className="sr-only" type="radio" name="table" disabled={occupied} required {...field('table')} value={table.id} checked={form.table === table.id && !occupied} />
                  <span>{table.name}<small>{occupied ? 'Terisi' : 'Kosong'}</small></span>
                </label>
              })}
            </div>
          </fieldset>}
          <Input label="Nama pemesan (opsional)" placeholder="Masukkan nama pemesan" maxLength={100} {...field('name')} />
          <Input multiline label="Catatan pesanan (opsional)" placeholder="Contoh: tanpa pedas, saus terpisah" maxLength={500} {...field('note')} />
          <Button type="submit" loading={saving} disabled={!lines.length}>Simpan Pesanan</Button>
          <Button variant="danger-outline" onClick={() => setCancel({})}><CircleX size={16} aria-hidden="true" />Batalkan pesanan</Button>
        </form>
      </Panel>
    </div></div>
    <Panel title="Riwayat pesanan"><DataTable rows={data.orders} columns={[
      ['Pesanan', row => row.id],
      ['Waktu pesanan', row => row.createdAt ? formatOrderTime(row.createdAt) : <>{dateLabel(row.date)}<small>Jam belum tersedia</small></>],
      ['Pemesan', row => row.name || '—'],
      ['Jenis pesanan', row => row.type],
      ['Meja', row => row.table || '—'],
      ['Isi pesanan', row => <ul className="grid gap-1">{row.items.map((item, index) => <li key={index}>
        {item.quantity} × {item.name}
        {!!item.options?.length && <small>{item.options.map(option => option.value).join(' · ')}</small>}
      </li>)}</ul>],
      ['Status', row => <>{row.status === 'Tersimpan' && row.receivedAt ? 'Diterima pembeli' : row.status}{row.receivedAt && <small>Dikonfirmasi {row.receivedBy} · {formatOrderTime(row.receivedAt)}</small>}{row.cancellation && <>
        <small>{row.cancellation.name} · {formatOrderTime(row.cancellation.at)}</small>
        <small>Alasan: {row.cancellation.reason}</small>
      </>}</>],
      ['Pilihan', row => row.status === 'Tersimpan' && <div className="actions">
        {!row.receivedAt && <Button variant="secondary" className="compact" onClick={() => setReceiving(row)}>Tandai diterima</Button>}
        {occupiesTable(row) && <Button variant="secondary" className="compact" onClick={() => run(() => releaseTable(row.id), 'Meja kembali kosong.')}><Armchair size={16} aria-hidden="true" />Kosongkan meja</Button>}
        <Button variant="danger-outline" className="compact" onClick={() => { setCancelReason(''); setCancel(row) }}><CircleX size={16} aria-hidden="true" />Batalkan</Button>
      </div>],
    ]} /></Panel>
    {saved && <Modal title="Pesanan berhasil disimpan" onClose={() => setSaved(false)}><Button onClick={() => setSaved(false)}>Selesai</Button></Modal>}
    {managingTables && <Modal title="Atur meja" onClose={() => setManagingTables(false)}>
      <form className="grid gap-3" onSubmit={event => {
        event.preventDefault()
        if (run(() => saveTable(tableName, editingTable), editingTable ? 'Nama meja diperbarui.' : 'Meja ditambahkan.')) {
          setEditingTable(null)
          setTableName('')
        }
      }}>
        <Input label={editingTable ? 'Ubah nama meja' : 'Nama meja baru'} value={tableName} onChange={event => setTableName(event.target.value)} required maxLength={40} placeholder="Contoh: Meja teras" />
        <div className="actions"><Button type="submit">{!editingTable && <Plus size={16} aria-hidden="true" />}{editingTable ? 'Simpan nama' : 'Tambah meja'}</Button>{editingTable && <Button variant="secondary" onClick={() => { setEditingTable(null); setTableName('') }}>Batal ubah</Button>}</div>
      </form>
      <ul className="grid gap-2 mt-5">{data.tables.map(table => <li key={table.id} className="soft">
        <div className="heading"><div><strong>{table.name}</strong><small>{occupiedTables.has(table.id) ? 'Terisi' : 'Kosong'}</small></div>
          <div className="actions"><Button variant="secondary" className="compact" onClick={() => { setEditingTable(table.id); setTableName(table.name) }}>Ubah nama</Button>
            <Button variant="danger-outline" className="compact" disabled={occupiedTables.has(table.id)} onClick={() => setDeletingTable(table)}>Hapus</Button></div>
        </div>
      </li>)}</ul>
    </Modal>}
    {deletingTable && <Modal title="Hapus meja" onClose={() => setDeletingTable(null)}>
      <p>Hapus {deletingTable.name} dari daftar meja?</p>
      <div className="actions mt-5"><Button variant="secondary" onClick={() => setDeletingTable(null)}>Kembali</Button>
        <Button variant="danger-button" onClick={() => {
          if (run(() => removeTable(deletingTable.id), 'Meja dihapus.')) {
            if (form.table === deletingTable.id) update('form', previous => ({ ...previous, table: '' }))
            if (editingTable === deletingTable.id) { setEditingTable(null); setTableName('') }
            setDeletingTable(null)
          }
        }}>Hapus meja</Button></div>
    </Modal>}
    {receiving && <Modal title="Konfirmasi pesanan diterima" onClose={() => setReceiving(null)}>
      <p>Apakah pesanan {receiving.id} sudah diterima oleh pembeli?</p>
      <div className="actions mt-5">
        <Button variant="secondary" onClick={() => setReceiving(null)}>Kembali</Button>
        <Button onClick={() => { if (run(() => confirmOrderReceived(receiving.id), 'Pesanan sudah diterima pembeli.')) setReceiving(null) }}>Ya, sudah diterima</Button>
      </div>
    </Modal>}
    {cancel && <Modal title="Batalkan pesanan" onClose={() => setCancel(null)}>
      <form className="grid gap-4" onSubmit={confirmCancellation}>
        <p>{cancel.id ? 'Batalkan pesanan ' + cancel.id + '?' : 'Kosongkan pesanan aktif?'}</p>
        {cancel.id && <Input multiline label="Alasan pembatalan" required maxLength={250} value={cancelReason} onChange={event => setCancelReason(event.target.value)} />}
        <div className="actions">
          <Button variant="secondary" onClick={() => setCancel(null)}><ArrowLeft size={16} aria-hidden="true" />Kembali</Button>
          <Button type="submit" variant="danger-button" disabled={Boolean(cancel.id) && !cancelReason.trim()}><CircleX size={16} aria-hidden="true" />Batalkan pesanan</Button>
        </div>
      </form>
    </Modal>}
  </>
}
