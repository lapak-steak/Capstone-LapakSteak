import { useEffect, useRef, useId, useState } from 'react'
import { X } from 'lucide-react'

export default function Modal({ title, onClose, children, className = '' }) {
  const dialog = useRef(null)
  const timer = useRef(null)
  const [closing, setClosing] = useState(false)
  const id = useId()
  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => { clearTimeout(timer.current); node.close() }
  }, [])
  function requestClose() {
    if (timer.current) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose()
    setClosing(true)
    timer.current = setTimeout(() => { timer.current = null; setClosing(false); onClose() }, 180)
  }
  return <dialog ref={dialog} className={`interactive-dialog ${className} ${closing ? 'dialog-closing' : ''}`} aria-labelledby={id} onCancel={event => { event.preventDefault(); requestClose() }} onClick={event => { if (event.target === event.currentTarget) requestClose() }}>
    <section className="panel" inert={closing || undefined}><div className="heading"><h2 id={id}>{title}</h2><button type="button" className="icon-button" aria-label="Tutup" onClick={requestClose}><X size={20} /></button></div>{children}</section>
  </dialog>
}
