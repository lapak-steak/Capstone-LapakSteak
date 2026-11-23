import { useState } from 'react'
import { CalendarClock, Package, ShoppingBasket, TriangleAlert, ShoppingCart, Eye } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import DataTable from '../components/ui/DataTable'
import { Trend, Donut } from '../components/charts/Charts'
import { dateOffset } from '../data/mockInventory'
import { dateLabel, number, total } from '../utils/format'
import { batchStatus } from '../services/inventoryService'
import { estimateShopping } from '../services/shoppingService'

const dayLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const stockSeries = [['incoming', 'Masuk', '#dda17c'], ['usage', 'Terpakai', '#a84218']]
const usageColors = ['#a84218', '#d88b60', '#654237', '#f0bf9e']

export default function Dashboard() {
  const { data, session } = useDemo()
  const [days, setDays] = useState(7)
  const today = dateOffset()
  const start = dateOffset(1 - days)
  const ingredients = new Map(data.inventory.filter(row => row.active).map(row => [row.id, row]))
  const low = [...ingredients.values()].filter(row => row.stock < row.minimum)
  const attention = data.batches.filter(batch => batch.remaining > 0 && ingredients.has(batch.itemId))
    .map(batch => ({ ...batch, status: batchStatus(batch, today) }))
    .filter(batch => ['orange', 'danger'].includes(batch.status.tone))
    .sort((a, b) => a.useBy.localeCompare(b.useBy))
  const recommendations = estimateShopping(data).filter(row => row.recommended > 0)
  const moves = data.moves.filter(row => row.unit === 'kg' && row.date >= start && row.date <= today)
  const trend = Array.from({ length: days }, (_, index) => {
    const date = dateOffset(index + 1 - days)
    const onDate = moves.filter(row => row.date === date)
    return {
      label: dayLabel.format(new Date(date + 'T00:00:00Z')),
      incoming: total(onDate.filter(row => row.type === 'masuk'), row => row.quantity),
      usage: total(onDate.filter(row => row.type === 'pakai'), row => row.quantity),
    }
  })
  const categories = new Map()
  for (const row of moves) {
    if (row.type !== 'pakai') continue
    const category = ingredients.get(row.itemId)?.category ?? 'Lainnya'
    categories.set(category, (categories.get(category) ?? 0) + row.quantity)
  }
  const composition = [...categories].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  const metrics = [
    { label: 'Bahan aktif', value: ingredients.size + ' bahan', Icon: Package },
    { label: 'Stok menipis', value: low.length + ' bahan', Icon: TriangleAlert, tone: 'danger' },
    { label: 'Disarankan beli', value: recommendations.length + ' bahan', Icon: ShoppingBasket },
    { label: 'Peringatan usia simpan', value: attention.length + ' batch', Icon: CalendarClock, tone: 'orange' },
  ]

  return <div className="dashboard">
    <Heading title={`Halo, ${session.name}!`} subtitle="Ringkasan operasional Lapak Steak." />
    <div className="dashboard-metrics">
      {metrics.map(({ label, value, Icon, tone }) => <Panel className="dashboard-metric" key={label}>
        <div className="heading"><p>{label}</p><span className="dashboard-metric-icon"><Icon size={17} aria-hidden="true" /></span></div>
        <strong className={tone}>{value}</strong>
      </Panel>)}
    </div>
    <div className="dashboard-grid">
      <Panel className="dashboard-flow">
        <div className="heading mb-4">
          <div><h2>Stok masuk dan terpakai</h2><p>{dateLabel(start)} – {dateLabel(today)} · kg</p></div>
          <label className="field"><span className="sr-only">Periode grafik</span><select value={days} onChange={event => setDays(Number(event.target.value))}>
            <option value={7}>7 hari</option><option value={14}>14 hari</option><option value={30}>30 hari</option>
          </select></label>
        </div>
        <Trend data={trend.some(row => row.incoming || row.usage) ? trend : []} series={stockSeries} bars />
      </Panel>
      <Panel className="dashboard-composition" title="Pemakaian per kategori">
        <Donut data={composition} format={value => number(value) + ' kg'} palette={usageColors} />
      </Panel>
      <Panel>
        <div className="heading mb-4"><h2>Stok perlu ditambah</h2><Link className="button secondary compact" to="/rencana-belanja"><ShoppingCart size={16} aria-hidden="true" />Lihat prediksi belanja</Link></div>
        <DataTable rows={low} empty="Semua stok berada di batas aman." columns={[
          ['Bahan baku', row => <strong>{row.name}</strong>],
          ['Sisa stok', row => number(row.stock) + ' ' + row.unit],
          ['Batas aman', row => number(row.minimum) + ' ' + row.unit],
          ['Status', row => <Badge tone={row.stock === 0 ? 'danger' : 'orange'}>{row.stock === 0 ? 'Habis' : 'Menipis'}</Badge>],
        ]} />
      </Panel>
      <Panel>
        <div className="heading mb-4"><h2>Perlu cek usia simpan</h2><Link className="button secondary compact" to="/fifo"><Eye size={16} aria-hidden="true" />Lihat batch</Link></div>
        {attention.length ? <ul className="dashboard-batches">{attention.slice(0, 4).map(batch => <li key={batch.id}>
          <div><strong>{ingredients.get(batch.itemId).name}</strong><small>{dateLabel(batch.useBy)} · {number(batch.remaining)} {ingredients.get(batch.itemId).unit}</small></div>
          <Badge tone={batch.status.tone}>{batch.status.tone === 'danger' ? 'Kedaluwarsa' : 'Mendekati batas'}</Badge>
        </li>)}</ul> : <p className="empty">Tidak ada batch yang mendekati atau melewati batas simpan.</p>}
      </Panel>
    </div>
  </div>
}
