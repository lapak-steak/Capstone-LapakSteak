import { useState } from 'react'
import Button from '../components/ui/Button'
import Confirm from '../components/ui/Confirm'
import DataTable from '../components/ui/DataTable'
import StatCard from '../components/ui/StatCard'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import { useDemo } from '../context/DemoContext.js'
import { dateOffset } from '../data/mockInventory'
import { OWNER } from '../services/access'
import { batchStatus, oldestFirst, saveMovement } from '../services/inventoryService'
import { dateLabel, money, number } from '../utils/format'

const filters = [
  ['', 'Semua Batch'],
  ['danger', 'Kedaluwarsa'],
  ['orange', 'Mendekati Batas'],
  ['green', 'Aman'],
]
const wita = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Makassar' })
const dateOrUnknown = value => value ? dateLabel(value) : 'Belum diketahui'

export default function MonitoringFifo() {
  const { data, session, run } = useDemo()
  const [filter, setFilter] = useState('')
  const [action, setAction] = useState(null)
  const today = dateOffset()
  const active = new Map(data.inventory.filter(item => item.active).map(item => [item.id, item]))
  const received = new Map(data.moves.filter(move => move.type === 'masuk' && move.tracked).map(move => [move.id, move]))
  const opening = new Map(data.openingBatches.map(batch => [batch.id, batch.remaining]))
  const rows = data.batches.filter(batch => batch.remaining > 0 && active.has(batch.itemId)).map(batch => ({
    ...batch, item: active.get(batch.itemId), receipt: received.get(batch.id), status: batchStatus(batch, today),
  }))
  const nextBatch = new Map()
  for (const row of [...rows].sort(oldestFirst)) {
    if (row.receivedOn <= today && row.status.tone !== 'danger' && !nextBatch.has(row.itemId)) nextBatch.set(row.itemId, row.id)
  }
  const visible = rows.filter(row => !filter || row.status.tone === filter)
    .sort((a, b) => Number(!a.receivedOn) - Number(!b.receivedOn) || oldestFirst(a, b))
  const count = tone => rows.filter(row => row.status.tone === tone).length + ' batch'

  function confirm() {
    const { row, type, quantity } = action
    run(() => saveMovement({ itemId: row.itemId, date: dateOffset(), type, quantity, note: 'Dicatat dari Pantau Usia Simpan' }, undefined, row.id), 'Catatan stok disimpan.')
    setAction(null)
  }

  return <>
    <Heading title="Pemantauan Usia Simpan Bahan (FIFO)" subtitle="Gunakan batch paling lama terlebih dahulu. Catat batch kedaluwarsa sebagai bahan terbuang." />
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard label="Aman (Hijau)" tone="green" value={count('green')} />
      <StatCard label="Mendekati Batas ≤ 2 Hari (Kuning)" tone="orange" value={count('orange')} />
      <StatCard label="Kedaluwarsa (Merah)" tone="danger" value={count('danger')} />
    </div>
    <Panel>
      <div className="actions mb-4" role="group" aria-label="Filter status batch">
        {filters.map(([value, label]) => <Button key={value} variant={filter === value ? 'primary' : 'secondary'} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</Button>)}
      </div>
      <DataTable rows={visible} empty="Tidak ada batch untuk status ini." columns={[
        ['Kode Batch', row => <span className="font-mono" title={row.id}>{row.id.slice(0, 17)}</span>],
        ['Bahan Baku', row => <><strong>{row.item.name}</strong><small>{row.item.location}</small></>],
        ['Tanggal Masuk', row => <>{dateOrUnknown(row.receivedOn)}{row.receipt?.recordedAt && <small>Dicatat {wita.format(new Date(row.receipt.recordedAt))} WITA</small>}</>],
        ['Batas Simpan', row => dateOrUnknown(row.useBy)],
        ['Sisa / Awal', row => {
          const initial = row.receipt?.quantity ?? opening.get(row.id)
          return <><strong>{number(row.remaining)}</strong> / {initial == null ? '—' : number(initial)} {row.item.unit}</>
        }],
        ...(session.role === OWNER ? [['Harga Modal', row => money(row.item.price) + '/' + row.item.unit]] : []),
        ['Status FIFO', row => <Badge tone={row.status.tone}>{row.status.tone === 'danger' ? 'Kedaluwarsa' : row.status.tone === 'green' ? 'Aman' : row.status.label}</Badge>],
        ['Tindakan', row => {
          if (row.status.tone === 'danger') return <Button variant="secondary" onClick={() => setAction({ row, type: 'buang', quantity: row.remaining })}>Catat terbuang</Button>
          if (nextBatch.get(row.itemId) !== row.id) return <small>Tunggu batch sebelumnya</small>
          if (!row.useBy) return <small>Periksa batas simpan</small>
          const quantity = Math.min(row.remaining, row.item.unit.toLowerCase() === 'kg' ? 0.5 : 1)
          return <Button variant="secondary" onClick={() => setAction({ row, type: 'pakai', quantity })}>Pakai {number(quantity)} {row.item.unit}</Button>
        }],
      ]} />
    </Panel>
    {action && <Confirm title={action.type === 'pakai' ? 'Catat stok terpakai' : 'Catat bahan terbuang'} label="Simpan catatan" onClose={() => setAction(null)} onConfirm={confirm}>
      {action.row.item.name} · {number(action.quantity)} {action.row.item.unit} · Batch {action.row.id}
    </Confirm>}
  </>
}
