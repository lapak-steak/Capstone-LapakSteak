import { ArrowLeft } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Button from './Button'
import Input from './Input'
import { Heading, Panel } from './Screen'

export default function RecordEditor({ title, section, back, fields, record, onSave, continueAction, summary, children, submitLabel = 'Simpan', pending = false, compact = false, formError }) {
  const [submission, setSubmission] = useState(null)
  const lock = useRef(false)
  const busy = submission !== null || pending
  async function submit(event) {
    event.preventDefault()
    if (lock.current || pending) return
    const form = event.currentTarget
    const values = Object.fromEntries(new FormData(form))
    const continueEntry = continueAction && event.nativeEvent.submitter?.value === 'continue'
    lock.current = true
    setSubmission(continueEntry ? 'continue' : 'save')
    try { await (continueEntry ? continueAction.onSave : onSave)(values, form) }
    finally { lock.current = false; setSubmission(null) }
  }
  return <div className="subscreen"><Heading title={title} subtitle={compact ? undefined : section}>{!compact && <Link className="button secondary" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link>}</Heading>
    <div className={summary ? 'grid items-start gap-6 md:grid-cols-[1.65fr_1fr]' : 'grid'}>
      <Panel title={section}>
        {onSave ? <form className="grid gap-5 sm:grid-cols-2" onSubmit={submit}>
          {fields.map(({ key, label, initial, display, wide, ...props }) => <Input key={key} name={key} label={label} className={wide || props.multiline ? 'sm:col-span-2' : ''} defaultValue={props.type === 'file' || props.value !== undefined ? undefined : record?.[key] ?? initial ?? ''} {...props} />)}
          {formError && <p className="danger sm:col-span-2" role="alert">{formError}</p>}
          <div className="actions justify-end sm:col-span-2">
            <Link className="button secondary" to={back}>Batal</Link>
            <Button type="submit" disabled={busy} loading={pending || submission === 'save'} aria-label={pending || submission === 'save' ? 'Menyimpan' : undefined}>{submitLabel}</Button>
            {continueAction && <Button type="submit" value="continue" variant="secondary" disabled={busy} loading={submission === 'continue'}>
              {continueAction.label}
            </Button>}
          </div>
        </form> : <><dl className="grid gap-4">{fields.map(({ key, label, display }) => {
          const value = display ? display(record[key], record) : record[key]
          return <div key={key}><dt className="text-sm text-slate-600">{label}</dt><dd className="font-semibold">{value == null || value === '' ? '—' : value}</dd></div>
        })}</dl>{children}</>}
      </Panel>
      {summary && <Panel title="Ringkasan">{summary}</Panel>}
    </div>
  </div>
}
