import { Download, Eye, ArrowLeft, ArrowDownLeft, ArrowUpRight, CalendarDays, Wallet, Sparkles, RefreshCw, Info } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import DataTable from '../components/ui/DataTable'
import KpiCard from '../components/ui/KpiCard'
import Period, { usePeriod } from '../components/ui/Period'
import RecordEditor from '../components/ui/RecordEditor'
import ApiStatus from '../components/ui/ApiStatus'
import { Trend } from '../components/charts/Charts'
import { useApiQuery, useRequestKey } from '../hooks/useApiQuery'
import { expenseCategories, getCachedFinanceXai, getFinance, getFinances, getFinanceXaiRecap, incomeCategories, receiptMethods, saveFinance } from '../services/financeService'
import { getRefreshCooldownSeconds, getXaiCache, markRefreshCooldown, writeXaiCache } from '../services/xaiCache'
import { formatCooldownLabel, parseRetryAfterSeconds } from '../utils/predictionDisplay'
import { apiError, dateOffset } from '../services/inventoryService'
import { contains, dateLabel, money, number, total } from '../utils/format'
import { exportFinanceReport } from '../utils/exportReport'

const back = '/keuangan'
const periods = ['Bulan ini', '30 Hari', 'Kuartal', 'Rentang tanggal']
const transactionLabel = { income: 'Pemasukan', expense: 'Pengeluaran' }

function periodStart(preset, today) {
  if (preset === '30 Hari') return dateOffset(-29)
  if (preset === 'Kuartal') {
    const [year, month] = today.split('-')
    const firstMonth = Math.floor((Number(month) - 1) / 3) * 3 + 1
    return year + '-' + String(firstMonth).padStart(2, '0') + '-01'
  }
  return today.slice(0, 7) + '-01'
}

function FinanceXaiPanel({ today, latestRecordDate }) {
  const [targetDate, setTargetDate] = useState(() => {
    const saved = getXaiCache('meta', 'finance-date')
    return saved && saved <= today ? saved : (latestRecordDate && latestRecordDate <= today ? latestRecordDate : today)
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [report, setReport] = useState(() => getCachedFinanceXai(targetDate))
  const [cooldownSeconds, setCooldownSeconds] = useState(() => getRefreshCooldownSeconds('finance', targetDate))
  const lockRef = useRef(false)
  const abortRef = useRef(null)

  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => {
    setCooldownSeconds(getRefreshCooldownSeconds('finance', targetDate))
  }, [targetDate])
  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined
    const timer = setInterval(() => {
      setCooldownSeconds(getRefreshCooldownSeconds('finance', targetDate))
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldownSeconds, targetDate])
  useEffect(() => {
    if (!getXaiCache('meta', 'finance-date') && latestRecordDate && latestRecordDate < today && targetDate === today) {
      setTargetDate(latestRecordDate)
      setReport(getCachedFinanceXai(latestRecordDate))
    }
  }, [latestRecordDate, today, targetDate])

  function handleDateChange(nextDate) {
    setTargetDate(nextDate)
    writeXaiCache('meta', 'finance-date', nextDate)
    setError('')
    setReport(getCachedFinanceXai(nextDate))
    setCooldownSeconds(getRefreshCooldownSeconds('finance', nextDate))
  }

  async function runAnalysis(forceRefresh = false) {
    if (lockRef.current) return
    const selected = targetDate && targetDate <= today ? targetDate : today
    if (forceRefresh) {
      const wait = getRefreshCooldownSeconds('finance', selected)
      if (wait > 0) {
        setCooldownSeconds(wait)
        setError('Analisis baru saja diperbarui. ' + formatCooldownLabel(wait) + ' sebelum memperbarui lagi.')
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
      const data = await getFinanceXaiRecap(selected, controller.signal, forceRefresh)
      setReport(data)
      if (forceRefresh) {
        setCooldownSeconds(markRefreshCooldown('finance', selected, 60))
      }
    } catch (err) {
      if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
        const retryWait = parseRetryAfterSeconds(err, 60)
        if (err?.response?.status === 429 && retryWait > 0) {
          const applied = markRefreshCooldown('finance', selected, retryWait)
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

  const isDefisit = Boolean(report?.headline?.toLowerCase().includes('defisit'))
  const isSurplus = Boolean(report?.headline?.toLowerCase().includes('surplus'))
  const netMatch = report?.headline?.match(/-?Rp\s?\d+(?:\.\d{3})*(?:,\d+)?/)?.[0]
  const netDisplay = netMatch
    ? (isSurplus && !netMatch.startsWith('-') ? '+ ' + netMatch : netMatch)
    : null
  const heroBoxClass = isDefisit
    ? 'border-[#f4cdd2] bg-[#fff5f6]'
    : isSurplus
      ? 'border-[#cbe9d7] bg-[#f2fbf6]'
      : 'border-[var(--line)] bg-[#f8f9fb]'

  return <Panel className="grid gap-4 finance-analysis">
    <div className="heading finance-analysis-header">
      <div className="finance-control-title">
        <span className="finance-control-icon"><Sparkles size={18} aria-hidden="true" /></span>
        <div>
          <div className="actions">
            <h2>Analisis XAI Harian</h2>
            {report && <Badge tone={report.source === 'statistical_fallback' ? 'orange' : 'green'}>
              {report.source === 'statistical_fallback' ? 'Estimasi statistik' : 'Ringkasan AI'}
            </Badge>}
            {report?.cached && <Badge tone="neutral">Tersimpan</Badge>}
          </div>
          <small>Ringkasan kas dan perbandingan 7 hari (WITA)</small>
        </div>
      </div>
      <div className="actions finance-analysis-actions">
        <Input label="Tanggal analisis" aria-label="Tanggal analisis (WITA)" type="date" max={today} value={targetDate} onChange={event => handleDateChange(event.target.value)} />
        <Button loading={loading} onClick={() => runAnalysis(false)}>Analisis XAI Harian</Button>
        {report && <Button variant="secondary" disabled={loading || cooldownSeconds > 0} onClick={() => runAnalysis(true)}>
          <RefreshCw size={16} aria-hidden="true" />
          {cooldownSeconds > 0 ? formatCooldownLabel(cooldownSeconds) : 'Perbarui'}
        </Button>}
      </div>
    </div>

    {error && <p className="danger" role="alert">{error}</p>}

    {report && <div className="grid gap-4" aria-live="polite">
      {(report.data_status === 'empty' || report.data_status === 'sparse' || report.guardrail_triggered) && <div className="flex items-center gap-2 rounded-lg border border-[#f2d4ba] bg-[#fff7ef] px-3.5 py-2.5 text-[13px]">
        <Info size={16} className="orange shrink-0" aria-hidden="true" />
        <span>
          {report.data_status === 'empty'
            ? 'Belum ada catatan transaksi pada tanggal ini.'
            : report.data_status === 'sparse'
              ? `Perbandingan 7 hari belum tersedia — Data pembanding masih terbatas, sehingga ringkasan hanya membaca tanggal ${report.target_date ? dateLabel(report.target_date) : dateLabel(targetDate)}.`
              : 'Guardrail validasi aktif untuk menjaga akurasi angka.'}
        </span>
      </div>}

      <div className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${heroBoxClass}`}>
        <div className="grid gap-1 max-w-2xl">
          <span className={`text-[11px] font-bold tracking-wide uppercase ${isDefisit ? 'danger' : isSurplus ? 'green' : ''}`}>
            Kondisi Kas {report.target_date && report.target_date !== today ? dateLabel(report.target_date) : 'Hari Ini'}{isSurplus ? ': Surplus' : isDefisit ? ': Defisit' : ''}
          </span>
          <h3 className="text-[17px] font-bold">{report.headline}</h3>
          <p>{report.staff_report_summary}</p>
        </div>
        {netDisplay && <div className="text-right">
          <small>Selisih Arus Kas</small>
          <strong className={`text-2xl font-bold ${isDefisit ? 'danger' : isSurplus ? 'green' : ''}`}>{netDisplay}</strong>
        </div>}
      </div>

      {report.highlights?.length > 0 && <div className="grid gap-4 md:grid-cols-2">
        {report.highlights.map((item, idx) => <div key={item.topic + '-' + idx} className="grid gap-2 rounded-xl border border-[var(--line)] bg-white p-4">
          <div className="heading">
            <strong>{item.label}</strong>
            <Badge tone="neutral">{item.comparison_to_7d}</Badge>
          </div>
          <strong className={`text-2xl font-bold ${item.topic === 'income' ? 'green' : ''}`}>{item.value_formatted}</strong>
          <small>{item.detail}</small>
        </div>)}
      </div>}

      {report.notes_for_owner?.length > 0 && <div className="grid gap-2 rounded-xl border border-[var(--line)] bg-[#f8f9fb] p-4">
        <span className="text-[11px] font-bold tracking-wide uppercase text-[var(--muted)]">Catatan untuk Pemilik</span>
        <ul className="grid gap-1 list-disc pl-5">
          {report.notes_for_owner.map((note, idx) => <li key={idx}><small>{note}</small></li>)}
        </ul>
      </div>}
    </div>}
  </Panel>
}

export default function Keuangan() {
  const { notify } = useDemo()
  const custom = usePeriod(30)
  const [preset, setPreset] = useState(periods[0])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [exporting, setExporting] = useState(false)
  const exportLock = useRef(false)
  const today = dateOffset()
  const isCustom = preset === 'Rentang tanggal'
  const start = isCustom ? custom.start : periodStart(preset, today)
  const end = isCustom ? custom.end : today
  const load = useCallback(signal => getFinances(start, end, signal), [start, end])
  const finance = useApiQuery(load)
  const records = finance.value?.records ?? []
  const latestRecordDate = records.reduce((max, row) => (row.date && row.date > max ? row.date : max), '')
  const expenses = records.filter(row => row.type === 'expense')
  const incomes = records.filter(row => row.type === 'income')
  const costs = finance.value?.expense ?? 0
  const trend = [...new Set([...incomes, ...expenses].map(row => row.date))].sort().map(date => ({
    label: dateLabel(date),
    gross: total(incomes.filter(row => row.date === date), row => row.amount),
    costs: total(expenses.filter(row => row.date === date), row => row.amount),
  }))
  const distribution = [...new Set(expenses.map(row => row.category))].map(name => ({
    name, amount: total(expenses.filter(row => row.category === name), row => row.amount),
  })).sort((a, b) => b.amount - a.amount)
  const matchesCategory = row => !category || row.category === category || (category === 'Penjualan' && row.category === 'Penjualan Kasir')
  const transactions = records.filter(row => matchesCategory(row) && contains(query, row.name, row.category, row.method, row.counterparty, row.origin))
  const categories = new Set(records.map(row => row.category === 'Penjualan Kasir' ? 'Penjualan' : row.category))
  async function exportReport() {
    if (exportLock.current || !finance.value) return
    exportLock.current = true
    setExporting(true)
    try {
      await exportFinanceReport({ start, end, records })
    } catch {
      notify('Laporan Excel gagal dibuat.', true)
    } finally {
      exportLock.current = false
      setExporting(false)
    }
  }

  return <>
    <Heading title="Keuangan" className="heading-compact">
      <div className="actions">
        <Link className="button primary" to="pemasukan/baru">Catat pemasukan</Link>
        <Link className="button secondary" to="baru">Catat pengeluaran</Link>
      </div>
    </Heading>
    <Panel className="finance-period">
      <div className="finance-control-title">
        <span className="finance-control-icon"><CalendarDays size={18} aria-hidden="true" /></span>
        <div>
          <h2>Periode laporan</h2>
          <small>{start ? dateLabel(start) : 'Awal'} – {end ? dateLabel(end) : 'Sekarang'}</small>
        </div>
      </div>
      <div className="finance-period-presets" role="group" aria-label="Pilihan periode laporan">
        {periods.map(value => <Button key={value} variant={preset === value ? 'primary' : 'secondary'} aria-pressed={preset === value} onClick={() => setPreset(value)}>{value}</Button>)}
      </div>
      <Button className="finance-period-download" variant="secondary" loading={exporting} disabled={!finance.value} onClick={exportReport}>
        <Download size={16} aria-hidden="true" />Unduh Excel
      </Button>
      {isCustom && <div className="finance-period-range"><Period period={custom} /></div>}
    </Panel>
    <FinanceXaiPanel today={today} latestRecordDate={latestRecordDate} />
    {!finance.value ? <ApiStatus {...finance} label="Memuat transaksi keuangan…" /> : <>
    <section className="summary-kpi-grid finance-kpis" aria-label="Ringkasan keuangan">
      <KpiCard label="Uang masuk" value={finance.value.income} currency tone="success" icon={ArrowDownLeft} />
      <KpiCard label="Uang keluar" value={costs} currency icon={ArrowUpRight} />
      <KpiCard label="Selisih arus kas" value={finance.value.balance} currency tone={finance.value.balance >= 0 ? 'success' : 'danger'}
        icon={Wallet} detail="Pemasukan dikurangi pengeluaran" />
    </section>
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
      <Panel title="Arus kas harian"><Trend data={trend} formatYAxis={number} formatTooltip={money} series={ [['gross', 'Uang masuk', '#fa7315'], ['costs', 'Uang keluar', '#64748b']] } /></Panel>
      <Panel title="Uang dipakai untuk">
        {!distribution.length && <p className="empty">Belum ada pengeluaran untuk periode ini.</p>}
        <ul className="grid gap-4">{distribution.map(({ name, amount }) => <li key={name} className="grid gap-2">
          <div className="heading"><strong>{name}</strong><small>{Math.round(amount / costs * 100)}% · {money(amount)}</small></div>
          <progress className="h-2 w-full accent-orange-600" aria-label={'Porsi pengeluaran ' + name} value={amount} max={costs} />
        </li>)}</ul>
      </Panel>
    </div>
    <Panel>
      <DataTable title="Transaksi keuangan terkini"
        resetKey={JSON.stringify([preset, start, end, category, query])} rows={transactions} pageSize={5} columns={[
        ['Tanggal', row => dateLabel(row.date)], ['Aktivitas / rincian', row => <><strong>{row.name}</strong>{row.origin && <small>{row.origin}</small>}</>],
        ['Kategori / metode', row => <>{row.category}{row.method && <small>{row.method}</small>}</>],
        ['Jumlah uang', row => <strong className={row.type === 'income' ? 'green' : 'danger'}>{row.type === 'income' ? '+' : '−'} {money(row.amount)}</strong>],
        ['Jenis', row => <Badge tone={row.type === 'income' ? 'green' : 'orange'}>{transactionLabel[row.type]}</Badge>],
        ['Dokumen', row => <Link className="button table-action-icon table-action-detail" to={(row.type === 'income' ? 'pemasukan/' : '') + row.id} state={{ date: row.date }} aria-label={'Detail ' + row.name} title="Detail"><Eye size={16} aria-hidden="true" /></Link>],
      ]}>
        <div className="actions mb-4" role="group" aria-label="Kategori transaksi">{['', ...categories].map(value => <Button key={value} variant={category === value ? 'primary' : 'secondary'} aria-pressed={category === value} onClick={() => setCategory(value)}>{value || 'Semua'}</Button>)}</div>
        <Input className="mb-4" type="search" aria-label="Cari transaksi" placeholder="Cari transaksi..." value={query} onChange={event => setQuery(event.target.value)} />
      </DataTable>
    </Panel>
    </>}
  </>
}

export function KeuanganEditor({ create = false, type = 'expense' }) {
  const { id } = useParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const { notify } = useDemo()
  const requestKey = useRequestKey()
  const [error, setError] = useState('')
  const date = state?.date
  const load = useCallback(signal => getFinance(id, type, date, signal), [id, type, date])
  const detail = useApiQuery(create ? null : load)
  const record = detail.value
  if (!create && record === undefined) return <ApiStatus {...detail} label="Memuat detail transaksi…" />
  if (!create && !record) return <Panel title="Transaksi tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  const label = transactionLabel[type].toLowerCase()
  const fields = [
    { key: 'name', label: 'Keterangan', required: true, minLength: 2, maxLength: 500, multiline: true },
    { key: 'category', label: 'Kategori', options: type === 'income' ? incomeCategories : expenseCategories, required: true },
    { key: 'amount', label: 'Nominal (Rp)', required: true, type: 'number', min: 0.01, max: 9999999999, step: 0.01, inputMode: 'decimal', display: money },
    { key: 'date', label: 'Tanggal', type: 'date', required: true, max: dateOffset(), initial: dateOffset(), display: dateLabel },
    { key: 'method', label: 'Metode pembayaran', options: [{ id: '', name: 'Pilih metode' }, ...receiptMethods] },
    { key: 'counterparty', label: type === 'income' ? 'Diterima dari' : 'Dibayar kepada', maxLength: 120 },
    ...(!create ? [{ key: 'origin', label: 'Sumber' }, { key: 'recordedBy', label: 'Dicatat oleh' }] : []),
  ]
  async function submit(values) {
    setError('')
    try {
      await saveFinance(values, type, requestKey)
      notify('Transaksi keuangan disimpan.')
      navigate(back)
    } catch (error) {
      setError(apiError(error))
    }
  }
  return <RecordEditor title={(create ? 'Catat ' : 'Detail ') + label} section="Informasi transaksi" fields={fields}
    back={back} record={record} onSave={create ? submit : undefined} formError={error} />
}
