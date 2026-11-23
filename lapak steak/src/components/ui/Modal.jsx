import { useEffect, useRef, useId } from 'react'
import { X } from 'lucide-react'

export default function Modal({ title, onClose, children }) {
  const dialog = useRef(null)
  const id = useId()
  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])
  return <dialog ref={dialog} className="interactive-dialog" aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="panel"><div className="heading"><h2 id={id}>{title}</h2><button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}><X size={20} /></button></div>{children}</section>
  </dialog>
}
