import { useRef, useState } from 'react'
import { Eye, EyeOff, LockKeyhole, LogIn, ShieldCheck, User, Users } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import { useDemo } from '../context/DemoContext.js'

export default function Login() {
  const { session, login } = useDemo()
  const [visible, setVisible] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const loginLock = useRef(false)
  if (session) return <Navigate to="/" replace />
  async function submit(event) {
    event.preventDefault()
    if (loginLock.current) return
    const fields = new FormData(event.currentTarget)
    if (!fields.get('username').trim() || fields.get('password').length < 8) {
      setError('Isi nama pengguna dan kata sandi minimal 8 karakter.')
      return
    }
    setError('')
    loginLock.current = true
    setPending(true)
    try { await login(fields.get('username').trim(), fields.get('password'), fields.has('remember')) }
    finally { loginLock.current = false; setPending(false) }
  }
  return <main className="login-page">
    <div className="login-shell">
      <div className="login-visual">
        <div className="login-brand">
          <img src="/lapak-steak-logo.webp" alt="" />
          <div><strong>Lapak Steak</strong><small>Sistem Stok &amp; Kasir</small></div>
        </div>
        <img className="login-dish" src="/login-steak.webp" alt="" />
      </div>
      <section className="login-card" aria-labelledby="login-title" aria-describedby="login-intro">
        <h1 id="login-title">Masuk</h1>
        <p id="login-intro" className="login-intro">Gunakan akun dari pemilik usaha.</p>
        <form onSubmit={submit} className="form-grid">
          <label className="field" htmlFor="username"><span>Nama pengguna</span><span className="login-input"><User size={18} aria-hidden="true" /><input id="username" name="username" autoComplete="username" placeholder="Masukkan nama pengguna" required /></span></label>
          <div className="field">
            <label htmlFor="password">Kata sandi</label>
            <div className="login-input">
              <LockKeyhole size={18} aria-hidden="true" />
              <input id="password" name="password" autoComplete="current-password" placeholder="Masukkan kata sandi" required type={visible ? 'text' : 'password'} />
              <button type="button" aria-controls="password" aria-label={visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => setVisible(value => !value)}>
                {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </div>
          </div>
          <label className="login-remember" htmlFor="remember"><input id="remember" type="checkbox" name="remember" />Ingat saya</label>
          {error && <p className="danger" role="alert">{error}</p>}
          <Button type="submit" loading={pending}>Masuk {!pending && <LogIn size={18} aria-hidden="true" />}</Button>
        </form>
        <p className="login-help">Butuh bantuan? <button type="button" className="link" aria-haspopup="dialog" onClick={() => setHelpOpen(true)}>Bantuan masuk</button></p>
      </section>
    </div>
    {helpOpen && <Modal title="Bantuan masuk" className="login-help-dialog" onClose={() => setHelpOpen(false)}>
      <p className="login-help-intro">Belum punya akun atau lupa kata sandi?</p>
      <dl className="grid gap-3">
        <div className="login-help-role">
          <dt><span className="login-help-role-icon"><Users size={18} aria-hidden="true" /></span>Staf</dt>
          <dd>Minta <strong>pemilik usaha</strong> membuatkan akun atau mengatur ulang kata sandi melalui menu <strong>Pengguna</strong>.</dd>
        </div>
        <div className="login-help-role">
          <dt><span className="login-help-role-icon"><ShieldCheck size={18} aria-hidden="true" /></span>Pemilik Usaha</dt>
          <dd>Hubungi <strong>administrator sistem</strong> untuk bantuan pemulihan akun.</dd>
        </div>
      </dl>
    </Modal>}
  </main>
}
