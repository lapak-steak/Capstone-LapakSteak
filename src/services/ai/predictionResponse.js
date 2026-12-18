const { formatDecimal } = require('../../utils/units');
const { buildStatisticalPredictions } = require('../../utils/statisticalFallback');

function isQuantity(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1e13;
}

function normalizeRecommendation(item, ingredient) {
  if (item.base_unit !== ingredient.base_unit
    || !isQuantity(item.predicted_usage) || !isQuantity(item.recommended_buy_qty)
    || (ingredient.base_unit === 'pcs' && !Number.isInteger(item.recommended_buy_qty))
    || (item.confidence != null && (!Number.isFinite(item.confidence) || item.confidence < 0 || item.confidence > 1))
    || !['ai_model', 'statistical_fallback'].includes(item.prediction_source)
    || (item.prediction_source === 'ai_model' && (ingredient.base_unit !== 'kg' || !ingredient.ds_code))) {
    return null;
  }
  const reason = typeof item.fallback_reason === 'string' && item.fallback_reason.trim();
  return {
    ingredient_id: ingredient.ingredient_id,
    ingredient_name: ingredient.name,
    base_unit: ingredient.base_unit,
    current_stock: formatDecimal(ingredient.current_stock, 3),
    predicted_usage: formatDecimal(item.predicted_usage, 3),
    recommended_buy_qty: formatDecimal(item.recommended_buy_qty, 3),
    confidence: item.confidence ?? null,
    prediction_source: item.prediction_source,
    fallback_reason: item.prediction_source === 'ai_model' ? null : (reason || 'upstream_fallback'),
    reasoning: typeof item.reasoning === 'string' ? item.reasoning : 'Prediksi berdasarkan histori pemakaian.',
  };
}

function validatePredictionResponse(data, payload, expectedVersion) {
  const { recommendations, metadata } = data || {};
  if (!Array.isArray(payload?.ingredients) || typeof data?.target_date !== 'string'
    || data.target_date !== payload.target_date
    || !Array.isArray(recommendations)
    || !['model_name', 'provider', 'model_version'].every((key) =>
      typeof metadata?.[key] === 'string' && metadata[key].trim() && metadata[key].length <= 50)
    || !Number.isSafeInteger(metadata.latency_ms) || metadata.latency_ms < 0
    || (expectedVersion && metadata.model_version !== expectedVersion)) {
    return null;
  }

  const ingredientsById = new Map(payload.ingredients.map((item) => [item.ingredient_id, item]));
  const byId = new Map();
  const seen = new Set();
  for (const item of recommendations) {
    const id = item?.ingredient_id;
    const ingredient = ingredientsById.get(id);
    if (!ingredient) continue;
    if (seen.has(id)) {
      byId.delete(id);
      continue;
    }
    seen.add(id);
    const normalized = normalizeRecommendation(item, ingredient);
    if (normalized) byId.set(id, normalized);
  }
  if (!byId.size && (ingredientsById.size || recommendations.length)) return null;

  const { model_name, provider, model_version, latency_ms } = metadata;
  return { byId, metadata: { model_name, provider, model_version, latency_ms } };
}

function resolvePrediction({ targetDate, historyThrough, ingredients, upstream }) {
  const { byId = new Map(), metadata: upstreamMetadata } = upstream.prediction || {};
  const missing = ingredients.filter((item) => !byId.has(item.ingredient_id));
  const fallback = buildStatisticalPredictions({ targetDate, historyThrough, ingredients: missing });
  const fallbackById = new Map(fallback.recommendations.map((item) => [item.ingredient_id, item]));
  const recommendations = ingredients.map(({ ingredient_id: id }) => byId.get(id) || {
    ...fallbackById.get(id),
    prediction_source: 'statistical_fallback',
    fallback_reason: upstream.reason || 'invalid_upstream_prediction',
  });
  const mlItems = recommendations.filter((item) => item.prediction_source === 'ai_model').length;
  const canRetry = upstream.reason !== 'AI_NOT_CONFIGURED' && upstream.reason !== 'unsupported_target_date';
  const retryUpstream = canRetry && (!upstream.prediction || missing.length > 0
    || recommendations.some((item) => item.fallback_reason === 'invalid_prediction'));

  return {
    source: mlItems ? 'ai_model' : 'statistical_fallback',
    retryUpstream,
    responseData: {
      target_date: targetDate,
      recommendations,
      metadata: {
        ...(mlItems ? upstreamMetadata : fallback.metadata),
        ml_items: mlItems,
        fallback_items: recommendations.length - mlItems,
      },
    },
  };
}

module.exports = { validatePredictionResponse, resolvePrediction };
