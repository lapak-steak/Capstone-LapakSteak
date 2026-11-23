import { useEffect, useState } from 'react'
import { Outlet, Navigate, Link, useLocation } from 'react-router-dom'
import Sidebar from './Sidebar'
import Topbar from './Topbar'
import { useDemo } from '../../context/DemoContext.js'
import { canOpen, OWNER } from '../../services/access'
import { Heading, Panel } from '../ui/Screen'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import { usePageEntrance } from '../../hooks/usePageEntrance'

export default function MainLayout() {
  const [open, setOpen] = useState(false)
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
  const allowed = canOpen(session, pathname)
  return <div className="shell">
    {open && <button className="scrim lg:hidden" aria-label="Tutup navigasi" onClick={() => setOpen(false)} />}
    <Sidebar open={open} onClose={() => setOpen(false)} session={session} onLogout={logout} />
    <div className="workspace">
      <Topbar menuOpen={open} onMenu={() => setOpen(!open)} />
      <main>
        <div ref={content} className="route-content">
          {allowed ? <Outlet context={{ cashierDraft, setCashierDraft }} /> : <Panel><Heading title="Akses ditolak" /><p className="my-4">Halaman ini hanya tersedia untuk Pemilik Usaha.</p><Link className="button primary" to="/">Kembali ke Beranda</Link></Panel>}
        </div>
      </main>
    </div>
    {pathname === '/' && session.role === OWNER && !welcomeDismissed && <Modal title={`Halo, ${session.name}!`} onClose={() => setWelcomeDismissed(true)}>
      <p>Selamat datang di Lapak Steak. Pantau stok dan kebutuhan belanja dari Beranda.</p>
      <Button className="mt-4" onClick={() => setWelcomeDismissed(true)}>Lanjut ke Beranda</Button>
    </Modal>}
  </div>
}
