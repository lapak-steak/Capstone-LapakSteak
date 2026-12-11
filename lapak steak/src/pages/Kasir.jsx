import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { Settings2, Plus, Trash2, CircleX, ArrowLeft, ShoppingBasket, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useDemo } from '../context/DemoContext.js'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import ApiStatus from '../components/ui/ApiStatus'
import MenuPhoto from '../components/ui/MenuPhoto'
import { useApiQuery, useRequestKey } from '../hooks/useApiQuery'
import { drinkTemperature, listMenus, listOrders, menuCategory, orderTypes, saveOrder } from '../services/orderService'
import { apiError, recordedTime } from '../services/inventoryService'
import { contains, money, total } from '../utils/format'

const initial = { type: orderTypes[0], name: '', note: '' }
const emptyDraft = { query: '', category: '', lines: [], form: initial }
const ordersPerPage = 5
const temperatureLabel = value => ({ Panas: 'Hot', Es: 'Ice', Dingin: 'Ice' })[value] ?? value
const selectionLabel = (key, value) => key === drinkTemperature.key ? temperatureLabel(value) : value

function MenuRow({ product, onAdd, onChooseOptions }) {
  const hasOptions = Boolean(product.options?.length)
  return <li className="menu-row">
    <MenuPhoto url={product.imageUrl} />
    <span className="menu-row-text"><strong>{product.name}</strong>
      <span className="menu-row-meta">{money(product.price)}{!product.active && <small>Nonaktif</small>}</span>
    </span>
    <Button variant="text" className="menu-add" disabled={!product.active} aria-haspopup={product.active && hasOptions ? 'dialog' : undefined}
      aria-label={'Tambah ' + product.name + ' ke pesanan'} onClick={() => hasOptions ? onChooseOptions(product) : onAdd(product, {})}>
      <span className="menu-add-icon" aria-hidden="true"><Plus size={18} /></span>
    </Button>
  </li>
}

function MenuOptions({ product, onAdd, onClose }) {
  const [selections, setSelections] = useState({})
  return <Modal title={product.name} onClose={onClose}>
    <form className="form-grid" onSubmit={event => {
      event.preventDefault()
      onAdd(product, Object.fromEntries(product.options.map(option => [option.key, selections[option.key]])))
      onClose()
    }}>
      {product.options.map(option => <fieldset key={option.key} className="min-w-0">
        <legend className="menu-option-label">{option.name}</legend>
        <div className="menu-variants">
          {option.values.map(value => <label key={value} className="cashier-option">
            <input className="sr-only" type="radio" name={option.key} value={value} required
              checked={selections[option.key] === value} onChange={() => setSelections(previous => ({ ...previous, [option.key]: value }))} />
            <span>{selectionLabel(option.key, value)}</span>
          </label>)}
        </div>
      </fieldset>)}
      <Button type="submit" disabled={product.options.some(option => !selections[option.key])}><Plus size={16} aria-hidden="true" />Tambah ke pesanan</Button>
    </form>
  </Modal>
}

function OrderHistory() {
  const [page, setPage] = useState(1)
  const load = useCallback(signal => listOrders(page, ordersPerPage, signal), [page])
  const history = useApiQuery(load)
  if (!history.value) return <ApiStatus {...history} label="Memuat riwayat pesanan…" />
  const { rows, total, totalPages } = history.value
  const start = (page - 1) * ordersPerPage

  return <Panel title="Riwayat pesanan">
    {!rows.length && <p className="empty">Belum ada pesanan.</p>}
    <div className="order-history-list" key={page}>
      {rows.map(order => {
        return <details className="order-history-row" name="riwayat-pesanan" key={order.id}>
          <summary className="order-history-summary">
            <span className="order-history-meta">
              <strong title={order.id}>POS-{order.id.slice(0, 8).toUpperCase()}</strong>
              <small>{order.type}{' · '}<time dateTime={order.createdAt}>{recordedTime(order.createdAt)}</time></small>
            </span>
            <span className="order-history-total">
              <strong>{money(order.total)}</strong>
              <Badge tone={order.receivedAt ? 'green' : 'neutral'}>{order.receivedAt ? 'Diterima' : 'Tersimpan'}</Badge>
            </span>
            <ChevronDown className="order-history-chevron" size={16} aria-hidden="true" />
          </summary>
          <div className="order-history-detail">
            <div>
              <strong>Isi pesanan</strong>
              <ul className="grid gap-1 mt-2">{order.items.map((item, index) => <li key={index}>
                {item.quantity} × {item.name}
                {!!item.options.length && <small>{item.options.map(([key, value]) => selectionLabel(key, value)).join(' · ')}</small>}
              </li>)}</ul>
            </div>
            <dl className="order-history-info">
              {order.name && <div><dt>Pemesan</dt><dd>{order.name}</dd></div>}
              {order.note && <div><dt>Catatan</dt><dd>{order.note}</dd></div>}
              {order.receivedAt && <div><dt>Diterima pembeli</dt><dd>{recordedTime(order.receivedAt)}</dd></div>}
            </dl>
          </div>
        </details>
      })}
    </div>
    {(totalPages > 1 || page > 1) && <nav className="order-history-pagination" aria-label="Halaman riwayat pesanan">
      <Button variant="secondary" className="table-action-icon" aria-label="Halaman sebelumnya" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft size={18} aria-hidden="true" /></Button>
      <small aria-live="polite">{rows.length ? (start + 1) + '–' + (start + rows.length) + ' dari ' + total + ' pesanan' : 'Halaman ' + page}</small>
      <Button variant="secondary" className="table-action-icon" aria-label="Halaman berikutnya" disabled={page >= totalPages} onClick={() => setPage(page + 1)}><ChevronRight size={18} aria-hidden="true" /></Button>
    </nav>}
  </Panel>
}

export default function Kasir() {
  const { notify, reloadStock } = useDemo()
  const menu = useApiQuery(listMenus)
  const [orderVersion, setOrderVersion] = useState(0)
  const requestKey = useRequestKey(orderVersion)
  const { cashierDraft, setCashierDraft } = useOutletContext()
  const { query, category, lines, form } = cashierDraft ?? emptyDraft
  const [cancel, setCancel] = useState(null)
  const [menuChoice, setMenuChoice] = useState(null)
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
  const catalog = menu.value ?? []
  const categories = [...new Set(catalog.map(menuCategory))]
  const activeCategory = categories.includes(category) ? category : ''
  const products = catalog.filter(row => {
    if (activeCategory && menuCategory(row) !== activeCategory) return false
    const variants = (row.options ?? []).flatMap(option => option.key === drinkTemperature.key
      ? option.values.flatMap(value => [value, temperatureLabel(value)])
        .flatMap(label => [row.name + ' ' + label, label + ' ' + row.name])
      : option.values)
    return contains(query, row.name, ...variants)
  })
  const itemCount = total(lines, row => row.quantity)
  const productPrices = new Map(catalog.filter(product => product.active).map(product => [product.id, product.price]))
  const unavailable = menu.value && lines.some(line => !productPrices.has(line.id))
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
    if (!productPrices.has(product.id)) return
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
  async function submit(event) {
    event.preventDefault()
    if (saveLock.current || lines.length === 0 || !menu.value || unavailable) return
    saveLock.current = true
    setSaving(true)
    try {
      await saveOrder(form, lines, requestKey)
      reset()
      setOrderVersion(version => version + 1)
      reloadStock()
      setSaved(true)
    } catch (error) {
      notify(apiError(error), true)
      if (['MENU_INACTIVE', 'MENU_NOT_FOUND'].includes(error.response?.data?.code)) menu.reload()
    } finally {
      saveLock.current = false
      setSaving(false)
    }
  }
  return <>
    <Heading title="Kasir" className="heading-compact">
      <Link className="button primary compact" to="menu"><Settings2 size={16} aria-hidden="true" />Atur menu</Link>
    </Heading>
    <fieldset disabled={saving} className="cashier-container"><div className="cashier-layout">
      <Panel title="Pilih menu" className="cashier-menu-panel">
        <Input aria-label="Cari menu" placeholder="Cari menu..." value={query} onChange={event => update('query', event.target.value)} type="search" />
        <div className="actions menu-filters" role="group" aria-label="Kategori menu">{['', ...categories].map(value => <Button key={value}
          variant={activeCategory === value ? 'primary' : 'secondary'} onClick={() => update('category', value)} aria-pressed={activeCategory === value}>{value || 'Semua'}</Button>)}</div>
        {!menu.value ? <ApiStatus {...menu} label="Memuat menu…" /> : products.length ? (
          <ul className="cashier-menu-list" aria-label="Daftar menu">
            {products.map(product => <MenuRow key={product.id} product={product} onAdd={add} onChooseOptions={setMenuChoice} />)}
          </ul>
        ) : <p className="empty">Menu tidak ditemukan.</p>}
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
          {unavailable && <p className="danger" role="alert">Hapus menu yang sudah tidak tersedia dari pesanan sebelum menyimpan.</p>}
          <Button type="submit" loading={saving} disabled={!lines.length || !menu.value || unavailable}>Simpan Pesanan</Button>
          <Button variant="danger-outline" onClick={() => setCancel({})}><CircleX size={16} aria-hidden="true" />Batalkan pesanan</Button>
        </form>
      </Panel>
    </div></fieldset>
    <div className="cashier-mobile-bar">
      <div className="cashier-mobile-summary" role="status">
        <strong>{money(orderTotal)}</strong><small>{itemCount} item</small>
      </div>
      <Button onClick={showOrder} aria-controls="pesanan-aktif"><ShoppingBasket size={18} aria-hidden="true" />Lihat pesanan</Button>
    </div>
    <OrderHistory key={orderVersion} />
    {menuChoice && <MenuOptions product={menuChoice} onAdd={add} onClose={() => setMenuChoice(null)} />}
    {saved && <Modal title="Pesanan berhasil disimpan" onClose={() => setSaved(false)}><Button onClick={() => setSaved(false)}>Selesai</Button></Modal>}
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
