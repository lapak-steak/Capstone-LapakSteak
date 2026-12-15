import { Eye, EyeOff } from 'lucide-react'
import { useId, useState } from 'react'

export default function Input({ label, options, suggestions, currency, multiline, error, hint, revealPassword, className = '', ...props }) {
  const [visible, setVisible] = useState(false)
  const suggestionId = useId()
  const errorId = suggestionId + '-error'
  const hintId = suggestionId + '-hint'
  const inputId = props.id ?? suggestionId + '-input'
  const Control = options ? 'select' : multiline ? 'textarea' : 'input'
  const Field = revealPassword ? 'div' : 'label'
  const passwordLabel = typeof label === 'string' ? label.toLowerCase() : 'kata sandi'
  if (currency) {
    const format = value => {
      const digits = String(value ?? '').replace(/\D/g, '')
      return digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''
    }
    props = { ...props, type: 'text', inputMode: 'numeric', defaultValue: format(props.defaultValue),
      onChange: event => { event.target.value = format(event.target.value) } }
  }
  const describedBy = [props['aria-describedby'], hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined
  const control = <Control {...props} id={inputId} name={props.name ?? inputId} type={revealPassword && visible ? 'text' : props.type}
      list={suggestions ? suggestionId : undefined} aria-invalid={error ? true : props['aria-invalid']} aria-describedby={describedBy}>
      {options?.map(option => <option key={option.id ?? option} value={option.id ?? option}>{option.name ?? option}</option>)}
    </Control>
  return <Field className={`field ${className}`}>
    {label && (revealPassword ? <label htmlFor={inputId}>{label}</label> : <span>{label}</span>)}
    {revealPassword ? <div className="password-field">
      {control}
      <button type="button" aria-controls={inputId} aria-label={`${visible ? 'Sembunyikan' : 'Tampilkan'} ${passwordLabel}`}
        disabled={props.disabled} onClick={() => setVisible(value => !value)}>
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div> : control}
    {suggestions && <datalist id={suggestionId}>{suggestions.map(value => <option key={value} value={value} />)}</datalist>}
    {hint && <small id={hintId}>{hint}</small>}
    {error && <small id={errorId} className="danger" role="alert">{error}</small>}
  </Field>
}
