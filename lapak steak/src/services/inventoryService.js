import { commit } from './demoService'
import { dateOffset, stockTypes } from '../data/mockInventory'

const round = quantity => Number(quantity.toFixed(6))
const validDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}
export const oldestFirst = (a, b) => a.receivedOn.localeCompare(b.receivedOn)

export function batchStatus(batch, today = dateOffset()) {
  if (!batch.useBy) return { label: 'Belum diketahui', tone: 'neutral' }
  const days = (Date.parse(batch.useBy) - Date.parse(today)) / 86400000
  if (days < 0) return { label: 'Lewat batas simpan', tone: 'danger' }
  if (days <= 2) return { label: days ? 'Batas simpan ' + days + ' hari lagi' : 'Batas simpan hari ini', tone: 'orange' }
  return { label: 'Dalam batas simpan', tone: 'green' }
}

export function saveMovement(values, previous, expectedBatchId) {
  if (previous) throw new Error('Koreksi catatan stok belum tersedia.')
  return commit((data, session) => applyMovement(data, session, values, previous, expectedBatchId), previous ? 'moves' : 'create-movement')
}

export function saveReceiptStock(rows, date) {
  if (!rows.length) throw new Error('Tambahkan minimal satu bahan dari struk.')
  return commit((data, session) => rows.reduce((updated, row) => applyMovement(updated, session, {
    ...row, type: 'masuk', date, note: 'Penerimaan dari scan struk',
  }), data), 'create-movement')
}

function applyMovement(data, session, values, previous, expectedBatchId) {
  const item = data.inventory.find(row => row.id === values.itemId && row.active)
  if (!item) throw new Error('Pilih bahan baku aktif.')
  const quantity = round(Number(values.quantity))
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Jumlah harus lebih dari nol.')
  if (!stockTypes.some(([type]) => type === values.type)) throw new Error('Jenis mutasi tidak valid.')
  if (!validDate(values.date) || values.date > dateOffset()) throw new Error('Tanggal mutasi tidak valid.')
  let useBy = values.type === 'masuk' ? values.useBy || '' : ''
  if (values.type === 'masuk' && !useBy && Number.isSafeInteger(item.shelf_life_days) && item.shelf_life_days > 0) {
    const expiry = new Date(values.date + 'T00:00:00Z')
    expiry.setUTCDate(expiry.getUTCDate() + item.shelf_life_days)
    if (!Number.isFinite(expiry.valueOf())) throw new Error('Masa simpan menghasilkan tanggal yang tidak valid.')
    useBy = expiry.toISOString().slice(0, 10)
  }
  if (useBy && (!validDate(useBy) || useBy < values.date)) throw new Error('Batas simpan harus pada atau setelah tanggal penerimaan.')
  const stored = previous && data.moves.find(move => move.id === previous.id)
  if (previous && !stored?.tracked) throw new Error('Catatan lama tidak memiliki jejak batch untuk dikoreksi.')
  if (stored && (stored.itemId !== item.id || stored.type !== values.type)) throw new Error('Bahan dan jenis mutasi tidak dapat diganti.')
  const movement = {
    ...values, quantity, useBy, id: stored?.id ?? crypto.randomUUID(), name: item.name, unit: item.unit, tracked: true,
    discardBatchId: stored?.discardBatchId ?? (values.type === 'buang' ? expectedBatchId : undefined),
    recordedAt: stored ? stored.recordedAt : new Date().toISOString(),
    recordedBy: stored ? stored.recordedBy : session.name,
  }
  const moves = stored ? data.moves.map(row => row.id === stored.id ? movement : row) : [movement, ...data.moves]
  const batches = data.openingBatches.filter(batch => batch.itemId === item.id).map(batch => ({ ...batch }))
  const allocations = new Map()
  const ledger = moves.filter(move => move.tracked && move.itemId === item.id).reverse().sort((a, b) => a.date.localeCompare(b.date))
  for (const move of ledger) {
    if (move.type === 'masuk') {
      batches.push({ id: move.id, itemId: item.id, remaining: move.quantity, receivedOn: move.date, useBy: move.useBy })
      continue
    }
    let needed = move.quantity
    const used = []
    const eligible = batches.filter(row => (!row.receivedOn || row.receivedOn <= move.date)
      && (move.type === 'buang' || !row.useBy || row.useBy >= move.date)
      && (!move.discardBatchId || (row.id === move.discardBatchId && row.useBy && row.useBy < move.date)))
    for (const batch of eligible.sort(oldestFirst)) {
      const amount = Math.min(needed, batch.remaining)
      if (amount > 0) {
        batch.remaining = round(batch.remaining - amount)
        needed = round(needed - amount)
        used.push({ batchId: batch.id, quantity: amount })
      }
      if (!needed) break
    }
    if (needed > 0) throw new Error('Jumlah melebihi stok yang tersedia pada tanggal mutasi.')
    if (move.id === movement.id && expectedBatchId && (used.length !== 1 || used[0].batchId !== expectedBatchId)) {
      throw new Error('Urutan atau sisa batch berubah. Muat ulang sebelum mencatat.')
    }
    allocations.set(move.id, used)
  }
  const nextStock = round(batches.reduce((sum, batch) => sum + batch.remaining, 0))
  return {
    ...data,
    inventory: data.inventory.map(row => row.id === item.id ? { ...row, stock: nextStock } : row),
    moves: moves.map(row => allocations.has(row.id) ? { ...row, allocations: allocations.get(row.id) } : row),
    batches: [...data.batches.filter(batch => batch.itemId !== item.id), ...batches],
  }
}
