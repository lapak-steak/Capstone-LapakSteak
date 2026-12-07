import { useCallback, useState } from 'react'
import { CalendarClock, Package, TriangleAlert, ShoppingCart, Eye } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import DataTable from '../components/ui/DataTable'
import { Trend, Donut } from '../components/charts/Charts'
import { dateOffset } from '../data/mockInventory'
import { dateLabel, number, total } from '../utils/format'
import { getDashboard, recordedTime } from '../services/inventoryService'
import { useApiQuery } from '../hooks/useApiQuery'
import ApiStatus from '../components/ui/ApiStatus'

const dayLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const stockSeries = [['incoming', 'Masuk', '#dda17c'], ['usage', 'Terpakai', '#a84218']]
const usageColors = ['#a84218', '#d88b60', '#654237', '#f0bf9e']

export default function Dashboard() {
  const { ingredients, session, stockVersion } = useDemo()
  const [days, setDays] = useState(7)
  const today = dateOffset()
  const start = dateOffset(1 - days)
  const load = useCallback(signal => getDashboard(start, today, signal), [start, today, stockVersion])
  const dashboard = useApiQuery(load)
  const summary = dashboard.value?.summary
  const items = new Map(ingredients.value?.map(row => [row.id, row]))
  const low = [...items.values()].filter(row => row.active && row.stock < row.minimum)
  const attention = dashboard.value?.batches.filter(batch => batch.status.tone !== 'green')
    .sort((a, b) => a.expiryAt.localeCompare(b.expiryAt)) ?? []
  const trends = dashboard.value?.trends.filter(row => items.get(row.ingredient_id)?.unit === 'kg') ?? []
  const trend = Array.from({ length: days }, (_, index) => {
    const date = dateOffset(index + 1 - days)
    const onDate = trends.filter(row => row.date_wita === date)
    return {
      label: dayLabel.format(new Date(date + 'T00:00:00Z')),
      incoming: total(onDate, row => Number(row.total_in)),
      usage: total(onDate, row => Number(row.total_used)),
    }
  })
  const categories = new Map()
  for (const row of trends) {
    const used = Number(row.total_used)
    if (!used) continue
    const category = items.get(row.ingredient_id).category || 'Lainnya'
    categories.set(category, (categories.get(category) ?? 0) + used)
  }
  const composition = [...categories].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  const metrics = summary ? [
    { label: 'Bahan aktif', value: summary.total_active_ingredients + ' bahan', Icon: Package, to: '/bahan-baku?status=aktif' },
    { label: 'Stok menipis', value: summary.low_stock_count + ' bahan', Icon: TriangleAlert, tone: 'danger', to: '/bahan-baku?status=menipis' },
    { label: 'Mendekati batas simpan', value: summary.warning_batches_count + ' batch', Icon: CalendarClock, tone: 'orange', to: '/fifo?status=warning' },
    { label: 'Batch kedaluwarsa', value: summary.expired_batches_count + ' batch', Icon: TriangleAlert, tone: 'danger', to: '/fifo?status=expired' },
  ] : []
  return <div className="dashboard">
    <Heading title={`Halo, ${session.name}!`} subtitle="Ringkasan operasional Lapak Steak." />
    {summary && <div className="dashboard-metrics">
      {metrics.map(({ label, value, Icon, tone, to }) => <Link to={to} className={`panel dashboard-metric dashboard-metric-${tone || 'neutral'}`} key={label}>
        <div className="heading"><p>{label}</p><span className="dashboard-metric-icon"><Icon size={17} aria-hidden="true" /></span></div>
        <strong className={tone}>{value}</strong>
      </Link>)}
    </div>}
    <div className="dashboard-grid">
      <Panel className="dashboard-flow">
        <div className="heading mb-4">
          <div><h2>Stok masuk dan terpakai</h2><p>{dateLabel(start)} – {dateLabel(today)} · kg · WITA</p></div>
          <label className="field"><span className="sr-only">Periode grafik</span><select value={days} onChange={event => setDays(Number(event.target.value))}>
            <option value={7}>7 hari</option><option value={14}>14 hari</option><option value={30}>30 hari</option>
          </select></label>
        </div>
        {!dashboard.value ? <ApiStatus {...dashboard} label="Memuat dasbor…" /> : !ingredients.value
          ? <ApiStatus {...ingredients} label="Memuat bahan baku…" />
          : <Trend data={trend.some(row => row.incoming || row.usage) ? trend : []} series={stockSeries} bars />}
      </Panel>
      {dashboard.value && ingredients.value && <><Panel className="dashboard-composition" title="Pemakaian per kategori (kg)">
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
          <div><strong>{batch.name}</strong><small>{dateLabel(batch.useBy)} · {number(batch.remaining)} {batch.unit}</small></div>
          <Badge tone={batch.status.tone}>{batch.status.tone === 'danger' ? 'Kedaluwarsa' : 'Mendekati batas'}</Badge>
        </li>)}</ul> : <p className="empty">Tidak ada batch yang mendekati atau melewati batas simpan.</p>}
      </Panel>
      <Panel title="Aktivitas terbaru">
        {summary.recent_activities.length ? <ul className="dashboard-batches">{summary.recent_activities.map((row, index) => <li key={row.created_at + index}>
          <div><strong>{row.summary}</strong><small>{[row.actor_name, recordedTime(row.created_at)].filter(Boolean).join(' · ')}</small></div>
        </li>)}</ul> : <p className="empty">Belum ada aktivitas pada periode ini.</p>}
      </Panel></>}
    </div>
  </div>
}
