import { useState } from 'react'
import Input from './Input'
import { dateOffset } from '../../services/inventoryService'

export function usePeriod(days = 7, upcoming = 0) {
  const [start, setStart] = useState(() => dateOffset(1 - days))
  const [end, setEnd] = useState(() => dateOffset(upcoming))
  return { start, end, setStart, setEnd, includes: date => (!start || date >= start) && (!end || date <= end) }
}
export default function Period({ period }) {
  return <>
    <Input type="date" label="Dari tanggal" value={period.start} max={period.end || undefined} onChange={event => period.setStart(event.target.value)} />
    <Input type="date" label="Sampai tanggal" value={period.end} min={period.start || undefined} onChange={event => period.setEnd(event.target.value)} />
  </>
}
