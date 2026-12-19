import { useCallback, useEffect, useRef, useState } from 'react'
import { DemoContext } from './DemoContext.js'
import * as auth from '../services/authService'
import { listIngredients } from '../services/inventoryService'
import { clearXaiCache } from '../services/xaiCache'
import { useApiQuery } from '../hooks/useApiQuery'
import LoadingState from '../components/ui/LoadingState'
import { CheckCircle2, CircleAlert, Info, TriangleAlert, X } from 'lucide-react'

const feedbackIcons = { success: CheckCircle2, error: CircleAlert, warning: TriangleAlert, info: Info }

export function DemoProvider({ children }) {
  const [session, setSession] = useState(null)
  const [restoring, setRestoring] = useState(true)
  const [feedback, setFeedback] = useState(null)
  const [stockVersion, setStockVersion] = useState(0)
  const accountId = session?.accountId ?? null
  const loadIngredients = useCallback(signal => listIngredients(signal), [accountId, stockVersion])
  const ingredients = useApiQuery(accountId ? loadIngredients : null)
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
    const refresh = event => {
      if (event.storageArea === localStorage && !auth.getAuthSession()) {
        clearXaiCache()
        setSession(null)
      }
    }
    const expired = () => { clearXaiCache(); setSession(null); notify('Sesi berakhir. Silakan masuk kembali.', true) }
    const restoreFromCache = event => {
      if (event.persisted) {
        const restored = auth.getAuthSession()
        if (!restored) clearXaiCache()
        setSession(restored)
      }
    }
    window.addEventListener('storage', refresh)
    window.addEventListener('lapak-steak:session-expired', expired)
    window.addEventListener('pageshow', restoreFromCache)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener('lapak-steak:session-expired', expired)
      window.removeEventListener('pageshow', restoreFromCache)
    }
  }, [])
  async function login(name, password, remember) {
    clearXaiCache()
    try { setSession(await auth.login(name, password, remember)); return true }
    catch (error) {
      const message = error.response?.data?.message
        || (error.code === 'ECONNABORTED'
          ? 'Permintaan masuk terlalu lama (timeout). Silakan coba lagi.'
          : 'Tidak dapat masuk. Pastikan backend berjalan dan alamat API benar.')
      notify(message, true)
      return false
    }
  }
  async function logout() {
    try { await auth.logout() }
    catch { notify('Sesi lokal ditutup, tetapi server tidak dapat dihubungi.', true) }
    finally { clearXaiCache(); setSession(null) }
  }
  function endSession() {
    auth.clearAuthSession()
    clearXaiCache()
    setSession(null)
  }
  function updateSessionName(id, name) {
    const updated = auth.updateSessionName(id, name)
    if (updated) setSession(updated)
  }
  const context = { session, notify, login, logout, endSession, updateSessionName, ingredients, stockVersion, reloadStock }
  const FeedbackIcon = feedback && feedbackIcons[feedback.type]
  if (restoring) return <main className="session-loading"><LoadingState label="Memeriksa sesi…" /></main>
  return <DemoContext.Provider value={context}>{children}{feedback && <div key={feedback.id} className={`toast toast-${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>
    <FeedbackIcon size={20} aria-hidden="true" /><span>{feedback.message}</span>
    <button type="button" className="toast-close" aria-label="Tutup notifikasi" onClick={() => setFeedback(null)}><X size={17} aria-hidden="true" /></button>
  </div>}</DemoContext.Provider>
}
