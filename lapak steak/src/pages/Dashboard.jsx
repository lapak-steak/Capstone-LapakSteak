import { useCallback, useState } from 'react'
import { CalendarClock, Package, TriangleAlert, ShoppingCart, Eye } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import DataTable from '../components/ui/DataTable'
import Input from '../components/ui/Input'
import KpiCard from '../components/ui/KpiCard'
import { Donut, Trend } from '../components/charts/Charts'
import { dateLabel, number, total } from '../utils/format'
import { dateOffset, getDashboard, getStockTrends, recordedTime } from '../services/inventoryService'
import { useApiQuery } from '../hooks/useApiQuery'
import ApiStatus from '../components/ui/ApiStatus'

const activityPreviewCount = 5
const dayLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const stockPeriods = [7, 14, 30].map(days => ({ id: days, name: `${days} hari` }))
const stockSeries = [['incoming', 'Masuk', '#dda17c'], ['usage', 'Terpakai', '#a84218']]
const usageColors = ['#a84218', '#d88b60', '#654237', '#f0bf9e']

function DashboardStockCharts({ ingredients, stockVersion }) {
  const [days, setDays] = useState(7)
  const today = dateOffset()
  const start = dateOffset(1 - days)
  const load = useCallback(signal => getStockTrends(start, today, signal), [start, today, stockVersion])
  const analytics = useApiQuery(load)
  const items = new Map(ingredients.value?.map(row => [row.id, row]))
  const trends = analytics.value?.filter(row => items.get(row.ingredient_id)?.unit === 'kg') ?? []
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
  const ready = analytics.value && ingredients.value

  return <section className="dashboard-grid dashboard-stock-charts" aria-label="Grafik stok">
    <Panel className="dashboard-flow">
      <div className="heading mb-4">
        <div><h2>Stok masuk dan terpakai</h2><p>{dateLabel(start)} – {dateLabel(today)} · kg · WITA</p></div>
        <Input aria-label="Periode grafik stok" options={stockPeriods} value={days} onChange={event => setDays(Number(event.target.value))} />
      </div>
      {ready ? <Trend data={trend.some(row => row.incoming || row.usage) ? trend : []} series={stockSeries} bars />
        : <ApiStatus {...(analytics.value ? ingredients : analytics)} label="Memuat grafik stok…" />}
    </Panel>
    {ready && <Panel className="dashboard-composition" title="Pemakaian per kategori (kg)">
      <Donut data={composition} format={value => number(value) + ' kg'} palette={usageColors} />
    </Panel>}
  </section>
}

export default function Dashboard() {
  const { ingredients, session, stockVersion } = useDemo()
  const load = useCallback(signal => getDashboard(signal), [stockVersion])
  const dashboard = useApiQuery(load)
  const [showAllActivities, setShowAllActivities] = useState(false)
  const summary = dashboard.value?.summary
  const activities = summary?.recent_activities ?? []
  const visibleActivities = showAllActivities ? activities : activities.slice(0, activityPreviewCount)
  const items = new Map(ingredients.value?.map(row => [row.id, row]))
  const low = [...items.values()].filter(row => row.active && row.stock < row.minimum)
  const attention = dashboard.value?.batches.filter(batch => batch.status.tone !== 'green')
    .sort((a, b) => a.expiryAt.localeCompare(b.expiryAt)) ?? []
  const stockSafe = summary?.low_stock_count === 0
  const stockMetrics = [
    { label: 'Bahan aktif', value: summary?.total_active_ingredients, unit: 'bahan', icon: Package,
      detail: 'Terdaftar dan aktif', to: '/bahan-baku?status=aktif' },
    { label: 'Stok menipis', value: summary?.low_stock_count, unit: 'bahan', icon: TriangleAlert,
      tone: 'copper', detail: stockSafe ? 'Semua stok aman' : 'Di bawah batas aman', to: '/bahan-baku?status=menipis' },
    { label: 'Mendekati batas simpan', value: summary?.warning_batches_count, unit: 'batch', icon: CalendarClock,
      tone: 'warning', detail: summary?.warning_batches_count ? 'Perlu dipantau' : 'Belum ada peringatan', to: '/fifo?status=warning' },
    { label: 'Batch kedaluwarsa', value: summary?.expired_batches_count, unit: 'batch', icon: TriangleAlert,
      tone: 'danger', detail: summary?.expired_batches_count ? 'Perlu ditangani' : 'Belum ada batch lewat', to: '/fifo?status=expired' },
  ]
  return <div className="dashboard">
    <Heading title={`Halo, ${session.name}!`} subtitle="Ringkasan operasional Lapak Steak." />
    <section className="dashboard-kpi-grid" aria-label="Ringkasan persediaan" aria-busy={!summary && !dashboard.error}>
      {stockMetrics.map(({ value, detail, to, ...metric }) => <KpiCard key={metric.label} {...metric}
        value={value} detail={value == null ? '—' : detail} to={summary ? to : undefined} />)}
    </section>
    <DashboardStockCharts ingredients={ingredients} stockVersion={stockVersion} />
    {!dashboard.value ? <ApiStatus {...dashboard} label="Memuat ringkasan persediaan…" />
      : !ingredients.value ? <ApiStatus {...ingredients} label="Memuat bahan baku…" /> : <>
      <div className="dashboard-grid">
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
      </div>
      <Panel>
        <div className="heading mb-4">
          <h2>Aktivitas terbaru</h2>
          {activities.length > activityPreviewCount && <Button variant="secondary" className="compact" aria-controls="recent-activities"
            aria-expanded={showAllActivities} onClick={() => setShowAllActivities(value => !value)}>
            {showAllActivities ? 'Lihat lebih sedikit' : 'Lihat lainnya'}
          </Button>}
        </div>
        {activities.length ? <ul id="recent-activities" className="dashboard-batches">{visibleActivities.map((row, index) => <li key={row.created_at + index}>
          <div><strong>{row.summary}</strong><small>{[row.actor_name, recordedTime(row.created_at)].filter(Boolean).join(' · ')}</small></div>
        </li>)}</ul> : <p className="empty">Belum ada aktivitas.</p>}
      </Panel>
    </>}
  </div>
}
