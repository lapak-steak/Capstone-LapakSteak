import { Clock3, ShoppingCart } from 'lucide-react'
﻿import { useState } from 'react'
import { Link } from 'react-router-dom'
import Input from '../components/ui/Input'
import { Badge, Heading, Panel } from '../components/ui/Screen'
import { useDemo } from '../context/DemoContext.js'
import { estimateShopping, suggestedPurchaseQuantity } from '../services/shoppingService'
import { number } from '../utils/format'

export default function AsistenAI() {
  const { data } = useDemo()
  const [selected, setSelected] = useState('')
  const predictions = estimateShopping(data)
  const item = predictions.find(row => row.id === selected) ?? predictions.find(row => row.recommended > 0) ?? predictions[0]
  const amount = value => number(value) + ' ' + item.unit

  return <>
    <Heading title="Rekap XAI" subtitle="Lihat alasan di balik saran belanja untuk setiap bahan." />
    <Panel title="Kenapa bahan ini disarankan untuk dibeli?">
      {item ? <>
        <Input className="mb-5 max-w-sm" label="Pilih bahan" options={predictions} value={item.id} onChange={event => setSelected(event.target.value)} />
        <div aria-live="polite">
          <div className="heading mb-4">
            <h3 className="font-bold">{item.name}</h3>
            <Badge tone={item.recommended > 0 ? 'orange' : 'green'}>{item.recommended > 0 ? 'Saran beli ' + amount(suggestedPurchaseQuantity(item)) : 'Stok cukup'}</Badge>
          </div>
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="soft"><dt>Pemakaian 7 hari</dt><dd className="mt-1 font-bold">{amount(item.weeklyUsage)}</dd></div>
            <div className="soft"><dt>Perkiraan kebutuhan besok</dt><dd className="mt-1 font-bold">{amount(item.daily)}</dd></div>
            <div className="soft"><dt>Perkiraan stok tersedia besok</dt><dd className="mt-1 font-bold">{amount(item.usable)}</dd></div>
          </dl>
          <p className="notice mt-4">
            {item.recommended > 0
              ? `Kebutuhan besok diperkirakan ${amount(item.daily)}, sementara stok yang diperkirakan tersedia ${amount(item.usable)}. Saran belinya ${amount(suggestedPurchaseQuantity(item))}.`
              : `Stok yang diperkirakan tersedia besok, ${amount(item.usable)}, cukup untuk memenuhi perkiraan kebutuhan ${amount(item.daily)}.`}
          </p>
          {item.usable < item.usableToday && <p className="mt-3">Sebanyak {amount(item.usableToday - item.usable)} stok tidak dihitung untuk besok karena batas simpannya berakhir hari ini. <Link className="button secondary compact" to="/fifo"><Clock3 size={16} aria-hidden="true" />Cek usia simpan</Link></p>}
        </div>
      </> : <p>Catat pemakaian stok untuk melihat alasan saran belanja.</p>}
      <Link className="button secondary mt-5" to="/rencana-belanja"><ShoppingCart size={16} aria-hidden="true" />Lihat Prediksi Belanja</Link>
    </Panel>
  </>
}
