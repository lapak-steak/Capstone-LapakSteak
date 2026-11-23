import { useEffect, useRef, useState } from 'react'
import { DemoContext } from './DemoContext.js'
import * as service from '../services/demoService'

export function DemoProvider({ children }) {
  const [data, setData] = useState(service.getData)
  const [session, setSession] = useState(service.getSession)
  const [feedback, setFeedback] = useState(null)
  const feedbackId = useRef(0)
  function notify(message, error = false) { setFeedback({ message, error, id: ++feedbackId.current }) }
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(null), 4200)
    return () => clearTimeout(timer)
  }, [feedback])
  useEffect(() => {
    const refresh = () => { setData(service.getData()); setSession(service.getSession()) }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])
  function run(action, success) {
    try { setData(action()); setSession(service.getSession()); if (success) notify(success); return true }
    catch (error) { notify(error.message || 'Perubahan gagal disimpan.', true); return false }
  }
  function changeSession(action) {
    try { setSession(action()); return true }
    catch (error) { notify(error.message || 'Penyimpanan sesi tidak tersedia.', true); return false }
  }
  const context = { data, session, notify, run, login: (name, password, remember) => changeSession(() => service.login(name, password, remember)), logout: () => changeSession(service.logout) }
  return <DemoContext.Provider value={context}>{children}{feedback && <div key={feedback.id} className={`toast ${feedback.error ? 'error' : ''}`} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</div>}</DemoContext.Provider>
}
