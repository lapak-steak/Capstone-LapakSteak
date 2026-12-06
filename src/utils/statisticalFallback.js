const { formatDecimal } = require('./units');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const Z_SCORE_90_PERCENT = 1.28;
const BULK_UNITS = new Set(['kg', 'kilogram', 'liter', 'l']);

function parseUtcDateMs(dateString) {
  const [year, month, day] = String(dateString).split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function getWeekdayUtc(dateString) {
  return new Date(parseUtcDateMs(dateString)).getUTCDay();
}

function diffCalendarDays(targetDateStr, pastDateStr) {
  return Math.round((parseUtcDateMs(targetDateStr) - parseUtcDateMs(pastDateStr)) / MS_PER_DAY);
}

function computeMean(values) {
  if (!values.length) {
    return 0;
  }
  return values.reduce((sum, val) => sum + val, 0) / values.length;
}

function computeStdDev(values) {
  if (values.length < 2) {
    return 0;
  }
  const mean = computeMean(values);
  const variance =
    values.reduce((sum, val) => sum + (val - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function roundRecommendedBuyQty(rawQty, baseUnit) {
  if (!Number.isFinite(rawQty) || rawQty <= 0) {
    return 0;
  }

  const normalizedUnit = String(baseUnit || '').trim().toLowerCase();
  if (BULK_UNITS.has(normalizedUnit)) {
    return Math.ceil(rawQty * 2) / 2;
  }
  return Math.ceil(rawQty);
}

function computeTrendPercent(history, targetDate) {
  const recent7 = [];
  const prev7 = [];

  for (const row of history) {
    const age = diffCalendarDays(targetDate, row.date);
    const used = Number(row.used_qty) || 0;
    if (age >= 1 && age <= 7) {
      recent7.push(used);
    } else if (age >= 8 && age <= 14) {
      prev7.push(used);
    }
  }

  const recentTotal = recent7.reduce((sum, val) => sum + val, 0);
  const prevTotal = prev7.reduce((sum, val) => sum + val, 0);

  if (prevTotal <= 0) {
    return recentTotal > 0 ? 10 : 0;
  }

  return Math.round(((recentTotal - prevTotal) / prevTotal) * 100);
}

function predictSingleIngredient(ingredient, { targetDate, cycleDays = 1 }) {
  const history = Array.isArray(ingredient.daily_history) ? ingredient.daily_history : [];
  const targetWeekday = getWeekdayUtc(targetDate);

  const sameWeekday4w = [];
  const allUsage8w = [];

  for (const row of history) {
    const used = Math.max(0, Number(row.used_qty) || 0);
    const age = diffCalendarDays(targetDate, row.date);
    if (age >= 1 && age <= 56) {
      allUsage8w.push(used);
      if (age <= 28 && getWeekdayUtc(row.date) === targetWeekday) {
        sameWeekday4w.push(used);
      }
    }
  }

  const activeUsage = allUsage8w.filter((val) => val > 0);
  const minThreshold = Math.max(0, Number(ingredient.min_stock_threshold) || 0);
  const currentStock = Math.max(0, Number(ingredient.current_stock) || 0);
  const expiringSoonQty = Math.max(0, Number(ingredient.expiring_soon_qty) || 0);
  const shelfLifeDays = Math.max(1, Number(ingredient.shelf_life_days) || 3);

  let predictedUsage = 0;
  let methodNote = 'rata-rata hari yang sama 4 minggu';

  if (sameWeekday4w.length > 0 && computeMean(sameWeekday4w) > 0) {
    predictedUsage = computeMean(sameWeekday4w);
  } else if (activeUsage.length > 0) {
    predictedUsage = computeMean(activeUsage);
    methodNote = 'rata-rata pemakaian harian aktif';
  } else if (minThreshold > 0) {
    predictedUsage = minThreshold * 0.25;
    methodNote = 'estimasi awal berbasis batas minimum (histori belum cukup)';
  } else {
    methodNote = 'belum ada histori pemakaian maupun batas minimum';
  }

  const std8w = computeStdDev(allUsage8w);
  const maxSafeCycle = Math.max(1, shelfLifeDays - 1);
  const effectiveCycle = Math.max(1, Math.min(cycleDays, maxSafeCycle));
  const safetyStock = Z_SCORE_90_PERCENT * std8w * Math.sqrt(effectiveCycle);

  const usableStock = Math.max(0, currentStock - expiringSoonQty);
  const requiredStock = Math.max(predictedUsage * effectiveCycle + safetyStock, minThreshold);
  const rawBuyQty = Math.max(0, requiredStock - usableStock);
  const roundedBuyQty = roundRecommendedBuyQty(rawBuyQty, ingredient.base_unit);
  const trendPct = computeTrendPercent(history, targetDate);

  const confidence =
    sameWeekday4w.length >= 3 ? 0.8 : activeUsage.length >= 3 ? 0.68 : 0.5;

  const reasoningParts = [
    `Dihitung memakai fallback statistik (${methodNote})`,
    `perkiraan pemakaian ${formatDecimal(predictedUsage, 3)} ${ingredient.base_unit}`,
  ];

  if (usableStock < minThreshold) {
    reasoningParts.push(
      `stok layak pakai (${formatDecimal(usableStock, 3)} ${ingredient.base_unit}) di bawah batas aman (${formatDecimal(minThreshold, 3)} ${ingredient.base_unit})`,
    );
  } else if (roundedBuyQty === 0) {
    reasoningParts.push('stok layak pakai masih mencukupi');
  }

  return {
    ingredient_id: ingredient.ingredient_id,
    ingredient_name: ingredient.name,
    base_unit: ingredient.base_unit,
    current_stock: formatDecimal(currentStock, 3),
    predicted_usage: formatDecimal(predictedUsage, 3),
    recommended_buy_qty: formatDecimal(roundedBuyQty, 3),
    confidence,
    trend_pct: trendPct,
    reasoning: `${reasoningParts.join('; ')}.`,
  };
}

function buildStatisticalPredictions({ targetDate, ingredients = [], cycleDays = 1 }) {
  const recommendations = ingredients.map((ingredient) =>
    predictSingleIngredient(ingredient, { targetDate, cycleDays }),
  );

  return {
    target_date: targetDate,
    recommendations,
    metadata: {
      model_name: 'ds-statistical-fallback-v1',
      provider: 'express-local',
      model_version: '1.0.0',
    },
  };
}

function buildStatisticalXaiRecap({ targetDate, ingredientId = null, context = {} }) {
  const lowStock = Array.isArray(context.low_stock_ingredients)
    ? context.low_stock_ingredients
    : [];
  const expiringBatches = Array.isArray(context.expiring_batches)
    ? context.expiring_batches
    : [];
  const recentWaste = Array.isArray(context.recent_waste_7d)
    ? context.recent_waste_7d
    : [];
  const predictions = Array.isArray(context.predictions) ? context.predictions : [];

  const filteredPredictions = ingredientId
    ? predictions.filter((item) => item.ingredient_id === ingredientId)
    : predictions;

  const hasAnyData =
    lowStock.length > 0 ||
    expiringBatches.length > 0 ||
    recentWaste.length > 0 ||
    filteredPredictions.length > 0;

  if (!hasAnyData) {
    return {
      executive_summary:
        'Belum terdapat data stok atau prediksi aktif yang cukup untuk menyusun rekap XAI pada tanggal target.',
      priority_actions: [],
      explanations: [],
      guardrail_triggered: true,
      guardrail_reason: 'insufficient_context',
      referenced_ingredients: [],
      metadata: {
        model_name: 'xai-statistical-fallback-v1',
        provider: 'express-local',
        prompt_version: 'fallback-v1.0',
      },
    };
  }

  const priorityActions = [];
  const referencedSet = new Set();

  for (const batch of expiringBatches) {
    if (priorityActions.length >= 5) break;
    referencedSet.add(batch.ingredient_name);
    const isExpired = batch.expiry_status === 'EXPIRED';
    priorityActions.push({
      priority: 'high',
      title: isExpired
        ? `Sisihkan batch kedaluwarsa ${batch.ingredient_name}`
        : `Prioritaskan pemakaian ${batch.ingredient_name} (FIFO)`,
      detail: isExpired
        ? `Sisa ${formatDecimal(batch.remaining_qty, 3)} ${batch.base_unit} sudah kedaluwarsa dan wajib dicatat sebagai bahan rusak (wasted).`
        : `Sisa ${formatDecimal(batch.remaining_qty, 3)} ${batch.base_unit} mendekati batas simpan (${batch.remaining_days} hari lagi).`,
      ingredient_id: batch.ingredient_id,
    });
  }

  for (const item of lowStock) {
    if (priorityActions.length >= 5) break;
    referencedSet.add(item.name);
    priorityActions.push({
      priority: 'high',
      title: `Restok ${item.name} di bawah batas aman`,
      detail: `Stok aktif ${formatDecimal(item.current_stock, 3)} ${item.base_unit} di bawah batas minimum ${formatDecimal(item.min_stock_threshold, 3)} ${item.base_unit}.`,
      ingredient_id: item.ingredient_id,
    });
  }

  for (const waste of recentWaste) {
    if (priorityActions.length >= 5) break;
    referencedSet.add(waste.ingredient_name);
    priorityActions.push({
      priority: 'medium',
      title: `Evaluasi susut/rusak ${waste.ingredient_name}`,
      detail: `Tercatat ${formatDecimal(waste.wasted_qty, 3)} ${waste.base_unit} rusak dalam 7 hari terakhir.`,
      ingredient_id: waste.ingredient_id,
    });
  }

  const sortedPredictions = [...filteredPredictions].sort(
    (a, b) => Number(b.recommended_buy_qty) - Number(a.recommended_buy_qty),
  );
  const topPredictions = ingredientId ? sortedPredictions : sortedPredictions.slice(0, 6);

  const explanations = topPredictions.map((pred) => {
    referencedSet.add(pred.ingredient_name);
    const lowItem = lowStock.find((item) => item.ingredient_id === pred.ingredient_id);
    const wasteItem = recentWaste.find((item) => item.ingredient_id === pred.ingredient_id);
    const trendPct = Number(pred.trend_pct) || 0;
    const buyQtyStr = formatDecimal(pred.recommended_buy_qty, 3);
    const usageStr = formatDecimal(pred.predicted_usage, 3);

    const factors = [
      {
        factor_name: 'Perkiraan pemakaian harian',
        impact: `${usageStr} ${pred.base_unit}`,
        direction: Number(pred.predicted_usage) > 0 ? 'increase' : 'neutral',
        detail: `Estimasi kebutuhan untuk ${targetDate} (tren 7 hari ${trendPct >= 0 ? `+${trendPct}%` : `${trendPct}%`}).`,
      },
    ];

    if (lowItem) {
      factors.push({
        factor_name: 'Stok di bawah batas aman',
        impact: `${formatDecimal(lowItem.current_stock, 3)} / ${formatDecimal(lowItem.min_stock_threshold, 3)} ${lowItem.base_unit}`,
        direction: 'increase',
        detail: `Stok layak berada di bawah ambang minimum ${formatDecimal(lowItem.min_stock_threshold, 3)} ${lowItem.base_unit}.`,
      });
    }

    if (wasteItem) {
      factors.push({
        factor_name: 'Riwayat bahan rusak 7 hari',
        impact: `-${formatDecimal(wasteItem.wasted_qty, 3)} ${wasteItem.base_unit}`,
        direction: 'decrease',
        detail: 'Pertimbangkan ukuran belanja sesuai daya simpan agar tidak terbuang.',
      });
    }

    const narrative =
      Number(pred.recommended_buy_qty) > 0
        ? `Disarankan membeli ${buyQtyStr} ${pred.base_unit} ${pred.ingredient_name} untuk ${targetDate} (estimasi pemakaian ${usageStr} ${pred.base_unit}).`
        : `Stok ${pred.ingredient_name} saat ini masih aman untuk kebutuhan ${targetDate} (${usageStr} ${pred.base_unit}); belum perlu belanja tambahan.`;

    return {
      ingredient_id: pred.ingredient_id,
      ingredient_name: pred.ingredient_name,
      base_unit: pred.base_unit,
      recommended_buy_qty: buyQtyStr,
      narrative,
      factors,
    };
  });

  const toBuyCount = filteredPredictions.filter(
    (item) => Number(item.recommended_buy_qty) > 0,
  ).length;
  const expiringCount = expiringBatches.length;

  const summarySentences = [
    toBuyCount > 0
      ? `Terdapat ${toBuyCount} bahan yang disarankan dibeli untuk ${targetDate}.`
      : `Seluruh bahan yang dipantau masih mencukupi untuk ${targetDate}.`,
  ];

  if (expiringCount > 0) {
    summarySentences.push(
      `Perhatikan ${expiringCount} batch yang mendekati atau melewati batas simpan sesuai aturan FIFO.`,
    );
  }
  if (lowStock.length > 0) {
    summarySentences.push(`${lowStock.length} bahan sedang berada di bawah batas aman minimum.`);
  }

  return {
    executive_summary: summarySentences.join(' '),
    priority_actions: priorityActions,
    explanations,
    guardrail_triggered: false,
    guardrail_reason: null,
    referenced_ingredients: [...referencedSet].sort(),
    metadata: {
      model_name: 'xai-statistical-fallback-v1',
      provider: 'express-local',
      prompt_version: 'fallback-v1.0',
    },
  };
}

function evaluateXaiGuardrail({ aiResponse, allowedIngredientNames = [], hasContextData = true }) {
  if (!hasContextData) {
    return {
      ...aiResponse,
      guardrail_triggered: true,
      guardrail_reason: 'insufficient_context',
    };
  }

  const allowedSet = new Set(
    allowedIngredientNames.map((name) => String(name || '').trim().toLowerCase()).filter(Boolean),
  );

  const explanations = Array.isArray(aiResponse?.explanations) ? aiResponse.explanations : [];
  const referenced = Array.isArray(aiResponse?.referenced_ingredients)
    ? aiResponse.referenced_ingredients
    : [];

  let ungroundedFound = false;

  const groundedExplanations = explanations.filter((item) => {
    const key = String(item?.ingredient_name || '').trim().toLowerCase();
    if (!key || !allowedSet.has(key)) {
      ungroundedFound = true;
      return false;
    }
    return true;
  });

  const groundedReferenced = referenced.filter((name) => {
    const key = String(name || '').trim().toLowerCase();
    if (!key || !allowedSet.has(key)) {
      ungroundedFound = true;
      return false;
    }
    return true;
  });

  const triggered = Boolean(aiResponse?.guardrail_triggered) || ungroundedFound;
  const reason = ungroundedFound
    ? 'ungrounded_claim'
    : aiResponse?.guardrail_reason || null;

  return {
    ...aiResponse,
    explanations: groundedExplanations,
    referenced_ingredients: groundedReferenced,
    guardrail_triggered: triggered,
    guardrail_reason: triggered ? reason : null,
  };
}

module.exports = {
  roundRecommendedBuyQty,
  buildStatisticalPredictions,
  buildStatisticalXaiRecap,
  evaluateXaiGuardrail,
};