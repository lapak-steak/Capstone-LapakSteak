import { useCallback, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarClock, CircleCheck, TriangleAlert } from 'lucide-react'
import Button from '../components/ui/Button'
import Confirm from '../components/ui/Confirm'
import DataTable from '../components/ui/DataTable'
import KpiCard from '../components/ui/KpiCard'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import { useDemo } from '../context/DemoContext.js'
import { useApiQuery } from '../hooks/useApiQuery'
import ApiStatus from '../components/ui/ApiStatus'
import { apiError, expiryTime, listBatches, oldestFirst, recordedTime, saveMovement } from '../services/inventoryService'
import { money, number } from '../utils/format'

const filters = [
  ['attention', 'Perlu Perhatian', ['danger', 'orange']],
  ['safe', 'Aman', ['green']],
  ['all', 'Semua Batch', []],
  ['warning', 'Mendekati Batas', ['orange']],
  ['expired', 'Kedaluwarsa', ['danger']],
]
export default function MonitoringFifo() {
  const { ingredients, notify, stockVersion, reloadStock } = useDemo()
  const [params, setParams] = useSearchParams()
  const [selected, , tones] = filters.find(([value]) => value === params.get('status')) ?? filters[0]
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const load = useCallback(signal => listBatches(signal), [stockVersion])
  const batches = useApiQuery(load)
  if (!ingredients.value) return <ApiStatus {...ingredients} label="Memuat bahan baku…" />
  if (!batches.value) return <ApiStatus {...batches} label="Memuat batch stok…" />

  const items = new Map(ingredients.value.map(item => [item.id, item]))
  const rows = batches.value.map(batch => ({ ...batch, item: items.get(batch.itemId) }))
  const visible = rows.filter(row => !tones.length || tones.includes(row.status.tone))
    .sort((a, b) => Date.parse(a.expiryAt) - Date.parse(b.expiryAt) || oldestFirst(a, b))
  const count = tone => rows.filter(row => row.status.tone === tone).length

  function changeFilter(value) {
    const next = new URLSearchParams(params)
    if (value === 'attention') next.delete('status')
    else next.set('status', value)
    setParams(next, { replace: true })
  }

  function batchAction(row) {
    if (row.status.tone !== 'danger') return null
    if (!row.item?.active) return <small>Bahan nonaktif</small>
    return <Button variant="secondary" onClick={() => setAction({ row, requestId: crypto.randomUUID() })}>Catat terbuang</Button>
  }

  async function confirm() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    const { row, requestId } = action
    try {
      await saveMovement({ itemId: row.itemId, type: 'buang', quantity: row.remaining, batchId: row.id, note: 'Dicatat dari Pantau Usia Simpan' }, () => requestId)
      setAction(null)
      reloadStock()
      notify('Catatan stok disimpan.')
    } catch (error) {
      notify(apiError(error), true)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return <>
    <Heading title="Pemantauan Usia Simpan Bahan (FIFO)" subtitle="Gunakan batch paling lama terlebih dahulu. Catat batch kedaluwarsa sebagai bahan terbuang." />
    <section className="summary-kpi-grid" aria-label="Ringkasan usia simpan">
      <KpiCard label="Aman" tone="success" value={count('green')} unit="batch" icon={CircleCheck} detail="Dalam masa simpan" />
      <KpiCard label="Mendekati batas simpan" tone="warning" value={count('orange')} unit="batch" icon={CalendarClock} detail="Perlu dipantau" />
      <KpiCard label="Kedaluwarsa" tone="danger" value={count('danger')} unit="batch" icon={TriangleAlert} detail="Melewati batas simpan" />
    </section>
    <Panel className="fifo-panel">
      <DataTable title="Daftar batch" resetKey={selected} rows={visible}
        empty="Tidak ada batch untuk status ini." columns={[
        ['Bahan Baku', row => <div className="fifo-item">
          <strong>{row.name}</strong>
          <Badge tone={row.status.tone === 'orange' ? 'warning' : row.status.tone}>{row.status.label}</Badge>
        </div>],
        ['Sisa Stok', row => <strong>{number(row.remaining)} {row.unit}</strong>],
        ['Batas Simpan', row => expiryTime(row.expiryAt)],
        ['Tindakan', row => <div className="actions fifo-actions">
          {batchAction(row)}
          <details className="fifo-details">
            <summary>Detail batch<span className="sr-only"> {row.name}</span></summary>
            <dl>
              <div><dt>Tanggal masuk</dt><dd>{recordedTime(row.receivedAt)}</dd></div>
              <div><dt>Jumlah awal</dt><dd>{number(row.initial)} {row.unit}</dd></div>
              {row.item?.location && <div><dt>Lokasi</dt><dd>{row.item.location}</dd></div>}
              <div><dt>Harga modal</dt><dd>{row.price == null ? '—' : money(row.price) + ' / ' + row.unit}</dd></div>
            </dl>
          </details>
        </div>],
      ]}>
        <div className="actions mb-4" role="group" aria-label="Filter status batch">
          {filters.map(([value, label]) => <Button key={value} variant={selected === value ? 'primary' : 'secondary'} aria-pressed={selected === value} onClick={() => changeFilter(value)}>{label}</Button>)}
        </div>
      </DataTable>
    </Panel>
    {action && <Confirm title="Catat bahan terbuang" label="Simpan catatan" busy={busy} onClose={() => setAction(null)} onConfirm={confirm}>
      {action.row.name} · {number(action.row.remaining)} {action.row.unit} · Batas simpan {expiryTime(action.row.expiryAt)}
    </Confirm>}
  </>
}
