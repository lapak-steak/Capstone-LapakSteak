import { NavLink } from 'react-router-dom'
import { LogOut, X } from 'lucide-react'
import { navigation } from '../../routes/navigation'
import { canOpen, EMPLOYEE, OWNER } from '../../services/access'

function SidebarLink({ path, label, icon: Icon, compact, onNavigate }) {
  return <NavLink to={path} end={path === '/'} onClick={onNavigate} aria-label={label} title={compact ? label : undefined}>
    <span className="nav-icon"><Icon size={18} aria-hidden="true" /></span><span className="nav-label">{label}</span>
  </NavLink>
}

export default function Sidebar({ open, compact, onClose, onNavigate, onLogout, session }) {
  return <aside id="main-navigation" className={`sidebar ${open ? 'open' : ''}`} aria-label="Navigasi" inert={!open || undefined}>
    <div className="brand">
      <img src="/lapak-steak-logo.webp" alt={compact ? 'Lapak Steak' : ''} />
      <div className="brand-copy">
        <strong className="brand-name">Lapak Steak</strong>
        <small className="brand-caption">Sistem Stok &amp; Kasir</small>
      </div>
      <button type="button" className="icon-button sidebar-mobile-close" aria-label="Tutup menu" onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </div>
    <nav aria-label="Menu utama">{navigation.map(([group, links]) => [group, links.filter(([path]) => canOpen(session, path))]).filter(([, links]) => links.length).map(([group, links]) => <div key={group} className="nav-group">
      {group && <p>{group}</p>}
      {links.map(([path, label, Icon]) => <SidebarLink key={path} path={path} label={label} icon={Icon} compact={compact} onNavigate={onNavigate} />)}
    </div>)}</nav>
    <div className="profile">
      <span className="avatar" aria-hidden="true" title={compact ? session.name : undefined}>{session.name[0].toUpperCase()}</span>
      <div className="profile-copy">
        <strong title={session.name}>{session.name}</strong>
        <small>{session.role === EMPLOYEE ? 'Staf' : (session.role ?? OWNER)}</small>
      </div>
      <button type="button" className="profile-logout" title={compact ? 'Keluar' : undefined} aria-label="Keluar" aria-haspopup="dialog" onClick={onLogout}><LogOut size={19} aria-hidden="true" /></button>
    </div>
  </aside>
}
