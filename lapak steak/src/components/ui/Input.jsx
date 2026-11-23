export default function Input({ label, options, multiline, className = '', ...props }) {
  const Control = options ? 'select' : multiline ? 'textarea' : 'input'
  return <label className={`field ${className}`}>
    {label && <span>{label}</span>}
    <Control {...props}>{options?.map(option => <option key={option.id ?? option} value={option.id ?? option}>{option.name ?? option}</option>)}</Control>
  </label>
}
