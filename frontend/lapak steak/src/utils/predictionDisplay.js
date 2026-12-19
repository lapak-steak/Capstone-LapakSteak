export function normalizeMenuCategory(category) {
  const raw = String(category ?? '').trim()
  if (!raw) return 'Lainnya'
  const lower = raw.toLowerCase()
  if (lower === 'add-ons' || lower === 'addons' || lower === 'add ons' || lower === 'tambahan') {
    return 'Tambahan'
  }
  return raw
}

export function resolveRowPredictionSource(row, topLevelSource) {
  if (row?.prediction_source === 'ai_model') return 'ai_model'
  if (row?.prediction_source === 'statistical_fallback') return 'statistical_fallback'
  if (topLevelSource === 'statistical_fallback') return 'statistical_fallback'
  return 'unknown'
}

export function predictionSourceBadge(source) {
  if (source === 'ai_model') return { label: 'Model ML', tone: 'green' }
  if (source === 'statistical_fallback') return { label: 'Estimasi statistik', tone: 'orange' }
  return { label: 'Sumber belum diketahui', tone: 'neutral' }
}

export function summarizePredictionSources(rows = [], topLevelSource = null) {
  let mlCount = 0
  let fallbackCount = 0
  let unknownCount = 0

  for (const row of rows) {
    const src = row?.predictionSource || resolveRowPredictionSource(row, topLevelSource)
    if (src === 'ai_model') mlCount += 1
    else if (src === 'statistical_fallback') fallbackCount += 1
    else unknownCount += 1
  }

  if (mlCount > 0 && fallbackCount > 0 && unknownCount === 0) {
    return {
      label: `Model ML (${mlCount} bahan) · Estimasi statistik (${fallbackCount} bahan)`,
      tone: 'green',
      mlCount,
      fallbackCount,
      unknownCount,
    }
  }
  if (mlCount > 0 && fallbackCount === 0 && unknownCount === 0) {
    return {
      label: `Model ML (${mlCount} bahan)`,
      tone: 'green',
      mlCount,
      fallbackCount,
      unknownCount,
    }
  }
  if (mlCount === 0 && fallbackCount > 0 && unknownCount === 0) {
    return {
      label: 'Estimasi statistik',
      tone: 'orange',
      mlCount,
      fallbackCount,
      unknownCount,
    }
  }
  if (mlCount > 0 && unknownCount > 0) {
    return {
      label: `Model ML (${mlCount} bahan) · Lainnya (${fallbackCount + unknownCount} bahan)`,
      tone: 'neutral',
      mlCount,
      fallbackCount,
      unknownCount,
    }
  }
  if (rows.length === 0 && topLevelSource === 'statistical_fallback') {
    return { label: 'Estimasi statistik', tone: 'orange', mlCount: 0, fallbackCount: 0, unknownCount: 0 }
  }
  return { label: 'Sumber belum diketahui', tone: 'neutral', mlCount, fallbackCount, unknownCount }
}

export function parseRetryAfterSeconds(error, fallbackSeconds = 60) {
  const headers = error?.response?.headers
  const raw = headers?.['retry-after'] ?? headers?.['Retry-After'] ?? headers?.get?.('retry-after')
  if (raw !== undefined && raw !== null && raw !== '') {
    const numeric = Number(raw)
    if (Number.isFinite(numeric) && numeric > 0) return Math.ceil(numeric)
  }
  if (error?.response?.status === 429) return Math.max(1, Math.ceil(fallbackSeconds))
  return 0
}

export function formatCooldownLabel(seconds) {
  const safe = Math.max(1, Math.ceil(Number(seconds) || 0))
  return `Tunggu ${safe} detik`
}

export function isPredictionRecapAligned(prediction, report) {
  if (!prediction?.historyId || !report?.predictionHistoryId) return true
  return prediction.historyId === report.predictionHistoryId
}
