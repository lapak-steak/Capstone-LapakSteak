export const stockLabels = {
  masuk: 'Stok masuk',
  pakai: 'Stok terpakai',
  buang: 'Bahan rusak',
}

export function formatStockTypeLabel(type) {
  return Object.hasOwn(stockLabels, type) ? stockLabels[type] : (type ?? '')
}

export function stockQuantityNumFmt(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const fixed = Math.abs(value).toFixed(3)
  const decimalPart = fixed.split('.')[1].replace(/0+$/, '')
  if (!decimalPart) return '#,##0'
  return '#,##0.' + '0'.repeat(decimalPart.length)
}

export function buildStockExportRow(row) {
  const qty = Number(row.quantity)
  return [
    row.date,
    row.name,
    formatStockTypeLabel(row.type),
    Number.isFinite(qty) ? qty : row.quantity,
    row.unit,
    row.note,
  ]
}
