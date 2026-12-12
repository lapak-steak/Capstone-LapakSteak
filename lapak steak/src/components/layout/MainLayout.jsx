import { useEffect, useState } from 'react'
import { Outlet, Navigate, useLocation } from 'react-router-dom'
import Sidebar from './Sidebar'
import Topbar from './Topbar'
import { useDemo } from '../../context/DemoContext.js'
import { canOpen } from '../../services/access'
import { usePageEntrance } from '../../hooks/usePageEntrance'

export default function MainLayout() {
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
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
  if (!canOpen(session, pathname)) return <Navigate to="/" replace />
  return <div className={`shell ${open ? 'sidebar-open' : 'sidebar-closed'}`}>
    <a className="skip-link sr-only focus:not-sr-only" href="#main-content">Lewati ke konten utama</a>
    {open && <button className="scrim lg:hidden" aria-label="Tutup navigasi" onClick={() => setOpen(false)} />}
    <Sidebar open={open} onClose={() => setOpen(false)} onNavigate={() => { if (window.matchMedia('(max-width: 1023px)').matches) setOpen(false) }} session={session} onLogout={logout} />
    <div className="workspace">
      <Topbar menuOpen={open} onMenu={() => setOpen(!open)} />
      <main id="main-content" tabIndex={-1}>
        <div ref={content} className="route-content">
          <Outlet context={{ cashierDraft, setCashierDraft }} />
        </div>
      </main>
    </div>
  </div>
}
