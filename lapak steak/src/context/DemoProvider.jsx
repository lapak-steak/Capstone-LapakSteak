import { useCallback, useEffect, useRef, useState } from 'react'
import { DemoContext } from './DemoContext.js'
import * as service from '../services/demoService'
import * as auth from '../services/authService'
import { OWNER } from '../services/access'
import { listIngredients } from '../services/inventoryService'
import { useApiQuery } from '../hooks/useApiQuery'
import LoadingState from '../components/ui/LoadingState'
import { CheckCircle2, CircleAlert, Info, TriangleAlert, X } from 'lucide-react'

const feedbackIcons = { success: CheckCircle2, error: CircleAlert, warning: TriangleAlert, info: Info }

export function DemoProvider({ children }) {
  const [data, setData] = useState(service.getData)
  const [session, setSession] = useState(null)
  const [restoring, setRestoring] = useState(true)
  const [feedback, setFeedback] = useState(null)
  const [stockVersion, setStockVersion] = useState(0)
  const ownerId = session?.role === OWNER ? session.accountId : null
  const loadIngredients = useCallback(signal => listIngredients(signal), [ownerId, stockVersion])
  const ingredients = useApiQuery(ownerId ? loadIngredients : null)
  const reloadStock = () => setStockVersion(version => version + 1)
  const feedbackId = useRef(0)
  function notify(message, type = 'success') {
    const tone = type === true ? 'error' : type === false ? 'success' : type
    setFeedback({ message, type: feedbackIcons[tone] ? tone : 'info', id: ++feedbackId.current })
  }
  useEffect(() => {
    let mounted = true
    auth.restoreSession().then(value => { if (mounted) setSession(value) }).catch(error => {
      if (mounted) notify(error.response?.data?.message || 'Tidak dapat memeriksa sesi. Pastikan backend berjalan.', true)
    }).finally(() => { if (mounted) setRestoring(false) })
    return () => { mounted = false }
  }, [])
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(null), feedback.type === 'error' ? 7000 : 5000)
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
  const context = { data, session, notify, run, login, logout, ingredients, stockVersion, reloadStock }
  const FeedbackIcon = feedback && feedbackIcons[feedback.type]
  if (restoring) return <main className="session-loading"><LoadingState label="Memeriksa sesi…" /></main>
  return <DemoContext.Provider value={context}>{children}{feedback && <div key={feedback.id} className={`toast toast-${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>
    <FeedbackIcon size={20} aria-hidden="true" /><span>{feedback.message}</span>
    <button type="button" className="toast-close" aria-label="Tutup notifikasi" onClick={() => setFeedback(null)}><X size={17} aria-hidden="true" /></button>
  </div>}</DemoContext.Provider>
}
