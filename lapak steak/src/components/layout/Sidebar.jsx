import { NavLink } from 'react-router-dom'
import { LogOut, X } from 'lucide-react'
import { navigation } from '../../routes/navigation'
import { canOpen } from '../../services/access'

export default function Sidebar({ open, onClose, onNavigate, onLogout, session }) {
  return <aside id="main-navigation" className={`sidebar ${open ? 'open' : ''}`} aria-label="Navigasi" inert={!open || undefined}>
    <div className="brand"><img src="/lapak-steak-logo.png" alt="" /><div><strong>Lapak Steak</strong><small>MANAJEMEN STOK</small></div><button type="button" aria-label="Tutup menu" className="icon-button lg:hidden! ml-auto" onClick={onClose}><X size={18} /></button></div>
    <nav>{navigation.map(([group, links]) => [group, links.filter(([path]) => canOpen(session, path))]).filter(([, links]) => links.length).map(([group, links]) => <div key={group} className="nav-group">
      {group && <p>{group}</p>}
      {links.map(([path, label, Icon]) => <NavLink to={path} end={path === '/'} key={path} onClick={onNavigate}><span className="nav-icon"><Icon size={17} aria-hidden="true" /></span>{label}</NavLink>)}
    </div>)}</nav>
    <div className="profile">
      <span className="avatar" aria-hidden="true">{session.name[0].toUpperCase()}</span>
      <div className="profile-copy">
        <strong title={session.name}>{session.name}</strong>
        <small>{session.role ?? 'Pemilik Usaha'}</small>
      </div>
      <button className="profile-logout" aria-label="Keluar" onClick={onLogout}><LogOut size={19} /></button>
    </div>
  </aside>
}
