import { Link } from 'react-router-dom'
import { useDemo } from '../context/DemoContext.js'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import StatCard from '../components/ui/StatCard'
import DataTable from '../components/ui/DataTable'
import { useApiQuery } from '../hooks/useApiQuery'
import ApiStatus from '../components/ui/ApiStatus'
import { recordedTime } from '../services/inventoryService'
import { getLatestPrediction } from '../services/shoppingService'
import { dateLabel, money, number, total } from '../utils/format'

export default function PrediksiBelanja() {
  const { ingredients } = useDemo()
  const resource = useApiQuery(getLatestPrediction)
  const prediction = resource.value
  const items = new Map(ingredients.value?.map(row => [row.id, row]))
  const recommendations = prediction?.rows.filter(row => row.recommended > 0) ?? []
  const hasPrices = recommendations.every(row => items.get(row.id)?.price != null)

  return <>
    <Heading title="Prediksi Belanja" />
    {!prediction ? <ApiStatus {...resource} label="Memuat hasil prediksi…" /> : <>
      <Panel className="prediction-schedule">
        <div><small>Target kebutuhan</small><strong>{prediction.targetDate ? dateLabel(prediction.targetDate) : '—'}</strong></div>
        <div><small>Terakhir dihitung</small><strong>{recordedTime(prediction.refreshedAt)}</strong></div>
        <div><small>Jadwal berikutnya · tiap {prediction.intervalDays} hari</small><strong>{recordedTime(prediction.nextRefreshAt)}</strong></div>
        {prediction.stale && <p className="notice">Stok berubah sejak hasil ini dihitung. Gunakan stok aktual sebagai acuan sebelum belanja.</p>}
      </Panel>
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Bahan disarankan dibeli" value={recommendations.length + ' bahan'} />
        <StatCard label="Estimasi anggaran" value={hasPrices ? money(total(recommendations, row => row.recommended * items.get(row.id).price)) : '—'}
          detail={!hasPrices ? 'Harga sebagian bahan belum tersedia.' : undefined} tone="orange" />
      </div>
      <Panel title="Saran belanja">
        <DataTable rows={recommendations} empty={prediction.rows.length ? 'Tidak ada bahan yang perlu dibeli.' : 'Belum ada data bahan untuk prediksi ini.'} columns={[
          ['Bahan baku', row => <strong>{row.name}</strong>],
          ['Stok saat dihitung', row => number(row.stock) + ' ' + row.unit],
          ['Perkiraan terpakai', row => number(row.usage) + ' ' + row.unit],
          ['Saran beli', row => <Badge tone="orange">+{number(row.recommended)} {row.unit}</Badge>],
          ['Tindakan', row => items.get(row.id)?.active &&
            <Link className="button secondary" to="/catat-stok/baru/masuk" state={{ itemId: row.id }}>Catat stok masuk<span className="sr-only"> untuk {row.name}</span></Link>],
        ]} />
      </Panel>
    </>}
  </>
}
