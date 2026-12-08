import { Download, Eye, ArrowLeft } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import DataTable from '../components/ui/DataTable'
import StatCard from '../components/ui/StatCard'
import Period, { usePeriod } from '../components/ui/Period'
import RecordEditor from '../components/ui/RecordEditor'
import ApiStatus from '../components/ui/ApiStatus'
import { Trend } from '../components/charts/Charts'
import { useApiQuery, useRequestKey } from '../hooks/useApiQuery'
import { expenseCategories, getFinance, getFinances, incomeCategories, receiptMethods, saveFinance } from '../services/financeService'
import { apiError, dateOffset } from '../services/inventoryService'
import { contains, dateLabel, money, total } from '../utils/format'
import { exportExcel } from '../utils/exportReport'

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
    if (exportLock.current) return
    exportLock.current = true
    setExporting(true)
    try {
      await exportExcel('laporan-keuangan', 'Laporan Keuangan', [
        ['Tanggal', 15, 'dd/mm/yyyy'], ['Keterangan', 32], ['Kategori', 20], ['Metode', 17],
        ['Diterima dari', 24], ['Jenis', 17], ['Nominal (Rp)', 21, '"Rp" #,##0'],
      ], transactions.map(row => [row.date, row.name, row.category, row.method, row.counterparty, transactionLabel[row.type], row.amount]))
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
    <Panel className="grid gap-4">
      <div className="heading">
        <div><strong>Periode laporan</strong><small>{start ? dateLabel(start) : 'Awal'} – {end ? dateLabel(end) : 'Sekarang'}</small></div>
        <div className="actions">
          {periods.map(value => <Button key={value} variant={preset === value ? 'primary' : 'secondary'} aria-pressed={preset === value} onClick={() => setPreset(value)}>{value}</Button>)}
          <Button variant="secondary" loading={exporting} disabled={!transactions.length} onClick={exportReport}><Download size={16} aria-hidden="true" />Unduh Excel</Button>
        </div>
      </div>
      {isCustom && <div className="toolbar"><Period period={custom} /></div>}
    </Panel>
    {!finance.value ? <ApiStatus {...finance} label="Memuat transaksi keuangan…" /> : <>
    <div className="grid gap-4 sm:grid-cols-3"><StatCard label="Uang masuk" value={money(finance.value.income)} tone="green" /><StatCard label="Uang keluar" value={money(costs)} /><StatCard label="Selisih arus kas" value={money(finance.value.balance)} tone={finance.value.balance >= 0 ? 'green' : 'danger'} /></div>
    <div className="grid gap-6 xl:grid-cols-[1.9fr_1fr]">
      <Panel title="Arus kas harian"><Trend data={trend} series={ [['gross', 'Uang masuk', '#fa7315'], ['costs', 'Uang keluar', '#64748b']] } /></Panel>
      <Panel title="Uang dipakai untuk">
        {!distribution.length && <p className="empty">Belum ada pengeluaran untuk periode ini.</p>}
        <ul className="grid gap-4">{distribution.map(({ name, amount }) => <li key={name} className="grid gap-2">
          <div className="heading"><strong>{name}</strong><small>{Math.round(amount / costs * 100)}% · {money(amount)}</small></div>
          <progress className="h-2 w-full accent-orange-600" aria-label={'Porsi pengeluaran ' + name} value={amount} max={costs} />
        </li>)}</ul>
      </Panel>
    </div>
    <Panel title="Transaksi keuangan terkini">
      <div className="actions mb-4">{['', ...categories].map(value => <Button key={value} variant={category === value ? 'primary' : 'secondary'} aria-pressed={category === value} onClick={() => setCategory(value)}>{value || 'Semua'}</Button>)}</div>
      <Input className="mb-4" type="search" aria-label="Cari transaksi" placeholder="Cari transaksi..." value={query} onChange={event => setQuery(event.target.value)} />
      <DataTable key={JSON.stringify([preset, start, end, category, query])} rows={transactions} pageSize={5} columns={[
        ['Tanggal', row => dateLabel(row.date)], ['Aktivitas / rincian', row => <><strong>{row.name}</strong>{row.origin && <small>{row.origin}</small>}</>],
        ['Kategori / metode', row => <>{row.category}{row.method && <small>{row.method}</small>}</>],
        ['Jumlah uang', row => <strong className={row.type === 'income' ? 'green' : 'danger'}>{row.type === 'income' ? '+' : '−'} {money(row.amount)}</strong>],
        ['Jenis', row => <Badge tone={row.type === 'income' ? 'green' : 'orange'}>{transactionLabel[row.type]}</Badge>],
        ['Dokumen', row => <Link className="button table-action-icon table-action-detail" to={(row.type === 'income' ? 'pemasukan/' : '') + row.id} state={{ date: row.date }} aria-label={'Detail ' + row.name} title="Detail"><Eye size={16} aria-hidden="true" /></Link>],
      ]} />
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
    ...(!create ? [{ key: 'origin', label: 'Sumber' }] : []),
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
