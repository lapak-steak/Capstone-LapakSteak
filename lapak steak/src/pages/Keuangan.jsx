import { Download, Eye, ArrowLeft, Pencil, CircleX } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel, Badge } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import DataTable from '../components/ui/DataTable'
import StatCard from '../components/ui/StatCard'
import Period, { usePeriod } from '../components/ui/Period'
import RecordEditor from '../components/ui/RecordEditor'
import Confirm from '../components/ui/Confirm'
import { Trend } from '../components/charts/Charts'
import { useRecordRoute } from '../hooks/useRecordRoute'
import { dateOffset } from '../data/mockInventory'
import { removeRecord, saveRecord } from '../services/demoService'
import { contains, dateLabel, money, orderValue, total } from '../utils/format'
import { exportExcel } from '../utils/exportReport'

const back = '/keuangan'
const categories = ['Bahan baku', 'Operasional', 'Utilitas', 'Lainnya']
const filters = [['Semua', ''], ['Penjualan', 'Penjualan'], ['Belanja Bahan Baku', 'Bahan baku'], ['Operasional', 'Operasional']]
const periods = ['Bulan ini', '30 Hari', 'Kuartal', 'Rentang tanggal']
const pageSize = 5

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
  const { data, notify } = useDemo()
  const custom = usePeriod(30)
  const [preset, setPreset] = useState(periods[0])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [exporting, setExporting] = useState(false)
  const exportLock = useRef(false)
  const today = dateOffset()
  const isCustom = preset === 'Rentang tanggal'
  const start = isCustom ? custom.start : periodStart(preset, today)
  const end = isCustom ? custom.end : today
  const includes = date => (!start || date >= start) && (!end || date <= end)
  const expenses = data.expenses.filter(row => includes(row.date))
  const incomes = data.incomes.filter(row => includes(row.date))
  const orders = data.orders.filter(row => row.status === 'Tersimpan' && includes(row.date))
  const gross = total(incomes, row => row.amount)
  const costs = total(expenses, row => row.amount)
  const trend = [...new Set([...incomes, ...expenses].map(row => row.date))].sort().map(date => ({
    label: dateLabel(date),
    gross: total(incomes.filter(row => row.date === date), row => row.amount),
    costs: total(expenses.filter(row => row.date === date), row => row.amount),
  }))
  const distribution = [...new Set(expenses.map(row => row.category))].map(name => ({
    name, amount: total(expenses.filter(row => row.category === name), row => row.amount),
  })).sort((a, b) => b.amount - a.amount)
  const transactions = [
    ...incomes.map(row => ({ ...row, id: 'in-' + row.id, href: 'pemasukan/' + row.id, type: 'Pemasukan' })),
    ...expenses.map(row => ({ ...row, id: 'out-' + row.id, href: row.id, type: 'Pengeluaran' })),
  ].filter(row => (!category || row.category === category) && contains(query, row.name, row.category, row.method, row.source))
    .sort((a, b) => b.date.localeCompare(a.date))
  const pages = Math.max(1, Math.ceil(transactions.length / pageSize))
  const current = Math.min(page, pages)
  const offset = (current - 1) * pageSize
  async function exportReport() {
    if (exportLock.current) return
    exportLock.current = true
    setExporting(true)
    try {
      await exportExcel('laporan-keuangan', 'Laporan Keuangan', [
        ['Tanggal', 15, 'dd/mm/yyyy'], ['Keterangan', 32], ['Kategori', 20], ['Metode', 17],
        ['Diterima dari', 24], ['Jenis', 17], ['Nominal (Rp)', 21, '"Rp" #,##0'],
      ], transactions.map(row => [row.date, row.name, row.category, row.method, row.source, row.type, row.amount]))
    } catch {
      notify('Laporan Excel gagal dibuat.', true)
    } finally {
      exportLock.current = false
      setExporting(false)
    }
  }

  return <>
    <Heading title="Keuangan" className="heading-compact" badge={<Badge tone="neutral">Mode demo</Badge>} />
    <Panel className="grid gap-4">
      <div className="heading">
        <div><strong>Periode laporan</strong><small>{start ? dateLabel(start) : 'Awal'} – {end ? dateLabel(end) : 'Sekarang'}</small></div>
        <div className="actions">
          {periods.map(value => <Button key={value} variant={preset === value ? 'primary' : 'secondary'} aria-pressed={preset === value} onClick={() => { setPreset(value); setPage(1) }}>{value}</Button>)}
          <Button variant="secondary" loading={exporting} disabled={!transactions.length} onClick={exportReport}><Download size={16} aria-hidden="true" />Unduh Excel</Button>
        </div>
      </div>
      {isCustom && <div className="toolbar"><Period period={{ ...custom, setStart: value => { custom.setStart(value); setPage(1) }, setEnd: value => { custom.setEnd(value); setPage(1) } }} /></div>}
    </Panel>
    <div className="grid gap-4 sm:grid-cols-3"><StatCard label="Uang masuk" value={money(gross)} tone="green" /><StatCard label="Uang keluar" value={money(costs)} /><StatCard label="Selisih arus kas" value={money(gross - costs)} tone={gross >= costs ? 'green' : 'danger'} /></div>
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
      <div className="actions mb-4">{filters.map(([label, value]) => <Button key={label} variant={category === value ? 'primary' : 'secondary'} aria-pressed={category === value} onClick={() => { setCategory(value); setPage(1) }}>{label}</Button>)}</div>
      <Input className="mb-4" type="search" aria-label="Cari transaksi" placeholder="Cari transaksi..." value={query} onChange={event => { setQuery(event.target.value); setPage(1) }} />
      <DataTable rows={transactions.slice(offset, offset + pageSize)} columns={[
        ['Tanggal', row => dateLabel(row.date)], ['Aktivitas / rincian', row => <><strong>{row.name}</strong>{row.source && <small>{row.source}</small>}</>],
        ['Kategori / metode', row => <>{row.category}{row.method && <small>{row.method}</small>}</>],
        ['Jumlah uang', row => <strong className={row.type === 'Pemasukan' ? 'green' : 'danger'}>{row.type === 'Pemasukan' ? '+' : '−'} {money(row.amount)}</strong>],
        ['Jenis', row => <Badge tone={row.type === 'Pemasukan' ? 'green' : 'orange'}>{row.type}</Badge>],
        ['Dokumen', row => <div className="actions"><Link className="button table-action-icon table-action-detail" to={row.href} aria-label={'Detail ' + row.name} title="Detail"><Eye size={16} aria-hidden="true" /></Link>{row.receipt && <a className="button secondary table-action-icon" href={row.receipt.dataUrl} download={row.receipt.name} aria-label={'Unduh bukti ' + row.name} title="Unduh bukti"><Download size={18} aria-hidden="true" /></a>}</div>],
      ]} />
      <div className="heading mt-4">
        <small>{transactions.length ? 'Menampilkan ' + (offset + 1) + '–' + Math.min(offset + pageSize, transactions.length) + ' dari ' + transactions.length + ' transaksi' : '0 transaksi'}</small>
        {pages > 1 && <div className="actions"><Button variant="secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>Sebelumnya</Button><Badge>{current} / {pages}</Badge><Button variant="secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>Berikutnya</Button></div>}
      </div>
    </Panel>
    {orders.length > 0 && <small>Estimasi nilai pesanan Kasir pada periode ini {money(total(orders, orderValue))}. Rekap uang masuk memakai transaksi penerimaan yang dicatat.</small>}
  </>
}

export function KeuanganEditor({ create = false }) {
  const { record, id, mode, save, notify } = useRecordRoute('expenses', back)
  const [cancel, setCancel] = useState(false)
  if (!create && !record) return <Panel title="Transaksi tidak ditemukan"><Link className="button secondary compact" to={back}><ArrowLeft size={16} aria-hidden="true" />Kembali</Link></Panel>
  const edit = create || mode === 'edit'
  const fields = [
    { key: 'name', label: 'Nama pengeluaran', required: true, maxLength: 120 },
    { key: 'category', label: 'Kategori pengeluaran', options: categories, required: true, initial: categories[0] },
    { key: 'amount', label: 'Nominal (Rp)', required: true, type: 'number', min: 1, display: money },
    { key: 'date', label: 'Tanggal', type: 'date', required: true, max: dateOffset(), initial: dateOffset(), display: dateLabel },
    { key: 'note', label: 'Catatan', multiline: true, maxLength: 500 },
  ]
  function submit(values) {
    if (!values.name.trim()) return notify('Nama pengeluaran wajib diisi.', true)
    save(() => saveRecord('expenses', { ...values, name: values.name.trim(), amount: Number(values.amount) }, id), 'Pengeluaran disimpan.')
  }
  return <><RecordEditor title={create ? 'Catat pengeluaran' : edit ? 'Edit draft pengeluaran' : 'Detail transaksi'} section="Informasi pengeluaran" fields={fields} back={back} record={record} onSave={edit ? submit : undefined} summary={record && money(record.amount)}>
    <div className="actions mt-5"><Link className="button secondary" to={back + '/' + id + '/edit'}><Pencil size={16} aria-hidden="true" />Ubah</Link><Button variant="danger-button" onClick={() => setCancel(true)}><CircleX size={16} aria-hidden="true" />Batalkan draft</Button></div>
  </RecordEditor>{cancel && <Confirm title="Batalkan draft pengeluaran" label="Batalkan draft" onClose={() => setCancel(false)} onConfirm={() => save(() => removeRecord('expenses', id), 'Pengeluaran dibatalkan.')}>Batalkan draft {record.name}?</Confirm>}</>
}
