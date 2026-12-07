import { useRef, useState } from 'react'
import { BellDot, CalendarDays, Menu, Eye } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDemo } from '../../context/DemoContext.js'
import { OWNER } from '../../services/access'
import { number } from '../../utils/format'

export default function Topbar({ onMenu, menuOpen }) {
  const [open, setOpen] = useState(false)
  const notificationButton = useRef(null)
  const { ingredients, session } = useDemo()
  const low = ingredients.value?.filter(item => item.active && item.stock < item.minimum)
  return <header className="topbar" onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      setOpen(false)
      notificationButton.current?.focus()
    }
  }}>
    <button id="navigation-toggle" type="button" className="icon-button mr-auto" onClick={onMenu} aria-label={menuOpen ? 'Tutup menu' : 'Buka menu'} aria-controls="main-navigation" aria-expanded={menuOpen}><Menu size={20} /></button>
    <span className="date"><CalendarDays size={16} aria-hidden="true" />{new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeZone: 'Asia/Makassar' }).format(new Date())}</span>
    {session.role === OWNER && <button ref={notificationButton} className="icon-button" aria-label="Notifikasi" aria-expanded={open} aria-controls={open ? 'notifications' : undefined} onClick={() => setOpen(value => !value)}><BellDot size={20} aria-hidden="true" /></button>}
    {session.role === OWNER && open && <section id="notifications" className="panel notifications" aria-labelledby="notifications-title">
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
    </section>}
  </header>
}
