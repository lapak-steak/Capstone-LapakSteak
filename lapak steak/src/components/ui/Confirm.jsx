import { ArrowLeft } from 'lucide-react'
import Button from './Button'
import Modal from './Modal'

export default function Confirm({ title, children, label = 'Konfirmasi', onClose, onConfirm }) {
  return <Modal title={title} onClose={onClose}><p>{children}</p><div className="actions mt-5"><Button variant="secondary" onClick={onClose}><ArrowLeft size={16} aria-hidden="true" />Kembali</Button><Button variant="danger-button" onClick={onConfirm}>{label}</Button></div></Modal>
}
