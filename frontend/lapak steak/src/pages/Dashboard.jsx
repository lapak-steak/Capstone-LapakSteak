import { useCallback, useState } from 'react'
import { CalendarClock, ChevronDown, Eye, Package, ShoppingBag, ShoppingCart, Trash2, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, ListHeading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import DataTable from '../components/ui/DataTable'
import Input from '../components/ui/Input'
import KpiCard from '../components/ui/KpiCard'
import LoadingState from '../components/ui/LoadingState'
import { Donut, Trend } from '../components/charts/Charts'
import { dateLabel, money, number, total } from '../utils/format'
import { dateOffset, getDashboard, getDashboardSummary, getStockTrends, recordedTime } from '../services/inventoryService'
import { useApiQuery } from '../hooks/useApiQuery'
import ApiStatus from '../components/ui/ApiStatus'

const activityPreviewCount = 5
const dayLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const defaultPeriod = 7
const dashboardPeriods = [defaultPeriod, 14, 30].map(days => ({ id: days, name: `${days} hari` }))
const stockSeries = [['incoming', 'Masuk', '#dda17c'], ['usage', 'Terpakai', '#a84218']]
const usageColors = ['#a84218', '#d88b60', '#654237', '#f0bf9e']

function DashboardAnalytics({ days, onPeriodChange, start, today, summary, error, reload }) {
  const [expanded, setExpanded] = useState(false)
  const portions = summary?.total_portions_sold_period
  const wasteValue = summary?.total_wasted_value_period
  const transactions = summary?.total_transactions_period
  const wasteRate = summary?.waste_rate_pct
  const topMenus = summary?.top_menus
  const available = [portions, wasteValue, transactions, wasteRate, topMenus].some(value => value != null)

  return <Panel className="dashboard-analytics">
    <div className="dashboard-analytics-header">
      <div>
        <h2>Ringkasan Penjualan dan Stok</h2>
        <small>{dateLabel(start)} – {dateLabel(today)} · WITA</small>
      </div>
      <Input aria-label="Periode analitik dan grafik stok" options={dashboardPeriods} value={days}
        onChange={event => onPeriodChange(Number(event.target.value))} />
    </div>
    {error ? <div className="heading dashboard-analytics-status">
      <p role="alert">{error}</p>
      <Button variant="secondary" className="compact" onClick={reload}>Coba lagi</Button>
    </div> : !summary ? <div className="dashboard-analytics-status"><LoadingState label="Memuat analitik…" /></div>
      : !available ? <p className="dashboard-analytics-status">Data analitik belum tersedia.</p> : <>
      <div className="dashboard-analytics-preview">
        <dl className="dashboard-analytics-metrics">
          <div className="dashboard-analytics-stat">
            <dt><span className="dashboard-analytics-symbol"><ShoppingBag size={17} aria-hidden="true" /></span>Porsi terjual</dt>
            <dd>{portions == null ? '—' : number(portions)}</dd>
          </div>
          <div className="dashboard-analytics-stat">
            <dt><span className="dashboard-analytics-symbol waste"><Trash2 size={17} aria-hidden="true" /></span>Estimasi kerugian stok</dt>
            <dd>{wasteValue == null ? '—' : money(wasteValue)}</dd>
          </div>
        </dl>
        <Button variant="secondary" className="compact dashboard-analytics-toggle" aria-expanded={expanded} aria-controls="dashboard-analytics-details"
          onClick={() => setExpanded(value => !value)}>
          {expanded ? 'Tutup rincian' : 'Lihat rincian'}<ChevronDown size={16} aria-hidden="true" />
        </Button>
      </div>
      <div id="dashboard-analytics-details" className="dashboard-analytics-details" hidden={!expanded}>
        <dl className="dashboard-analytics-metrics">
          <div><dt>Transaksi kasir</dt><dd>{transactions == null ? '—' : number(transactions)}</dd></div>
          <div>
            <dt>{summary.waste_rate_basis === 'value_rp' ? 'Persentase bahan terbuang (nilai Rp)' : 'Persentase bahan terbuang'}</dt>
            <dd>{wasteRate == null ? '—' : number(wasteRate) + '%'}</dd>
          </div>
        </dl>
        <h3>Menu terlaris</h3>
        {topMenus?.length ? <ol className="dashboard-top-menus">
          {topMenus.map(menu => <li key={menu.menu_id}>
            <div className="heading">
              <div><strong>{menu.menu_name}</strong>{menu.category && <small>{menu.category}</small>}</div>
              <div><strong>{number(menu.total_portions)} porsi</strong><small>{money(menu.total_revenue)}</small></div>
            </div>
          </li>)}
        </ol> : <p>{topMenus == null ? 'Data menu terlaris belum tersedia.' : 'Belum ada penjualan menu pada periode ini.'}</p>}
      </div>
    </>}
  </Panel>
}

function DashboardStockCharts({ ingredients, stockVersion, days, start, today }) {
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
  const [days, setDays] = useState(defaultPeriod)
  const today = dateOffset()
  const start = dateOffset(1 - days)
  const load = useCallback(signal => getDashboard(signal), [stockVersion])
  const dashboard = useApiQuery(load)
  const loadPeriod = useCallback(signal => getDashboardSummary(signal, { start_date: start, end_date: today }), [start, today, stockVersion])
  const periodSummary = useApiQuery(days === defaultPeriod ? null : loadPeriod)
  const [showAllActivities, setShowAllActivities] = useState(false)
  const summary = dashboard.value?.summary
  const activities = summary?.recent_activities ?? []
  const visibleActivities = showAllActivities ? activities : activities.slice(0, activityPreviewCount)
  const items = new Map(ingredients.value?.map(row => [row.id, row]))
  const low = [...items.values()].filter(row => row.active && (row.lowStock ?? row.stock < row.minimum))
  const attention = dashboard.value?.batches.filter(batch => batch.status.tone !== 'green')
    .sort((a, b) => a.expiryAt.localeCompare(b.expiryAt)) ?? []
  const visibleAttention = attention.slice(0, 4)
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
    <DashboardAnalytics days={days} onPeriodChange={setDays} start={start} today={today}
      summary={days === defaultPeriod ? summary : periodSummary.value}
      error={days === defaultPeriod ? dashboard.error : periodSummary.error}
      reload={days === defaultPeriod ? dashboard.reload : periodSummary.reload} />
    <DashboardStockCharts ingredients={ingredients} stockVersion={stockVersion} days={days} start={start} today={today} />
    {!dashboard.value ? <ApiStatus {...dashboard} label="Memuat ringkasan persediaan…" />
      : !ingredients.value ? <ApiStatus {...ingredients} label="Memuat bahan baku…" /> : <>
      <div className="dashboard-grid">
        <Panel>
          <DataTable title="Stok perlu ditambah" rows={low}
            actions={<Link className="button secondary compact" to="/rencana-belanja"><ShoppingCart size={16} aria-hidden="true" />Lihat prediksi belanja</Link>}
            empty="Semua stok berada di batas aman." columns={[
            ['Bahan baku', row => <strong>{row.name}</strong>],
            ['Sisa stok', row => number(row.stock) + ' ' + row.unit],
            ['Batas aman', row => number(row.minimum) + ' ' + row.unit],
            ['Status', row => <Badge tone={row.stock === 0 ? 'danger' : 'orange'}>{row.stock === 0 ? 'Habis' : 'Menipis'}</Badge>],
          ]} />
        </Panel>
        <Panel>
          <ListHeading title="Perlu cek usia simpan">
            <Link className="button secondary compact" to="/fifo"><Eye size={16} aria-hidden="true" />Lihat batch</Link>
          </ListHeading>
          {visibleAttention.length ? <ul className="dashboard-batches">{visibleAttention.map(batch => <li key={batch.id}>
            <div><strong>{batch.name}</strong><small>{dateLabel(batch.useBy)} · {number(batch.remaining)} {batch.unit}</small></div>
            <Badge tone={batch.status.tone}>{batch.status.tone === 'danger' ? 'Kedaluwarsa' : 'Mendekati batas'}</Badge>
          </li>)}</ul> : <p className="empty">Tidak ada batch yang mendekati atau melewati batas simpan.</p>}
        </Panel>
      </div>
      <Panel>
        <ListHeading title="Aktivitas terbaru">
          {activities.length > activityPreviewCount && <Button variant="secondary" className="compact" aria-controls="recent-activities"
            aria-expanded={showAllActivities} onClick={() => setShowAllActivities(value => !value)}>
            {showAllActivities ? 'Lihat lebih sedikit' : 'Lihat lainnya'}
          </Button>}
        </ListHeading>
        {activities.length ? <ul id="recent-activities" className="dashboard-batches">{visibleActivities.map((row, index) => <li key={row.created_at + index}>
          <div><strong>{row.summary}</strong><small>{[row.actor_name, recordedTime(row.created_at)].filter(Boolean).join(' · ')}</small></div>
        </li>)}</ul> : <p className="empty">Belum ada aktivitas.</p>}
      </Panel>
    </>}
  </div>
}
