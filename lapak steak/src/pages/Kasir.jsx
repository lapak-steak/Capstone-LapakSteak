import { useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { Settings2, Plus, Trash2, CircleX, ArrowLeft, CheckCheck, ShoppingBasket, ChevronDown, ChevronLeft, ChevronRight, Flame, Snowflake } from 'lucide-react'
import { useDemo } from '../context/DemoContext.js'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import { orderTypes } from '../data/mockOrders'
import { drinkTemperature } from '../data/mockProducts'
import { confirmOrderReceived, saveOrder } from '../services/orderService'
import { contains, dateLabel, money, orderValue, total } from '../utils/format'

const initial = { type: orderTypes[0], name: '', note: '' }
const emptyDraft = { query: '', category: '', lines: [], form: initial }
const orderTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Makassar' })
const formatOrderTime = value => orderTime.format(new Date(value)) + ' WITA'
const ordersPerPage = 5
const historyTone = { Tersimpan: 'orange', Diterima: 'green', Dibatalkan: 'danger' }
const temperatureLabel = value => ({ Panas: 'Hot', Es: 'Ice' })[value] ?? value
const selectionLabel = (key, value) => key === drinkTemperature.key ? temperatureLabel(value) : value

function MenuCard({ product, onAdd, onChooseTemperature }) {
  const heading = <span className="menu-card-heading">
    <strong>{product.name}</strong><span className="menu-card-price">{money(product.price)}</span>
  </span>
  const category = product.category?.toLowerCase()
  const addIcon = <span className="menu-add-icon" aria-hidden="true"><Plus size={16} /></span>
  const chooseTemperature = category === 'minuman' && product.options?.length === 1 && product.options[0].key === drinkTemperature.key
  if (chooseTemperature || (['minuman', 'add-ons'].includes(category) && !product.options?.length)) {
    return <div className="panel menu-card menu-card-direct">
      {heading}
      <Button variant="text" className="menu-add"
        aria-haspopup={chooseTemperature ? 'dialog' : undefined}
        aria-label={chooseTemperature ? 'Pilih penyajian ' + product.name : 'Tambah ' + product.name + ' ke pesanan'}
        onClick={() => chooseTemperature ? onChooseTemperature(product) : onAdd(product, {})}>
        {addIcon}
      </Button>
    </div>
  }
  return <form className="panel menu-card menu-card-options" onSubmit={event => {
    event.preventDefault()
    onAdd(product, Object.fromEntries(new FormData(event.currentTarget)))
  }}>
    {heading}
    {product.options?.map(option => <fieldset key={option.key} className="min-w-0">
      <legend className="menu-option-label">{option.name}</legend>
      <div className="menu-variants">
        {option.values.map(value => <label key={value} className="cashier-option">
          <input className="sr-only" type="radio" name={option.key} value={value} required />
          <span>{value}</span>
        </label>)}
      </div>
    </fieldset>)}
    <Button type="submit" className="menu-add" variant="text" aria-label={'Tambah ' + product.name}>
      {addIcon}
    </Button>
  </form>
}

function OrderHistory({ orders, onReceive }) {
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(orders.length / ordersPerPage))
  const currentPage = Math.min(page, pages)
  const start = (currentPage - 1) * ordersPerPage
  const visibleOrders = orders.slice(start, start + ordersPerPage)

  return <Panel title="Riwayat pesanan">
    {!visibleOrders.length && <p className="empty">Belum ada pesanan.</p>}
    <div className="order-history-list" key={currentPage}>
      {visibleOrders.map(order => {
        const status = order.status === 'Tersimpan' && order.receivedAt ? 'Diterima' : order.status
        const tone = historyTone[status] ?? 'neutral'
        return <details className="order-history-row" name="riwayat-pesanan" key={order.id}>
          <summary className="order-history-summary">
            <span className="order-history-meta">
              <strong>{order.id}</strong>
              <small>{order.type}{' · '}<time dateTime={order.createdAt ?? order.date}>{order.createdAt ? formatOrderTime(order.createdAt) : dateLabel(order.date)}</time></small>
            </span>
            <span className="order-history-total">
              <strong>{money(orderValue(order))}</strong>
              <Badge tone={tone}>{status}</Badge>
            </span>
            <ChevronDown className="order-history-chevron" size={16} aria-hidden="true" />
          </summary>
          <div className="order-history-detail">
            <div>
              <strong>Isi pesanan</strong>
              <ul className="grid gap-1 mt-2">{order.items.map((item, index) => <li key={index}>
                {item.quantity} × {item.name}
                {!!item.options?.length && <small>{item.options.map(option => selectionLabel(option.key, option.value)).join(' · ')}</small>}
              </li>)}</ul>
            </div>
            <dl className="order-history-info">
              {order.name && <div><dt>Pemesan</dt><dd>{order.name}</dd></div>}
              {order.note && <div><dt>Catatan</dt><dd>{order.note}</dd></div>}
              {order.receivedAt && <div><dt>Diterima pembeli</dt><dd>{[order.receivedBy, formatOrderTime(order.receivedAt)].filter(Boolean).join(' · ')}</dd></div>}
              {order.cancellation && <div><dt>Alasan pembatalan</dt><dd>{order.cancellation.reason}<small>{order.cancellation.name} · {formatOrderTime(order.cancellation.at)}</small></dd></div>}
            </dl>
            {order.status === 'Tersimpan' && !order.receivedAt && <div className="actions order-history-actions">
              <Button variant="secondary" onClick={() => onReceive(order)}><CheckCheck size={18} aria-hidden="true" />Tandai diterima</Button>
            </div>}
          </div>
        </details>
      })}
    </div>
    {pages > 1 && <nav className="order-history-pagination" aria-label="Halaman riwayat pesanan">
      <Button variant="secondary" className="table-action-icon" aria-label="Halaman sebelumnya" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={18} aria-hidden="true" /></Button>
      <small aria-live="polite">{start + 1}–{start + visibleOrders.length} dari {orders.length} pesanan</small>
      <Button variant="secondary" className="table-action-icon" aria-label="Halaman berikutnya" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}><ChevronRight size={18} aria-hidden="true" /></Button>
    </nav>}
  </Panel>
}

export default function Kasir() {
  const { data, run, notify } = useDemo()
  const { cashierDraft, setCashierDraft } = useOutletContext()
  const { query, category, lines, form } = cashierDraft ?? emptyDraft
  const [cancel, setCancel] = useState(null)
  const [drinkChoice, setDrinkChoice] = useState(null)
  const [receiving, setReceiving] = useState(null)
  function confirmCancellation(event) {
    event.preventDefault()
    reset()
    notify('Pesanan aktif dibatalkan.')
    setCancel(null)
  }
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const saveLock = useRef(false)
  const orderHeading = useRef(null)
  const [leaving, setLeaving] = useState([])
  const timers = useRef(new Set())
  useEffect(() => {
    const running = timers.current
    return () => running.forEach(clearTimeout)
  }, [])
  const available = data.products.filter(row => row.active)
  const categories = [...new Set(available.map(row => row.category))]
  const products = available.filter(row => {
    if (category && row.category !== category) return false
    const variants = (row.options ?? []).flatMap(option => option.key === drinkTemperature.key
      ? option.values.flatMap(value => [value, temperatureLabel(value)])
        .flatMap(label => [row.name + ' ' + label, label + ' ' + row.name])
      : option.values)
    return contains(query, row.name, ...variants)
  })
  const itemCount = total(lines, row => row.quantity)
  const productPrices = new Map(data.products.map(product => [product.id, product.price]))
  const orderTotal = total(lines, row => (productPrices.get(row.id) ?? 0) * row.quantity)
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
  function showOrder() {
    const heading = orderHeading.current
    heading.focus({ preventScroll: true })
    heading.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }
  function submit(event) {
    event.preventDefault()
    if (saveLock.current || lines.length === 0) return
    saveLock.current = true
    setSaving(true)
    const { type, name, note } = form
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      if (run(() => saveOrder({ type, name, note }, lines), 'Pesanan berhasil disimpan.')) { reset(); setSaved(true) }
      saveLock.current = false
      setSaving(false)
    }, 0)
    timers.current.add(timer)
  }
  return <>
    <Heading title="Kasir" className="heading-compact" badge={<Badge tone="neutral">Mode demo</Badge>}>
      <Link className="button primary compact" to="menu"><Settings2 size={16} aria-hidden="true" />Atur menu</Link>
    </Heading>
    <div className="cashier-container"><div className="cashier-layout">
      <Panel title="Pilih menu" className="cashier-menu-panel">
        <Input aria-label="Cari menu" placeholder="Cari menu..." value={query} onChange={event => update('query', event.target.value)} type="search" />
        <div className="actions menu-filters" role="group" aria-label="Kategori menu">{['', ...categories].map(value => <Button key={value} variant={category === value ? 'primary' : 'secondary'} onClick={() => update('category', value)} aria-pressed={category === value}>{value || 'Semua'}</Button>)}</div>
        <div className="cashier-menu-list" tabIndex={0} aria-label="Daftar menu">
          {!products.length && <p className="empty">Menu tidak ditemukan.</p>}
          {categories.map(name => {
            const categoryProducts = products.filter(product => product.category === name)
            if (!categoryProducts.length) return null
            return <section key={name} className="menu-category">
              {!category && <h3 className="menu-category-title">{name}</h3>}
              <div className={['Minuman', 'Add-ons'].includes(name) ? 'menu-list' : 'menu-grid'}>{categoryProducts.map(product => <MenuCard key={product.id} product={product} onAdd={add}
                onChooseTemperature={item => setDrinkChoice({ item, temperature: '' })} />)}</div>
            </section>
          })}
        </div>
      </Panel>
      <Panel className="cashier-order-panel">
        <h2 id="pesanan-aktif" ref={orderHeading} tabIndex={-1}>Pesanan aktif</h2>
        <div className="actions" role="group" aria-label="Jenis pesanan">
          {orderTypes.map(type => <Button key={type} variant={form.type === type ? 'primary' : 'secondary'} aria-pressed={form.type === type} onClick={() => update('form', previous => ({ ...previous, type }))}>{type}</Button>)}
        </div>
        <form onSubmit={submit} className="form-grid mt-4">
          {!visibleLines.length && <p className="empty">Tambahkan menu untuk memulai pesanan.</p>}
          {visibleLines.map(line => <section key={line.key} className={`soft order-line ${line.leaving ? 'order-line-leaving' : ''}`} inert={line.leaving || undefined}><strong>{line.name}</strong>
            {Object.keys(line.selections).length > 0 && <small>{Object.entries(line.selections).map(([key, value]) => selectionLabel(key, value)).join(' · ')}</small>}
            <div className="heading mt-3">
            <Button variant="danger-outline" className="compact" onClick={() => quantity(line.key, 0)}><Trash2 size={16} aria-hidden="true" />Hapus</Button>
            <div className="actions"><Button variant="secondary" aria-label={'Kurangi ' + line.name} onClick={() => quantity(line.key, line.quantity - 1)}>−</Button><span className="order-quantity" key={line.quantity}>{line.quantity}</span><Button variant="secondary" aria-label={'Tambah ' + line.name} onClick={() => quantity(line.key, line.quantity + 1)}>+</Button></div>
          </div></section>)}
          <div className="heading"><p>{itemCount} item</p><strong>Total {money(orderTotal)}</strong></div>
          <Input label="Nama pemesan (opsional)" placeholder="Masukkan nama pemesan" maxLength={100} {...field('name')} />
          <Input multiline label="Catatan pesanan (opsional)" placeholder="Contoh: tanpa pedas, saus terpisah" maxLength={500} {...field('note')} />
          <Button type="submit" loading={saving} disabled={!lines.length}>Simpan Pesanan</Button>
          <Button variant="danger-outline" onClick={() => setCancel({})}><CircleX size={16} aria-hidden="true" />Batalkan pesanan</Button>
        </form>
      </Panel>
    </div></div>
    <div className="cashier-mobile-bar">
      <div className="cashier-mobile-summary" role="status">
        <strong>{money(orderTotal)}</strong><small>{itemCount} item</small>
      </div>
      <Button onClick={showOrder} aria-controls="pesanan-aktif"><ShoppingBasket size={18} aria-hidden="true" />Lihat pesanan</Button>
    </div>
    <OrderHistory key={data.orders[0]?.id} orders={data.orders} onReceive={setReceiving} />
    {drinkChoice && <Modal title={'Penyajian ' + drinkChoice.item.name} onClose={() => setDrinkChoice(null)}>
      <div className="actions drink-variants" role="group" aria-label="Pilihan penyajian">
        {drinkChoice.item.options[0].values.map(value => {
          const TemperatureIcon = value === 'Panas' ? Flame : Snowflake
          const selected = drinkChoice.temperature === value
          return <Button key={value} variant={selected ? 'primary' : 'secondary'} aria-pressed={selected}
            onClick={() => setDrinkChoice({ ...drinkChoice, temperature: value })}>
            <TemperatureIcon size={18} aria-hidden="true" />{temperatureLabel(value)}
          </Button>
        })}
      </div>
      <div className="actions justify-end mt-4">
        <Button disabled={!drinkChoice.temperature} onClick={() => {
          add(drinkChoice.item, { [drinkTemperature.key]: drinkChoice.temperature })
          setDrinkChoice(null)
        }}><Plus size={16} aria-hidden="true" />Tambah</Button>
      </div>
    </Modal>}
    {saved && <Modal title="Pesanan berhasil disimpan" onClose={() => setSaved(false)}><Button onClick={() => setSaved(false)}>Selesai</Button></Modal>}
    {receiving && <Modal title="Konfirmasi pesanan diterima" onClose={() => setReceiving(null)}>
      <p>Apakah pesanan {receiving.id} sudah diterima oleh pembeli?</p>
      <div className="actions mt-5">
        <Button variant="secondary" onClick={() => setReceiving(null)}>Kembali</Button>
        <Button onClick={() => { if (run(() => confirmOrderReceived(receiving.id), 'Pesanan sudah diterima pembeli.')) setReceiving(null) }}>Ya, sudah diterima</Button>
      </div>
    </Modal>}
    {cancel && <Modal title="Batalkan pesanan" onClose={() => setCancel(null)}>
      <form className="grid gap-4" onSubmit={confirmCancellation}>
        <p>Kosongkan pesanan aktif?</p>
        <div className="actions">
          <Button variant="secondary" onClick={() => setCancel(null)}><ArrowLeft size={16} aria-hidden="true" />Kembali</Button>
          <Button type="submit" variant="danger-button"><CircleX size={16} aria-hidden="true" />Batalkan pesanan</Button>
        </div>
      </form>
    </Modal>}
  </>
}
