import { dateOffset } from '../data/mockInventory'

export const suggestedPurchaseQuantity = row => Math.ceil(row.recommended * 1000) / 1000

export function estimateShopping({ inventory, batches, moves }) {
  const today = dateOffset()
  const tomorrow = dateOffset(1)
  const weekStart = dateOffset(-6)
  return inventory.filter(item => item.active).flatMap(item => {
    const usage = moves.filter(move => move.itemId === item.id && move.type === 'pakai' && move.date >= weekStart && move.date <= today)
    if (!usage.length) return []
    const weeklyUsage = usage.reduce((sum, move) => sum + move.quantity, 0)
    const daily = weeklyUsage / 7
    const itemBatches = batches.filter(batch => batch.itemId === item.id && batch.receivedOn <= today)
    const availableOn = date => itemBatches.filter(batch => !batch.useBy || batch.useBy >= date)
      .reduce((sum, batch) => sum + batch.remaining, 0)
    const usable = availableOn(tomorrow)
    return [{ ...item, weeklyUsage, daily, usable, usableToday: availableOn(today), recommended: Math.max(0, daily - usable) }]
  })
}
