import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { useDemo } from '../context/DemoContext.js'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import StatCard from '../components/ui/StatCard'
import Button from '../components/ui/Button'
import DataTable from '../components/ui/DataTable'
import { dateOffset } from '../data/mockInventory'
import { OWNER } from '../services/access'
import { money, number, total } from '../utils/format'
import { estimateShopping, suggestedPurchaseQuantity } from '../services/shoppingService'

export default function PrediksiBelanja() {
  const { data, session } = useDemo()
  const owner = session.role === OWNER
  const snapshot = () => ({ data, date: dateOffset(), rows: estimateShopping(data) })
  const [prediction, setPrediction] = useState(snapshot)
  const predictions = prediction.rows
  const recommendations = predictions.filter(row => row.recommended > 0)
  const stale = prediction.data !== data || prediction.date !== dateOffset()
  const estimatedCost = row => Math.round(suggestedPurchaseQuantity(row) * row.price)
  return <>
    <Heading title="Prediksi Kebutuhan Belanja Harian" subtitle="Saran belanja besok berdasarkan rata-rata pemakaian 7 hari dan perkiraan stok yang masih tersedia.">
      <Button variant="secondary" onClick={() => setPrediction(snapshot())}><RefreshCw size={16} aria-hidden="true" />Perbarui Prediksi</Button>
    </Heading>
    <div className={`grid gap-4 ${owner ? 'md:grid-cols-3' : 'sm:grid-cols-2'}`}>
      <StatCard label="Bahan perlu dibeli" value={recommendations.length + ' bahan'} />
      {owner && <StatCard label="Estimasi anggaran belanja" value={money(total(recommendations, estimatedCost))} tone="orange" />}
      <div className="panel stat">
        <p>Status prediksi</p>
        <div className="actions mt-3" aria-live="polite"><Badge tone="neutral">Rata-rata 7 hari</Badge><Badge tone={stale ? 'orange' : 'green'}>{stale ? 'Perlu diperbarui' : 'Terbaru'}</Badge></div>
      </div>
    </div>
    <Panel className="p-0!">
      <DataTable rows={predictions} empty="Catat pemakaian stok untuk melihat saran belanja." columns={[
        ['Bahan Baku', row => <strong>{row.name}</strong>],
        ['Stok Layak Saat Ini', row => number(row.usableToday) + ' ' + row.unit],
        ['Rata-rata Harian', row => number(row.daily) + ' ' + row.unit],
        ['Prediksi Besok', row => number(row.daily) + ' ' + row.unit],
        ['Saran Beli', row => row.recommended > 0 ? <strong className="orange">+{number(suggestedPurchaseQuantity(row))} {row.unit}</strong> : 'Cukup'],
        ...(owner ? [
        ['Estimasi Biaya', row => row.recommended > 0 ? money(estimatedCost(row)) : '—'],
        ['Tindakan', row => row.recommended > 0
          ? stale ? <Button variant="secondary" className="compact" onClick={() => setPrediction(snapshot())}><RefreshCw size={16} aria-hidden="true" />Perbarui prediksi</Button> : <Link className="button whitespace-nowrap bg-[#007a56] text-white" to="/catat-stok/baru/masuk" state={{ itemId: row.id }}>Catat Stok Masuk<span className="sr-only"> untuk {row.name}</span></Link>
          : <span className="green">Stok cukup</span>],
        ] : []),
      ]} />
    </Panel>
  </>
}
