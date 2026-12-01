import { useEffect, useRef, useState } from 'react'
import { DemoContext } from './DemoContext.js'
import * as service from '../services/demoService'
import * as auth from '../services/authService'

export function DemoProvider({ children }) {
  const [data, setData] = useState(service.getData)
  const [session, setSession] = useState(null)
  const [restoring, setRestoring] = useState(true)
  const [feedback, setFeedback] = useState(null)
  const feedbackId = useRef(0)
  function notify(message, error = false) { setFeedback({ message, error, id: ++feedbackId.current }) }
  useEffect(() => {
    let mounted = true
    auth.restoreSession().then(value => { if (mounted) setSession(value) }).catch(error => {
      if (mounted) notify(error.response?.data?.message || 'Tidak dapat memeriksa sesi. Pastikan backend berjalan.', true)
    }).finally(() => { if (mounted) setRestoring(false) })
    return () => { mounted = false }
  }, [])
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(null), 4200)
    return () => clearTimeout(timer)
  }, [feedback])
  useEffect(() => {
    const refresh = () => { setData(service.getData()); if (!service.getSession()) setSession(null) }
    const expired = () => { setSession(null); notify('Sesi berakhir. Silakan masuk kembali.', true) }
    window.addEventListener('storage', refresh)
    window.addEventListener('lapak-steak:session-expired', expired)
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener('lapak-steak:session-expired', expired) }
  }, [])
  function run(action, success) {
    try { setData(action()); setSession(service.getSession()); if (success) notify(success); return true }
    catch (error) { notify(error.message || 'Perubahan gagal disimpan.', true); return false }
  }
  async function login(name, password, remember) {
    try { setSession(await auth.login(name, password, remember)); return true }
    catch (error) {
      notify(error.response?.data?.message || 'Tidak dapat masuk. Pastikan backend berjalan dan alamat API benar.', true)
      return false
    }
  }
  async function logout() {
    try { await auth.logout() }
    catch { notify('Sesi lokal ditutup, tetapi server tidak dapat dihubungi.', true) }
    finally { setSession(null) }
  }
  const context = { data, session, notify, run, login, logout }
  if (restoring) return <div role="status" className="empty">Memeriksa sesi…</div>
  return <DemoContext.Provider value={context}>{children}{feedback && <div key={feedback.id} className={`toast ${feedback.error ? 'error' : ''}`} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</div>}</DemoContext.Provider>
}
