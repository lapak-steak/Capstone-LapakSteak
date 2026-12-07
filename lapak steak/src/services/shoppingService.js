import { authenticatedRequest } from './authService'

export async function getLatestPrediction(signal) {
  const { data } = await authenticatedRequest({ url: '/api/v1/ai/predict/latest', signal, timeout: 40000 })
  const result = data.data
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
