import { CalendarClock, CalendarDays, Clock3, Coins, ShoppingBasket, Sparkles, RefreshCw, Info } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useDemo } from '../context/DemoContext.js'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import KpiCard from '../components/ui/KpiCard'
import DataTable from '../components/ui/DataTable'
import { useApiQuery } from '../hooks/useApiQuery'
import ApiStatus from '../components/ui/ApiStatus'
import { apiError, recordedTime } from '../services/inventoryService'
import { getCachedLatestPrediction, getCachedShoppingXai, getLatestPrediction, getXaiRecap } from '../services/shoppingService'
import { getRefreshCooldownSeconds, markRefreshCooldown } from '../services/xaiCache'
import {
  formatCooldownLabel,
  isPredictionRecapAligned,
  parseRetryAfterSeconds,
  predictionSourceBadge,
  summarizePredictionSources,
} from '../utils/predictionDisplay'
import { dateLabel, money, number, total } from '../utils/format'

function ShoppingXaiPanel({ prediction, onRefreshed }) {
  const targetDate = prediction?.targetDate
  const stale = Boolean(prediction?.stale)
  const cooldownKey = targetDate || 'latest'
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [report, setReport] = useState(() => getCachedShoppingXai(targetDate))
  const [cooldownSeconds, setCooldownSeconds] = useState(() => getRefreshCooldownSeconds('shopping', cooldownKey))
  const lockRef = useRef(false)
  const abortRef = useRef(null)

  useEffect(() => {
    setReport(getCachedShoppingXai(targetDate))
    setCooldownSeconds(getRefreshCooldownSeconds('shopping', cooldownKey))
  }, [targetDate, cooldownKey])
  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined
    const timer = setInterval(() => {
      setCooldownSeconds(getRefreshCooldownSeconds('shopping', cooldownKey))
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldownSeconds, cooldownKey])

  async function runRecap(forceRefresh = false) {
    if (lockRef.current) return
    if (forceRefresh) {
      const wait = getRefreshCooldownSeconds('shopping', cooldownKey)
      if (wait > 0) {
        setCooldownSeconds(wait)
        setError('Rekap baru saja diperbarui. ' + formatCooldownLabel(wait) + ' sebelum memperbarui lagi.')
        return
      }
    }
    lockRef.current = true
    setLoading(true)
    setError('')
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const data = await getXaiRecap(null, targetDate, controller.signal, forceRefresh)
      setReport(data)
      if (forceRefresh) {
        const applied = markRefreshCooldown('shopping', cooldownKey, 60)
        setCooldownSeconds(applied)
        onRefreshed?.()
      }
    } catch (err) {
      if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
        const retryWait = parseRetryAfterSeconds(err, 60)
        if (err?.response?.status === 429 && retryWait > 0) {
          const applied = markRefreshCooldown('shopping', cooldownKey, retryWait)
          setCooldownSeconds(applied)
          setError('Terlalu banyak permintaan. Menampilkan data terakhir; ' + formatCooldownLabel(applied) + '.')
        } else {
          setError(apiError(err))
        }
      }
    } finally {
      lockRef.current = false
      setLoading(false)
    }
  }

  const budget = report?.budgetOverview
  const aligned = isPredictionRecapAligned(prediction, report)
  const reportStale = Boolean(report && (stale || report.isStale))

  return <Panel className="grid gap-4">
    <div className="heading">
      <div>
        <div className="actions">
          <h2>Rekap XAI Daftar Belanja</h2>
          {report && <Badge tone={report.source === 'statistical_fallback' ? 'orange' : 'green'}>
            {report.source === 'statistical_fallback' ? 'Estimasi statistik' : 'Ringkasan AI'}
          </Badge>}
          {report?.cached && <Badge tone="neutral">Tersimpan</Badge>}
          {reportStale && <Badge tone="orange">Data lama</Badge>}
        </div>
        <small>Penjelasan daftar belanja, estimasi anggaran, dan prioritas FIFO</small>
      </div>
      <div className="actions">
        <Button loading={loading} onClick={() => runRecap(false)}><Sparkles size={16} aria-hidden="true" />Analisis XAI Belanja</Button>
        {report && <Button variant="secondary" disabled={loading || cooldownSeconds > 0} onClick={() => runRecap(true)}>
          <RefreshCw size={16} aria-hidden="true" />
          {cooldownSeconds > 0 ? formatCooldownLabel(cooldownSeconds) : 'Perbarui'}
        </Button>}
      </div>
    </div>

    {error && <p className="danger" role="alert">{error}</p>}
    {report && !aligned && <div className="flex items-center gap-2 rounded-lg border border-[#f2d4ba] bg-[#fff7ef] px-3.5 py-2.5 text-[13px]" role="status">
      <Info size={16} className="orange shrink-0" aria-hidden="true" />
      <span>Snapshot Rekap XAI belum selaras dengan tabel Prediksi di atas. Tekan Perbarui untuk menyelaraskan keduanya.</span>
    </div>}
    {reportStale && aligned && <div className="flex items-center gap-2 rounded-lg border border-[#f2d4ba] bg-[#fff7ef] px-3.5 py-2.5 text-[13px]" role="status">
      <Info size={16} className="orange shrink-0" aria-hidden="true" />
      <span>Stok berubah sejak rekap ini disusun. Tekan Perbarui untuk menghitung ulang Prediksi Belanja dan Rekap XAI secara serentak.</span>
    </div>}
    {!report && !error && !loading && <p>Tekan tombol Analisis XAI Belanja untuk melihat rincian daftar belanja, alasan pembelian, dan estimasi total anggaran.</p>}

    {report && <div className="grid gap-4" aria-live="polite">
      {(budget?.has_unpriced_items || report.guardrailTriggered) && <div className="flex items-center gap-2 rounded-lg border border-[#f2d4ba] bg-[#fff7ef] px-3.5 py-2.5 text-[13px]">
        <Info size={16} className="orange shrink-0" aria-hidden="true" />
        <span>
          {budget?.has_unpriced_items
            ? 'Sebagian bahan belum memiliki harga acuan sehingga total anggaran bersifat parsial.'
            : report.guardrailReason === 'insufficient_context'
              ? 'Data stok atau prediksi belum mencukupi untuk menyusun rekap penuh.'
              : 'Guardrail validasi aktif untuk menjaga akurasi angka dan daftar bahan.'}
        </span>
      </div>}

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--line)] bg-[#f8f9fb] p-4">
        <div className="grid gap-1 max-w-2xl">
          <span className="text-[11px] font-bold tracking-wide uppercase text-[var(--muted)]">
            Ringkasan Belanja {report.targetDate ? dateLabel(report.targetDate) : ''}
          </span>
          <p className="font-semibold">{report.executiveSummary}</p>
          {budget?.note && <small>{budget.note}</small>}
        </div>
        {budget && <div className="text-right">
          <small>{budget.has_unpriced_items ? 'Estimasi Anggaran Parsial' : 'Estimasi Total Anggaran'}</small>
          <strong className="text-2xl font-bold orange">{money(budget.total_estimated_budget)}</strong>
        </div>}
      </div>

      {report.shoppingBullets.length > 0 && <div className="grid gap-2">
        <span className="text-[11px] font-bold tracking-wide uppercase text-[var(--muted)]">Daftar Poin Belanja</span>
        <ul className="grid gap-2">
          {report.shoppingBullets.map(item => <li key={item.ingredient_id} className="grid gap-1 rounded-xl border border-[var(--line)] bg-white p-3.5">
            <div className="heading">
              <div className="actions">
                <strong>{item.ingredient_name}</strong>
                <Badge tone="orange">+{number(item.recommended_buy_qty)} {item.base_unit}</Badge>
              </div>
              {item.price_available
                ? <strong>{money(item.estimated_subtotal)}</strong>
                : <Badge tone="neutral">Harga belum tersedia</Badge>}
            </div>
            <small>{item.bullet_text}</small>
          </li>)}
        </ul>
      </div>}

      {report.priorityActions.length > 0 && <div className="grid gap-2 rounded-xl border border-[var(--line)] bg-[#f8f9fb] p-4">
        <span className="text-[11px] font-bold tracking-wide uppercase text-[var(--muted)]">Tindakan Prioritas</span>
        <ul className="grid gap-2">
          {report.priorityActions.map((act, idx) => <li key={(act.ingredient_id || 'act') + '-' + idx} className="flex flex-wrap items-baseline gap-2">
            <Badge tone={act.priority === 'high' ? 'orange' : 'neutral'}>{({ high: 'Tinggi', medium: 'Sedang', low: 'Rendah' })[act.priority] ?? act.priority}</Badge>
            <strong>{act.title}</strong>
            <small>{act.detail}</small>
          </li>)}
        </ul>
      </div>}
    </div>}
  </Panel>
}

export default function PrediksiBelanja() {
  const { ingredients } = useDemo()
  const resource = useApiQuery(getLatestPrediction)
  const prediction = resource.value ?? (resource.status === 429 ? getCachedLatestPrediction() : null)
  const items = new Map(ingredients.value?.map(row => [row.id, row]))
  const recommendations = prediction?.rows.filter(row => row.recommended > 0) ?? []
  const hasPrices = recommendations.every(row => items.get(row.id)?.price != null)
  const sourceSummary = prediction ? summarizePredictionSources(prediction.rows, prediction.source) : null

  return <>
    <Heading title="Prediksi Belanja" />
    {!prediction ? <ApiStatus {...resource} label="Memuat hasil prediksi…" /> : <>
      {resource.error && <p className="notice" role="alert">
        {resource.status === 429
          ? 'Terlalu banyak permintaan ke layanan AI. Menampilkan data prediksi terakhir yang tersimpan.'
          : resource.error}
      </p>}
      <Panel className="prediction-schedule">
        <div className="heading">
          <div className="actions">
            <h2>Jadwal prediksi</h2>
            {sourceSummary && <Badge tone={sourceSummary.tone}>{sourceSummary.label}</Badge>}
            {prediction.stale && <Badge tone="orange">Data lama</Badge>}
          </div>
          {prediction.intervalDays > 0 && <Badge>{Number(prediction.intervalDays) === 1
            ? 'Setiap hari' : `Setiap ${number(prediction.intervalDays)} hari`}</Badge>}
        </div>
        <dl className="prediction-schedule-times">
          {[
            [CalendarDays, 'Target kebutuhan', prediction.targetDate ? dateLabel(prediction.targetDate) : '—'],
            [Clock3, 'Terakhir dihitung', recordedTime(prediction.refreshedAt)],
            [CalendarClock, 'Jadwal berikutnya', recordedTime(prediction.nextRefreshAt)],
          ].map(([Icon, label, value]) => <div key={label}>
            <dt><span className="prediction-schedule-icon"><Icon size={17} aria-hidden="true" /></span>{label}</dt>
            <dd>{value}</dd>
          </div>)}
        </dl>
        {prediction.stale && <p className="notice">Stok berubah sejak hasil ini dihitung. Gunakan stok aktual atau tekan Perbarui di bawah untuk menghitung ulang.</p>}
      </Panel>
      <section className="summary-kpi-grid" aria-label="Ringkasan prediksi belanja">
        <KpiCard label="Bahan disarankan dibeli" value={recommendations.length} unit="bahan" tone="blue" icon={ShoppingBasket} />
        <KpiCard label="Estimasi anggaran" value={hasPrices ? total(recommendations, row => Math.round(row.recommended * items.get(row.id).price * 100) / 100) : null}
          currency detail={!hasPrices ? 'Harga sebagian bahan belum tersedia.' : undefined} tone="warning" icon={Coins} />
      </section>
      <Panel>
        <DataTable title="Saran belanja" rows={recommendations}
          empty={prediction.rows.length ? 'Tidak ada bahan yang perlu dibeli.' : 'Belum ada data bahan untuk prediksi ini.'} columns={[
          ['Bahan baku', row => <strong>{row.name}</strong>],
          ['Stok saat dihitung', row => number(row.stock) + ' ' + row.unit],
          ['Perkiraan terpakai', row => number(row.usage) + ' ' + row.unit],
          ['Saran beli', row => <Badge tone="orange">+{number(row.recommended)} {row.unit}</Badge>],
          ['Sumber', row => {
            const badge = predictionSourceBadge(row.predictionSource)
            return <Badge tone={badge.tone}>{badge.label}</Badge>
          }],
        ]} />
      </Panel>
      <ShoppingXaiPanel prediction={prediction} onRefreshed={resource.reload} />
    </>}
  </>
}
