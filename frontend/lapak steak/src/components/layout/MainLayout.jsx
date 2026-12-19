import { useEffect, useState } from 'react'
import { Outlet, Navigate, useLocation } from 'react-router-dom'
import Sidebar from './Sidebar'
import Topbar from './Topbar'
import Confirm from '../ui/Confirm'
import { useDemo } from '../../context/DemoContext.js'
import { canOpen } from '../../services/access'
import { usePageEntrance } from '../../hooks/usePageEntrance'

const desktopLayout = '(min-width: 1024px)'

export default function MainLayout() {
  const [desktop, setDesktop] = useState(() => window.matchMedia(desktopLayout).matches)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [desktopOpen, setDesktopOpen] = useState(true)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const sidebarOpen = desktop ? desktopOpen : mobileOpen
  const setSidebarOpen = desktop ? setDesktopOpen : setMobileOpen
  const compactSidebar = desktop && !desktopOpen
  useEffect(() => {
    const media = window.matchMedia(desktopLayout)
    function updateLayout(event) {
      setDesktop(event.matches)
      setMobileOpen(false)
    }
    media.addEventListener('change', updateLayout)
    return () => media.removeEventListener('change', updateLayout)
  }, [])
  useEffect(() => {
    if (!sidebarOpen || confirmLogout) return
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setSidebarOpen(false)
        document.getElementById('navigation-toggle')?.focus()
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [sidebarOpen, setSidebarOpen, confirmLogout])
  const { session, logout } = useDemo()
  const { pathname } = useLocation()
  const content = usePageEntrance(pathname)
  const [cashierDraft, setCashierDraft] = useState(null)
  async function handleLogout() {
    setLoggingOut(true)
    try { await logout() }
    finally { setLoggingOut(false) }
  }
  if (!session) return <Navigate to="/login" replace />
  if (!canOpen(session, pathname)) return <Navigate to="/" replace />
  return <div className={`shell ${compactSidebar ? 'sidebar-compact' : ''}`}>
    <a className="skip-link sr-only focus:not-sr-only" href="#main-content">Lewati ke konten utama</a>
    {mobileOpen && <button type="button" className="scrim" aria-label="Tutup navigasi" onClick={() => setMobileOpen(false)} />}
    <Sidebar open={desktop || mobileOpen} compact={compactSidebar} onClose={() => setMobileOpen(false)} onNavigate={() => setMobileOpen(false)}
      session={session} onLogout={() => setConfirmLogout(true)} />
    <div className="workspace">
      <Topbar menuOpen={sidebarOpen} desktop={desktop} onMenu={() => setSidebarOpen(value => !value)} />
      <main id="main-content" tabIndex={-1}>
        <div ref={content} className="route-content">
          <Outlet context={{ cashierDraft, setCashierDraft }} />
        </div>
      </main>
    </div>
    {confirmLogout && <Confirm title="Keluar dari akun?" label="Keluar" cancelLabel="Batal" busy={loggingOut}
      onClose={() => setConfirmLogout(false)} onConfirm={handleLogout}>
      Anda perlu masuk kembali untuk melanjutkan.
    </Confirm>}
  </div>
}
