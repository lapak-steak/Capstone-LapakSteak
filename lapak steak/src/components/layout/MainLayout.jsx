import { useEffect, useState } from 'react'
import { Outlet, Navigate, useLocation } from 'react-router-dom'
import Sidebar from './Sidebar'
import Topbar from './Topbar'
import { useDemo } from '../../context/DemoContext.js'
import { canOpen, OWNER } from '../../services/access'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import { usePageEntrance } from '../../hooks/usePageEntrance'

export default function MainLayout() {
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  const [welcomeDismissed, setWelcomeDismissed] = useState(false)
  useEffect(() => {
    if (!open) return
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setOpen(false)
        document.getElementById('navigation-toggle')?.focus()
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [open])
  const { session, logout } = useDemo()
  const { pathname } = useLocation()
  const content = usePageEntrance(pathname)
  const [cashierDraft, setCashierDraft] = useState(null)
  if (!session) return <Navigate to="/login" replace />
  if (!canOpen(session, pathname)) return <Navigate to="/kasir" replace />
  return <div className={`shell ${open ? 'sidebar-open' : 'sidebar-closed'}`}>
    {open && <button className="scrim lg:hidden" aria-label="Tutup navigasi" onClick={() => setOpen(false)} />}
    <Sidebar open={open} onClose={() => setOpen(false)} onNavigate={() => { if (window.matchMedia('(max-width: 1023px)').matches) setOpen(false) }} session={session} onLogout={logout} />
    <div className="workspace">
      <Topbar menuOpen={open} onMenu={() => setOpen(!open)} />
      <main>
        <p className="notice" role="status">Login dan pengelolaan pengguna terhubung ke backend. Data operasional masih menggunakan data demo di browser.</p>
        <div ref={content} className="route-content">
          <Outlet context={{ cashierDraft, setCashierDraft }} />
        </div>
      </main>
    </div>
    {pathname === '/' && session.role === OWNER && !welcomeDismissed && <Modal title={`Halo, ${session.name}!`} onClose={() => setWelcomeDismissed(true)}>
      <p>Selamat datang di Lapak Steak. Pantau stok dan kebutuhan belanja dari Beranda.</p>
      <Button className="mt-4" onClick={() => setWelcomeDismissed(true)}>Lanjut ke Beranda</Button>
    </Modal>}
  </div>
}
