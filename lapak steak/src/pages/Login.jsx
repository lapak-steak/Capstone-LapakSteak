import { useState } from 'react'
import { Eye, EyeOff, LockKeyhole, LogIn, User } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import { EMPLOYEE } from '../services/access'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import { useDemo } from '../context/DemoContext.js'

export default function Login() {
  const { session, login } = useDemo()
  const [visible, setVisible] = useState(false)
  const [help, setHelp] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (session) return <Navigate to={session.role === EMPLOYEE ? '/kasir' : '/'} replace />
  async function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    if (!fields.get('username').trim() || fields.get('password').length < 8) {
      setError('Isi nama pengguna dan kata sandi minimal 8 karakter.')
      return
    }
    setError('')
    setPending(true)
    await login(fields.get('username').trim(), fields.get('password'), fields.has('remember'))
    setPending(false)
  }
  return <main className="login-page">
    <div className="login-shell">
      <div className="login-visual">
        <div className="login-brand">
          <img src="/lapak-steak-logo.png" alt="" />
          <div><strong>Lapak Steak</strong><small>Manajemen Stok</small></div>
        </div>
        <img className="login-dish" src="/login-steak.png" alt="" />
      </div>
      <section className="login-card" aria-labelledby="login-title">
        <h1 id="login-title">Masuk</h1>
        <form onSubmit={submit} className="form-grid">
          <label className="field"><span>Nama pengguna</span><span className="login-input"><User size={18} aria-hidden="true" /><input name="username" placeholder="Masukkan nama pengguna" autoComplete="username" required /></span></label>
          <label className="field"><span>Kata sandi</span><span className="login-input"><LockKeyhole size={18} aria-hidden="true" /><input name="password" placeholder="Masukkan kata sandi" autoComplete="current-password" required type={visible ? 'text' : 'password'} /><button type="button" aria-label={visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button></span></label>
          <div className="heading"><label><input type="checkbox" name="remember" /> Ingat Saya</label><button type="button" className="link" onClick={() => setHelp('Lupa sandi?')}>Lupa sandi?</button></div>
          {error && <p className="danger" role="alert">{error}</p>}
          <Button type="submit" loading={pending}>Masuk {!pending && <LogIn size={18} aria-hidden="true" />}</Button>
        </form>
        <p className="login-help">Belum punya akun? <button type="button" className="link" onClick={() => setHelp('Hubungi pemilik usaha')}>Hubungi pemilik usaha</button></p>
      </section>
    </div>
    {help && <Modal title={help} onClose={() => setHelp('')}>
      {help === 'Hubungi pemilik usaha'
        ? <p>Minta pemilik usaha membuatkan akun agar kamu bisa masuk.</p>
        : <p>Hubungi pemilik usaha untuk bantuan akun dan kata sandi.</p>}
    </Modal>}
  </main>
}
