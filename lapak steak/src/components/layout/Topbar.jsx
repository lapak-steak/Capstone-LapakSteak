import { useCallback, useEffect, useRef, useState } from 'react'
import { BellDot, CalendarDays, Menu, Eye } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDemo } from '../../context/DemoContext.js'
import { useApiQuery } from '../../hooks/useApiQuery'
import { countExpiredBatches } from '../../services/inventoryService'
import { number } from '../../utils/format'

export default function Topbar({ onMenu, menuOpen, desktop }) {
  const [open, setOpen] = useState(false)
  const notificationButton = useRef(null)
  const notificationPanel = useRef(null)
  const { ingredients, session, stockVersion } = useDemo()
  const low = ingredients.value?.filter(item => item.active && item.stock < item.minimum)
  const loadExpired = useCallback(signal => countExpiredBatches(signal), [stockVersion])
  const expired = useApiQuery(open ? loadExpired : null)
  const menuLabels = desktop ? ['Lebarkan sidebar', 'Ciutkan sidebar'] : ['Buka menu', 'Tutup menu']

  useEffect(() => {
    if (!open) return
    function closeOnOutsideClick(event) {
      if (notificationButton.current?.contains(event.target) || notificationPanel.current?.contains(event.target)) return
      setOpen(false)
    }
    document.addEventListener('click', closeOnOutsideClick, true)
    return () => document.removeEventListener('click', closeOnOutsideClick, true)
  }, [open])

  return <header className="topbar" onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      setOpen(false)
      notificationButton.current?.focus()
    }
  }}>
    <button id="navigation-toggle" type="button" className="icon-button mr-auto" onClick={onMenu} aria-label={menuLabels[menuOpen ? 1 : 0]} aria-controls="main-navigation" aria-expanded={menuOpen}><Menu size={20} /></button>
    <span className="date"><CalendarDays size={16} aria-hidden="true" />{new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeZone: 'Asia/Makassar' }).format(new Date())}</span>
    <button ref={notificationButton} className="icon-button" aria-label="Notifikasi" aria-expanded={open} aria-controls={open ? 'notifications' : undefined} onClick={() => setOpen(value => !value)}><BellDot size={20} aria-hidden="true" /></button>
    {open && <section ref={notificationPanel} id="notifications" className="panel notifications" aria-labelledby="notifications-title">
      <h2 id="notifications-title">Notifikasi</h2>
      <div className="notice">
        <strong>Halo, {session.name}!</strong>
        <p>Selamat datang di Lapak Steak.</p>
      </div>
      <h3 className="font-semibold">Stok di bawah batas aman</h3>
      {low?.length ? <ul className="grid gap-2">{low.map(item => <li key={item.id}>
        <div className="soft">
          <strong>{item.name}</strong>
          <small>Sisa {number(item.stock)} {item.unit} · Minimum {number(item.minimum)} {item.unit}</small>
          <Link className="button secondary compact mt-2" onClick={() => setOpen(false)} to={'/bahan-baku/' + item.id}><Eye size={16} aria-hidden="true" />Detail bahan</Link>
        </div>
      </li>)}</ul> : <p>{ingredients.error || (low ? 'Semua stok aman.' : 'Memuat stok…')}</p>}
      <h3 className="font-semibold">Batch kedaluwarsa</h3>
      {expired.value == null ? <p>{expired.error ? 'Data batch belum dapat dimuat.' : 'Memuat batch…'}</p>
        : expired.value === 0 ? <p>Tidak ada batch kedaluwarsa.</p>
          : <div className="actions">
            <p>{number(expired.value)} batch perlu diperiksa.</p>
            <Link className="button secondary compact" onClick={() => setOpen(false)} to="/fifo?status=expired">Lihat batch</Link>
          </div>}
    </section>}
  </header>
}
