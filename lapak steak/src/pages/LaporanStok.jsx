import { Download } from 'lucide-react'
import { useState } from 'react'
import { useDemo } from '../context/DemoContext.js'
import { Heading, Panel } from '../components/ui/Screen'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'
import DataTable from '../components/ui/DataTable'
import StatCard from '../components/ui/StatCard'
import Period, { usePeriod } from '../components/ui/Period'
import { contains, dateLabel, number } from '../utils/format'
import { exportStock } from '../utils/exportReport'

const types = [
  { id: 'masuk', name: 'Stok masuk', tone: 'green' },
  { id: 'pakai', name: 'Stok terpakai', tone: 'orange' },
  { id: 'buang', name: 'Bahan rusak', tone: 'danger' },
]

export default function LaporanStok() {
  const { data, notify } = useDemo()
  const period = usePeriod()
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const periodRows = data.moves.filter(row => period.includes(row.date))
  const rows = periodRows.filter(row => (!type || row.type === type) && contains(search, row.name, row.note)).sort((a, b) => b.date.localeCompare(a.date))
  const columns = [
    ['Tanggal', row => dateLabel(row.date)], ['Bahan baku', row => row.name],
    ['Jenis', row => types.find(option => option.id === row.type)?.name ?? row.type], ['Jumlah', row => number(row.quantity) + ' ' + row.unit], ['Catatan', row => row.note || '—'],
  ]
  return <>
    <Heading title="Laporan Stok" />
    <Panel className="heading">
      <div><strong>Periode laporan</strong><small>{period.start ? dateLabel(period.start) : 'Awal'} – {period.end ? dateLabel(period.end) : 'Sekarang'}</small></div>
      <div className="toolbar print:hidden"><Period period={period} /></div>
    </Panel>
    <div className="grid gap-4 sm:grid-cols-3">{types.map(({ id, name, tone }) => <StatCard key={id} label={name} tone={tone} value={periodRows.filter(row => row.type === id).length + ' catatan'} />)}</div>
    <Panel title="Rincian stok">
      <div className="toolbar mb-4 print:hidden">
        <Input label="Cari bahan" type="search" value={search} onChange={event => setSearch(event.target.value)} />
        <Input label="Jenis catatan" options={[{ id: '', name: 'Semua jenis' }, ...types]} value={type} onChange={event => setType(event.target.value)} />
        <Button disabled={!rows.length} onClick={async () => {
          try {
            await exportStock(rows)
          } catch {
            notify('Laporan Excel gagal dibuat.')
          }
        }}><Download size={16} aria-hidden="true" />Unduh Excel</Button>
      </div>
      <DataTable rows={rows} columns={columns} empty="Tidak ada catatan stok untuk pilihan ini." />
    </Panel>
  </>
}
