import { LoaderCircle } from 'lucide-react'

export default function Button({ variant = 'primary', className = '', type = 'button', loading = false, disabled, children, ...props }) {
  return <button className={`button ${variant} ${className}`} type={type} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
    {loading && <LoaderCircle className="button-spinner" size={16} aria-hidden="true" />}
    {children}
  </button>
}
