import { ArrowLeft } from 'lucide-react'
import Button from './Button'
import Modal from './Modal'

export default function Confirm({ title, children, label = 'Konfirmasi', cancelLabel = 'Kembali', onClose, onConfirm, busy = false }) {
  return <Modal title={title} onClose={() => { if (!busy) onClose() }}><p>{children}</p><div className="actions mt-5"><Button variant="secondary" disabled={busy} onClick={onClose}><ArrowLeft size={16} aria-hidden="true" />{cancelLabel}</Button><Button variant="danger-button" loading={busy} onClick={onConfirm}>{label}</Button></div></Modal>
}
