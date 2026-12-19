import { request } from './apiData'
import { getXaiCache, getXaiCacheRevision, writeXaiCache } from './xaiCache'
import { resolveRowPredictionSource } from '../utils/predictionDisplay'

export function getCachedShoppingXai(targetDate) {
  return getXaiCache('shopping', targetDate || 'latest')
}

export function getCachedLatestPrediction() {
  return getXaiCache('prediction', 'latest')
}

export async function getXaiRecap(ingredientId, targetDate, signal, forceRefresh = false) {
  if (!ingredientId && !forceRefresh) {
    const cached = getCachedShoppingXai(targetDate)
    if (cached) return { ...cached, cached: true }
  }
  const revision = getXaiCacheRevision('shopping')
  const data = await request('/api/v1/ai/xai-recap', {
    method: 'post',
    data: {
      ingredient_id: ingredientId ?? null,
      target_date: targetDate || undefined,
      force_refresh: Boolean(forceRefresh),
    },
    signal,
    timeout: 40000,
  })
  const explanations = Array.isArray(data.explanations) ? data.explanations : []
  const result = {
    historyId: data.history_id || null,
    predictionHistoryId: data.prediction_history_id || null,
    isStale: Boolean(data.is_stale),
    reason: ingredientId
      ? explanations.find(row => row.ingredient_id === ingredientId)?.narrative
      : data.executive_summary,
    source: data.source,
    cached: Boolean(data.cached),
    targetDate: data.target_date || targetDate || null,
    executiveSummary: data.executive_summary || '',
    budgetOverview: data.budget_overview || null,
    shoppingBullets: Array.isArray(data.shopping_bullets) ? data.shopping_bullets : [],
    priorityActions: Array.isArray(data.priority_actions) ? data.priority_actions : [],
    explanations,
    guardrailTriggered: Boolean(data.guardrail_triggered),
    guardrailReason: data.guardrail_reason || null,
  }
  if (!ingredientId && !signal?.aborted && revision === getXaiCacheRevision('shopping')) {
    const resolvedKey = result.targetDate || targetDate || 'latest'
    writeXaiCache('shopping', resolvedKey, result)
    if (targetDate && targetDate !== resolvedKey) writeXaiCache('shopping', targetDate, result)
    if (!targetDate && resolvedKey !== 'latest') writeXaiCache('shopping', 'latest', result)
  }
  return result
}

export async function getLatestPrediction(signal) {
  const revision = getXaiCacheRevision('prediction')
  const result = await request('/api/v1/ai/predict/latest', { signal, timeout: 40000 })
  const mapped = {
    historyId: result.history_id || null,
    source: result.source,
    stale: Boolean(result.is_stale),
    targetDate: result.target_date,
    refreshedAt: result.last_refreshed_at,
    nextRefreshAt: result.next_scheduled_refresh_at,
    intervalDays: result.refresh_interval_days,
    metadata: result.metadata || null,
    rows: (result.recommendations ?? []).map(row => ({
      id: row.ingredient_id,
      name: row.ingredient_name,
      unit: row.base_unit,
      stock: Number(row.current_stock),
      usage: Number(row.predicted_usage),
      recommended: Number(row.recommended_buy_qty),
      predictionSource: resolveRowPredictionSource(row, result.source),
      fallbackReason: row.fallback_reason || null,
      reasoning: row.reasoning,
    })),
  }
  if (!signal?.aborted && revision === getXaiCacheRevision('prediction')) {
    writeXaiCache('prediction', 'latest', mapped)
  }
  return mapped
}
