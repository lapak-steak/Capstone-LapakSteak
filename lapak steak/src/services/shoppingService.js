import { request } from './apiData'

export async function getXaiRecap(ingredientId, targetDate, signal) {
  const data = await request('/api/v1/ai/xai-recap', {
    method: 'post', data: { ingredient_id: ingredientId, target_date: targetDate || undefined }, signal, timeout: 40000,
  })
  return { reason: data.explanations.find(row => row.ingredient_id === ingredientId)?.narrative, source: data.source }
}

export async function getLatestPrediction(signal) {
  const result = await request('/api/v1/ai/predict/latest', { signal, timeout: 40000 })
  return {
    source: result.source, stale: result.is_stale, targetDate: result.target_date,
    refreshedAt: result.last_refreshed_at, nextRefreshAt: result.next_scheduled_refresh_at,
    intervalDays: result.refresh_interval_days,
    rows: result.recommendations.map(row => ({
      id: row.ingredient_id, name: row.ingredient_name, unit: row.base_unit,
      stock: Number(row.current_stock), usage: Number(row.predicted_usage),
      recommended: Number(row.recommended_buy_qty), reasoning: row.reasoning,
    })),
  }
}
