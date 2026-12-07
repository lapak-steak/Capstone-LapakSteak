import { useCallback, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Button from '../components/ui/Button'
import Confirm from '../components/ui/Confirm'
import DataTable from '../components/ui/DataTable'
import StatCard from '../components/ui/StatCard'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import { useDemo } from '../context/DemoContext.js'
import { useApiQuery } from '../hooks/useApiQuery'
import ApiStatus from '../components/ui/ApiStatus'
import { OWNER } from '../services/access'
import { apiError, listBatches, oldestFirst, recordedTime, saveMovement } from '../services/inventoryService'
import { money, number } from '../utils/format'

const filters = [
  ['', '', 'Semua Batch'],
  ['expired', 'danger', 'Kedaluwarsa'],
  ['warning', 'orange', 'Mendekati Batas'],
  ['safe', 'green', 'Aman'],
]
export default function MonitoringFifo() {
  const { ingredients, session, notify, stockVersion, reloadStock } = useDemo()
  const [params, setParams] = useSearchParams()
  const [selected, tone] = filters.find(([value]) => value === params.get('status')) ?? filters[0]
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const load = useCallback(signal => listBatches(signal), [stockVersion])
  const batches = useApiQuery(load)
  if (!ingredients.value) return <ApiStatus {...ingredients} label="Memuat bahan baku…" />
  if (!batches.value) return <ApiStatus {...batches} label="Memuat batch stok…" />

  const items = new Map(ingredients.value.map(item => [item.id, item]))
  const rows = batches.value.map(batch => ({ ...batch, item: items.get(batch.itemId) }))
  const nextBatch = new Map()
  for (const row of [...rows].sort(oldestFirst)) {
    if (row.status.tone !== 'danger' && !nextBatch.has(row.itemId)) nextBatch.set(row.itemId, row.id)
  }
  const visible = rows.filter(row => !tone || row.status.tone === tone)
    .sort(oldestFirst)
  const count = tone => rows.filter(row => row.status.tone === tone).length + ' batch'
  const prepare = (row, type, quantity) => setAction({ row, type, quantity, requestId: crypto.randomUUID() })

  function changeFilter(value) {
    const next = new URLSearchParams(params)
    if (value) next.set('status', value)
    else next.delete('status')
    setParams(next, { replace: true })
  }

  function batchAction(row) {
    if (!row.item?.active) return <small>Bahan nonaktif</small>
    if (row.status.tone === 'danger') return <Button variant="secondary" onClick={() => prepare(row, 'buang', row.remaining)}>Catat terbuang</Button>
    if (nextBatch.get(row.itemId) !== row.id) return <small>Tunggu batch sebelumnya</small>

    const quantity = Math.min(row.remaining, row.unit.toLowerCase() === 'kg' ? 0.5 : 1)
    return <Button variant="secondary" onClick={() => prepare(row, 'pakai', quantity)}>Pakai {number(quantity)} {row.unit}</Button>
  }

  async function confirm() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    const { row, type, quantity, requestId } = action
    try {
      await saveMovement({ itemId: row.itemId, type, quantity, batchId: row.id, note: 'Dicatat dari Pantau Usia Simpan' }, () => requestId)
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
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard label="Aman (Hijau)" tone="green" value={count('green')} />
      <StatCard label="Mendekati Batas (Kuning)" tone="warning" value={count('orange')} />
      <StatCard label="Kedaluwarsa (Merah)" tone="danger" value={count('danger')} />
    </div>
    <Panel className="fifo-panel">
      <div className="actions mb-4" role="group" aria-label="Filter status batch">
        {filters.map(([value, , label]) => <Button key={value} variant={selected === value ? 'primary' : 'secondary'} aria-pressed={selected === value} onClick={() => changeFilter(value)}>{label}</Button>)}
      </div>
      <DataTable rows={visible} empty="Tidak ada batch untuk status ini." columns={[
        ['Bahan Baku', row => <div className="fifo-item">
          <strong>{row.name}</strong>
          <Badge tone={row.status.tone === 'orange' ? 'warning' : row.status.tone}>{row.status.label}</Badge>
        </div>],
        ['Sisa Stok', row => <strong>{number(row.remaining)} {row.unit}</strong>],
        ['Batas Simpan', row => recordedTime(row.expiryAt)],
        ['Tindakan', row => <div className="actions fifo-actions">
          {batchAction(row)}
          <details className="fifo-details">
            <summary>Detail batch<span className="sr-only"> {row.name}</span></summary>
            <dl>
              <div><dt>Tanggal masuk</dt><dd>{recordedTime(row.receivedAt)}</dd></div>
              <div><dt>Jumlah awal</dt><dd>{number(row.initial)} {row.unit}</dd></div>
              {row.item?.location && <div><dt>Lokasi</dt><dd>{row.item.location}</dd></div>}
              {session.role === OWNER && <div><dt>Harga modal</dt><dd>{row.price == null ? '—' : money(row.price) + ' / ' + row.unit}</dd></div>}
            </dl>
          </details>
        </div>],
      ]} />
    </Panel>
    {action && <Confirm title={action.type === 'pakai' ? 'Catat stok terpakai' : 'Catat bahan terbuang'} label="Simpan catatan" busy={busy} onClose={() => setAction(null)} onConfirm={confirm}>
      {action.row.name} · {number(action.quantity)} {action.row.unit} · {action.type === 'pakai' ? 'Server memilih batch sesuai FIFO.' : 'Batas simpan ' + recordedTime(action.row.expiryAt)}
    </Confirm>}
  </>
}
