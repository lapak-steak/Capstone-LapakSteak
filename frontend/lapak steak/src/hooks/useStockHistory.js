import { useCallback } from 'react'
import { useDemo } from '../context/DemoContext'
import { listMovements } from '../services/inventoryService'
import { useApiQuery } from './useApiQuery'

export function useStockHistory(start, end) {
  const { ingredients, stockVersion } = useDemo()
  const load = useCallback(signal => listMovements(start, end, signal), [start, end, stockVersion])
  const history = useApiQuery(load)
  if (!ingredients.value) return ingredients
  if (!history.value) return history
  const units = new Map(ingredients.value.map(item => [item.id, item.unit]))
  return { ...history, value: history.value.map(row => ({ ...row, unit: units.get(row.itemId) ?? '' })) }
}
