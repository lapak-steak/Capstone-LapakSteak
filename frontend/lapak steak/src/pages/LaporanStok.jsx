import { Download, Eye } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Badge, Panel } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import { useStockHistory } from '../hooks/useStockHistory'
import ApiStatus from '../components/ui/ApiStatus'
import DataTable from '../components/ui/DataTable'
import Period, { usePeriod } from '../components/ui/Period'
import { recordedTime } from '../services/inventoryService'
import { contains, dateLabel, number } from '../utils/format'
import { exportStock } from '../utils/exportReport'

const types = {
  masuk: { name: 'Stok masuk', tone: 'green', sign: '+' },
  pakai: { name: 'Stok terpakai', tone: 'orange', sign: '−' },
  buang: { name: 'Bahan rusak', tone: 'danger', sign: '−' },
}
const filters = [['', { name: 'Semua', tone: 'neutral' }], ...Object.entries(types)]

export default function LaporanStok() {
  const { notify } = useDemo()
  const period = usePeriod()
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [exporting, setExporting] = useState(false)
  const exportLock = useRef(false)
  const history = useStockHistory(period.start, period.end)
  const matches = history.value?.filter(row => contains(search, row.name, row.note))
  const rows = matches?.filter(row => !type || row.type === type)
  const columns = [
    ['Bahan baku', row => <strong>{row.name}</strong>],
    ['Tanggal pencatatan', row => row.recordedAt ? recordedTime(row.recordedAt) : dateLabel(row.date)],
    ['Jenis mutasi', row => <Badge tone={types[row.type]?.tone ?? 'neutral'}>{types[row.type]?.name ?? row.type}</Badge>],
    ['Jumlah mutasi', row => <strong className={types[row.type]?.tone}>{types[row.type]?.sign}{number(row.quantity)} {row.unit}</strong>],
    ['Detail', row => <Link className="button table-action-icon table-action-detail" to={'/catat-stok/' + row.id} state={{ date: row.date }} aria-label={'Detail catatan ' + row.name} title="Detail"><Eye size={16} aria-hidden="true" /></Link>],
  ]

  async function download() {
    if (exportLock.current || !rows?.length) return
    exportLock.current = true
    setExporting(true)
    try {
      await exportStock(rows)
    } catch {
      notify('Laporan Excel gagal dibuat.', true)
    } finally {
      exportLock.current = false
      setExporting(false)
    }
  }

  return <Panel>
    <DataTable title="Riwayat dan laporan stok"
      resetKey={JSON.stringify([search, type, period.start, period.end])}
      rows={rows} columns={columns} empty="Tidak ada mutasi stok untuk filter ini."
      loading={<ApiStatus {...history} label="Memuat riwayat stok…" />}>
      <div className="toolbar stock-history-toolbar mb-4 print:hidden">
        <Input label="Cari bahan" type="search" value={search} onChange={event => setSearch(event.target.value)} />
        <Period period={period} />
        <Button variant="secondary" disabled={!rows?.length} loading={exporting} onClick={download}>
          <Download size={16} aria-hidden="true" />Unduh Excel
        </Button>
      </div>
      {matches && <div className="stock-movement-filters mb-4 print:hidden" role="group" aria-label="Filter jenis mutasi">
        {filters.map(([id, { name, tone }]) => <Button key={id} variant="secondary" className={'stock-movement-filter ' + tone}
          aria-pressed={type === id} onClick={() => setType(id)}>
          {name}<span>{id ? matches.filter(row => row.type === id).length : matches.length}</span>
        </Button>)}
      </div>}
    </DataTable>
  </Panel>
}
