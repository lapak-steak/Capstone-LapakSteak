import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import Input from '../components/ui/Input'
import ApiStatus from '../components/ui/ApiStatus'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import { useApiQuery } from '../hooks/useApiQuery'
import { getCachedLatestPrediction, getCachedShoppingXai, getLatestPrediction, getXaiRecap } from '../services/shoppingService'
import { getXaiCache, writeXaiCache } from '../services/xaiCache'
import { predictionSourceBadge } from '../utils/predictionDisplay'
import { dateLabel, number } from '../utils/format'

function RecapReason({ item, targetDate }) {
  const [open, setOpen] = useState(() => Boolean(getXaiCache('meta', 'asisten-open')) && Boolean(getCachedShoppingXai(targetDate)))
  const load = useCallback(signal => getXaiRecap(null, targetDate, signal), [targetDate])
  const recap = useApiQuery(open ? load : null)
  const fallbackRecap = recap.value ?? (recap.status === 429 ? getCachedShoppingXai(targetDate) : null)
  const reason = fallbackRecap?.explanations?.find(row => row.ingredient_id === item.id)?.narrative
    || item.reasoning
    || 'Belum ada alasan untuk bahan ini.'

  return <details className="xai-reason" open={open} onToggle={event => {
    const next = event.currentTarget.open
    if (next !== open) setOpen(next)
    writeXaiCache('meta', 'asisten-open', next)
  }}>
    <summary>Lihat alasan lengkap</summary>
    {!open || !fallbackRecap ? <ApiStatus {...recap} label="Memuat alasan…" /> : <>
      {recap.error && <small className="danger" role="alert">Terlalu banyak permintaan. Menampilkan alasan terakhir yang tersimpan.</small>}
      <p>{reason}</p>
      {fallbackRecap.source === 'statistical_fallback' && <small>Rekap berdasarkan estimasi statistik</small>}
    </>}
  </details>
}

export default function AsistenAI() {
  const resource = useApiQuery(getLatestPrediction)
  const prediction = resource.value ?? (resource.status === 429 ? getCachedLatestPrediction() : null)
  const [selected, setSelected] = useState(() => getXaiCache('meta', 'asisten-ingredient') || '')
  const rows = prediction?.rows ?? []
  const item = rows.find(row => row.id === selected) ?? rows.find(row => row.recommended > 0) ?? rows[0]
  const amount = value => number(value) + ' ' + item.unit
  const itemSourceBadge = item ? predictionSourceBadge(item.predictionSource) : null

  return <>
    <Heading title="Rekap XAI" subtitle={prediction?.targetDate ? 'Alasan saran belanja untuk ' + dateLabel(prediction.targetDate) : undefined}>
      <Link className="button secondary" to="/rencana-belanja">Lihat prediksi belanja</Link>
    </Heading>
    {!prediction ? <ApiStatus {...resource} label="Memuat rekap prediksi…" /> : <Panel title="Alasan saran belanja">
      {resource.error && <p className="notice mb-4" role="alert">Terlalu banyak permintaan. Menampilkan data terakhir yang tersimpan.</p>}
      {item ? <>
        <Input className="mb-4 max-w-sm" label="Pilih bahan" options={rows} value={item.id} onChange={event => {
          setSelected(event.target.value)
          writeXaiCache('meta', 'asisten-ingredient', event.target.value)
        }} />
        <div className="xai-result" aria-live="polite">
          <div className="heading">
            <div className="actions">
              <h3>{item.name}</h3>
              {itemSourceBadge && <Badge tone={itemSourceBadge.tone}>{itemSourceBadge.label}</Badge>}
              {prediction.stale && <Badge tone="orange">Data lama</Badge>}
            </div>
            <Badge tone={item.recommended > 0 ? 'orange' : 'green'}>{item.recommended > 0 ? 'Saran beli ' + amount(item.recommended) : 'Stok cukup'}</Badge>
          </div>
          <dl className="xai-numbers">
            <div><dt>Stok saat dihitung</dt><dd>{amount(item.stock)}</dd></div>
            <div><dt>Perkiraan terpakai</dt><dd>{amount(item.usage)}</dd></div>
          </dl>
          <RecapReason key={item.id} item={item} targetDate={prediction.targetDate} />
          {prediction.stale && <small>Stok berubah sejak prediksi dihitung. Perbarui dari halaman Prediksi Belanja untuk menyelaraskan.</small>}
        </div>
      </> : <p className="empty">Belum ada data bahan untuk dijelaskan.</p>}
    </Panel>}
  </>
}
