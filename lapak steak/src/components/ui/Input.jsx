import { useId } from 'react'

export default function Input({ label, options, suggestions, currency, multiline, error, className = '', ...props }) {
  const suggestionId = useId()
  const errorId = suggestionId + '-error'
  const Control = options ? 'select' : multiline ? 'textarea' : 'input'
  if (currency) {
    const format = value => {
      const digits = String(value ?? '').replace(/\D/g, '')
      return digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''
    }
    props = { ...props, type: 'text', inputMode: 'numeric', defaultValue: format(props.defaultValue),
      onChange: event => { event.target.value = format(event.target.value) } }
  }
  return <label className={`field ${className}`}>
    {label && <span>{label}</span>}
    <Control {...props} list={suggestions ? suggestionId : undefined} aria-invalid={error ? true : props['aria-invalid']}
      aria-describedby={error ? [props['aria-describedby'], errorId].filter(Boolean).join(' ') : props['aria-describedby']}>
      {options?.map(option => <option key={option.id ?? option} value={option.id ?? option}>{option.name ?? option}</option>)}
    </Control>
    {suggestions && <datalist id={suggestionId}>{suggestions.map(value => <option key={value} value={value} />)}</datalist>}
    {error && <small id={errorId} className="danger" role="alert">{error}</small>}
  </label>
}
