import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import Input from '../components/ui/Input'
import ApiStatus from '../components/ui/ApiStatus'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import { useApiQuery } from '../hooks/useApiQuery'
import { getLatestPrediction, getXaiRecap } from '../services/shoppingService'
import { dateLabel, number } from '../utils/format'

function RecapReason({ item, targetDate }) {
  const [open, setOpen] = useState(false)
  const load = useCallback(signal => getXaiRecap(item.id, targetDate, signal), [item.id, targetDate])
  const recap = useApiQuery(open ? load : null)

  return <details className="xai-reason" onToggle={event => { if (event.currentTarget.open) setOpen(true) }}>
    <summary>Lihat alasan lengkap</summary>
    {!open || !recap.value ? <ApiStatus {...recap} label="Memuat alasan…" /> : <>
      <p>{recap.value.reason || item.reasoning || 'Belum ada alasan untuk bahan ini.'}</p>
      {recap.value.source === 'statistical_fallback' && <small>Rekap berdasarkan estimasi statistik</small>}
    </>}
  </details>
}

export default function AsistenAI() {
  const resource = useApiQuery(getLatestPrediction)
  const prediction = resource.value
  const [selected, setSelected] = useState('')
  const rows = prediction?.rows ?? []
  const item = rows.find(row => row.id === selected) ?? rows.find(row => row.recommended > 0) ?? rows[0]
  const amount = value => number(value) + ' ' + item.unit

  return <>
    <Heading title="Rekap XAI" subtitle={prediction?.targetDate ? 'Alasan saran belanja untuk ' + dateLabel(prediction.targetDate) : undefined}>
      <Link className="button secondary" to="/rencana-belanja">Lihat prediksi belanja</Link>
    </Heading>
    {!prediction ? <ApiStatus {...resource} label="Memuat rekap prediksi…" /> : <Panel title="Alasan saran belanja">
      {item ? <>
        <Input className="mb-4 max-w-sm" label="Pilih bahan" options={rows} value={item.id} onChange={event => setSelected(event.target.value)} />
        <div className="xai-result" aria-live="polite">
          <div className="heading">
            <h3>{item.name}</h3>
            <Badge tone={item.recommended > 0 ? 'orange' : 'green'}>{item.recommended > 0 ? 'Saran beli ' + amount(item.recommended) : 'Stok cukup'}</Badge>
          </div>
          <dl className="xai-numbers">
            <div><dt>Stok saat dihitung</dt><dd>{amount(item.stock)}</dd></div>
            <div><dt>Perkiraan terpakai</dt><dd>{amount(item.usage)}</dd></div>
          </dl>
          <RecapReason key={item.id} item={item} targetDate={prediction.targetDate} />
          {prediction.source === 'statistical_fallback' && <small>Estimasi statistik</small>}
          {prediction.stale && <small>Stok berubah sejak prediksi dihitung.</small>}
        </div>
      </> : <p className="empty">Belum ada data bahan untuk dijelaskan.</p>}
    </Panel>}
  </>
}
