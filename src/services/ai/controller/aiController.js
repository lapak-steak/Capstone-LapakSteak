const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const env = require('../../../config/env');
const logger = require('../../../config/logger');
const { AuthorizationError, InvariantError, NotFoundError, TooManyRequestsError } = require('../../../exceptions');
const { sendSuccess } = require('../../../utils/response');
const { addCalendarDays, getWitaDateString, MS_PER_DAY } = require('../../../utils/expiry');
const {
  buildStatisticalPredictions,
  buildStatisticalXaiRecap,
  evaluateXaiGuardrail,
  buildStatisticalXaiFinance,
  evaluateFinanceXaiGuardrail,
} = require('../../../utils/statisticalFallback');
const { defaultFastApiClient } = require('../client/fastApiClient');
const { resolvePrediction } = require('../predictionResponse');
const aiRepository = require('../repositories/aiRepository');

const stockMappingVersion = crypto.createHash('sha256')
  .update(JSON.stringify(Object.entries(env.aiStockIngredientMap).sort()))
  .digest('hex').slice(0, 12);

function buildPredictCacheKey(targetDate, ingredientIds, historyThrough) {
  const prefix = `pred:${targetDate}:${historyThrough}:${env.aiStockModelVersion || 'stock-v1'}:${stockMappingVersion}`;
  if (Array.isArray(ingredientIds) && ingredientIds.length > 0) {
    const sorted = [...ingredientIds].sort();
    return {
      scope: 'filtered',
      cacheKey: `${prefix}:${sorted.join(',')}`,
    };
  }

  return {
    scope: 'all',
    cacheKey: `${prefix}:all`,
  };
}

function buildScheduleMeta(refreshedAtIso, intervalDays) {
  const refreshedMs = new Date(refreshedAtIso).getTime();
  const nextRefreshIso = new Date(refreshedMs + intervalDays * MS_PER_DAY).toISOString();

  return {
    last_refreshed_at: new Date(refreshedMs).toISOString(),
    next_scheduled_refresh_at: nextRefreshIso,
    refresh_interval_days: intervalDays,
  };
}

function normalizeOcrResponse(upstreamData, receiptId) {
  const rawItems = Array.isArray(upstreamData?.items) ? upstreamData.items : [];
  const items = rawItems.map((item) => ({
    raw_name: item.raw_name || item.matched_name || 'Item Struk',
    matched_ingredient_id: item.matched_ingredient_id || null,
    matched_name: item.matched_name || null,
    qty: Math.max(0, Number(item.qty) || 0),
    unit: item.unit || 'kg',
    unit_price: Math.max(0, Number(item.unit_price) || 0),
    subtotal: Math.max(0, Number(item.subtotal) || 0),
    confidence:
      item.confidence === undefined || item.confidence === null ? null : Number(item.confidence),
  }));

  return {
    receipt_id: receiptId,
    receipt_date: upstreamData?.receipt_date || null,
    items,
    total_amount: Math.max(0, Number(upstreamData?.total_amount) || 0),
    needs_manual_review:
      upstreamData?.needs_manual_review !== undefined
        ? Boolean(upstreamData.needs_manual_review)
        : items.some(
            (item) =>
              !item.matched_ingredient_id ||
              (item.confidence !== null && item.confidence < 0.75),
          ),
  };
}

function formatPredictionResponse(row, { cached, isStale, intervalDays }) {
  const data = row.response_data || {};
  const refreshedAt = row.completed_at || row.created_at;
  const scheduleMeta = buildScheduleMeta(refreshedAt, intervalDays);

  return {
    history_id: row.id,
    source: row.source,
    cached,
    is_stale: isStale,
    ...scheduleMeta,
    target_date: data.target_date || row.input_payload?.target_date || null,
    metadata: data.metadata || null,
    recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
  };
}

function formatXaiResponse(row, { cached }) {
  const data = row.response_data || {};
  const generatedAt = row.completed_at || row.created_at;

  return {
    history_id: row.id,
    source: row.source,
    cached,
    generated_at: generatedAt,
    last_refreshed_at: generatedAt,
    target_date: data.target_date || row.input_payload?.target_date || null,
    executive_summary: data.executive_summary || '',
    budget_overview: data.budget_overview || null,
    shopping_bullets: Array.isArray(data.shopping_bullets) ? data.shopping_bullets : [],
    priority_actions: Array.isArray(data.priority_actions) ? data.priority_actions : [],
    explanations: Array.isArray(data.explanations) ? data.explanations : [],
    guardrail_triggered: Boolean(row.guardrail_triggered),
    guardrail_reason: data.guardrail_reason || null,
    referenced_ingredients: Array.isArray(data.referenced_ingredients)
      ? data.referenced_ingredients
      : [],
    created_at: row.created_at,
  };
}

function buildRecapPredictionsAndBudget({
  targetDate,
  historyThrough,
  ingredientId,
  predIngredients,
  cachedPredictionRow,
}) {
  const baseline = buildStatisticalPredictions({
    targetDate,
    historyThrough,
    ingredients: predIngredients,
  });
  const ingById = new Map(predIngredients.map((item) => [item.ingredient_id, item]));
  const baselineById = new Map(
    baseline.recommendations.map((item) => [item.ingredient_id, item]),
  );

  const cachedRecs = Array.isArray(cachedPredictionRow?.response_data?.recommendations)
    ? cachedPredictionRow.response_data.recommendations.filter(
        (item) => (!ingredientId || item.ingredient_id === ingredientId) && ingById.has(item.ingredient_id),
      )
    : [];

  const sourceRecs = cachedRecs.length > 0 ? cachedRecs : baseline.recommendations;
  const enrichedPredictions = sourceRecs.map((item) => {
    const ing = ingById.get(item.ingredient_id);
    const base = baselineById.get(item.ingredient_id);
    const rawCost = ing?.default_unit_cost ?? null;
    const unitCost =
      rawCost !== null && rawCost !== undefined && Number.isFinite(Number(rawCost)) && Number(rawCost) >= 0
        ? Math.round(Number(rawCost) * 100) / 100
        : null;
    const buyQty = Math.max(0, Number(item.recommended_buy_qty) || 0);
    const priceAvailable = unitCost !== null;
    const estimatedSubtotal = priceAvailable
      ? Math.round(buyQty * unitCost * 100) / 100
      : null;

    return {
      ingredient_id: item.ingredient_id,
      ingredient_name: item.ingredient_name || ing?.name || 'Bahan Baku',
      base_unit: item.base_unit || ing?.base_unit || 'kg',
      current_stock:
        item.current_stock !== undefined && item.current_stock !== null
          ? Number(item.current_stock)
          : base
            ? Number(base.current_stock)
            : Number(ing?.current_stock) || 0,
      predicted_usage: Math.max(0, Number(item.predicted_usage) || 0),
      recommended_buy_qty: buyQty,
      unit_cost: unitCost,
      estimated_subtotal: estimatedSubtotal,
      price_available: priceAvailable,
      trend_pct:
        item.trend_pct !== undefined && item.trend_pct !== null
          ? Number(item.trend_pct)
          : base
            ? Number(base.trend_pct) || 0
            : 0,
    };
  });

  const buyItems = enrichedPredictions.filter((item) => item.recommended_buy_qty > 0);
  const pricedItems = buyItems.filter((item) => item.price_available);
  const totalEstimatedBudget =
    Math.round(
      pricedItems.reduce((sum, item) => sum + (item.estimated_subtotal || 0), 0) * 100,
    ) / 100;
  const unpricedCount = buyItems.length - pricedItems.length;

  return {
    predictions: enrichedPredictions,
    budget_summary: {
      total_items_to_buy: buyItems.length,
      priced_items_count: pricedItems.length,
      unpriced_items_count: unpricedCount,
      total_estimated_budget: totalEstimatedBudget,
      has_unpriced_items: unpricedCount > 0,
    },
  };
}

function formatFinanceXaiResponse(row, { cached }) {
  const data = row.response_data || {};
  const generatedAt = row.completed_at || row.created_at;

  return {
    history_id: row.id,
    source: row.source,
    cached,
    generated_at: generatedAt,
    last_refreshed_at: generatedAt,
    target_date: data.target_date || row.input_payload?.target_date || null,
    headline: data.headline || '',
    staff_report_summary: data.staff_report_summary || '',
    highlights: Array.isArray(data.highlights) ? data.highlights : [],
    notes_for_owner: Array.isArray(data.notes_for_owner) ? data.notes_for_owner : [],
    data_status: data.data_status || 'sufficient',
    guardrail_triggered: Boolean(row.guardrail_triggered),
    guardrail_reason: data.guardrail_reason || null,
    created_at: row.created_at,
  };
}

function createAiController({
  repository = aiRepository,
  aiClient = defaultFastApiClient,
  scheduleDays = env.aiPredictScheduleDays || 1,
  cooldownMinutes = env.aiPredictCooldownMinutes,
  nowFn = () => new Date(),
  scheduleOcrTask = (fn) => setImmediate(fn),
} = {}) {
  const inFlightPredictions = new Map();
  const inFlightFinance = new Map();

  function predictionContext(targetDate, todayWita) {
    const targetCutoff = addCalendarDays(targetDate, -2);
    const lastClosedDay = addCalendarDays(todayWita, -1);
    return {
      historyThrough: targetCutoff < lastClosedDay ? targetCutoff : lastClosedDay,
      supportsModel: targetDate === addCalendarDays(todayWita, 1),
    };
  }

  async function processOcrJobInBackground({
    jobId,
    receiptId,
    upload,
    knownIngredients,
    requestId,
  }) {
    const startedAt = Date.now();

    try {
      const upstream =
        typeof aiClient?.extractOcr === 'function'
          ? await aiClient.extractOcr({
              payload: {
                job_id: jobId,
                receipt_id: receiptId,
                mime_type: upload.mimeType,
                image_base64: upload.buffer.toString('base64'),
                known_ingredients: knownIngredients,
              },
              requestId,
            })
          : { ok: false, reason: 'AI_NOT_CONFIGURED', latencyMs: 0 };

      const metadata = upstream.data?.metadata || {};
      const latencyMs =
        metadata.latency_ms !== undefined
          ? Math.max(0, Math.round(Number(metadata.latency_ms)))
          : upstream.latencyMs !== undefined
            ? Math.max(0, Math.round(Number(upstream.latencyMs)))
            : Math.max(0, Date.now() - startedAt);

      if (upstream.ok && Array.isArray(upstream.data?.items)) {
        await repository.completeOcrJob({
          jobId,
          receiptId,
          status: 'succeeded',
          responseData: normalizeOcrResponse(upstream.data, receiptId),
          errorCode: null,
          source: 'ai_model',
          modelName: metadata.model_name || null,
          provider: metadata.provider || null,
          promptVersion: metadata.prompt_version || null,
          modelVersion: metadata.model_version || null,
          latencyMs,
        });
        return;
      }

      const errorCode = upstream.ok
        ? 'OCR_INVALID_RESPONSE'
        : upstream.reason || 'OCR_FAILED';

      await repository.completeOcrJob({
        jobId,
        receiptId,
        status: 'failed',
        responseData: null,
        errorCode,
        source: null,
        latencyMs,
      });
    } catch (err) {
      logger.error(
        { err, jobId, receiptId, requestId },
        'Background OCR processing failed unexpectedly',
      );
      try {
        await repository.completeOcrJob({
          jobId,
          receiptId,
          status: 'failed',
          responseData: null,
          errorCode: 'OCR_PROCESSING_ERROR',
          source: null,
          latencyMs: Math.max(0, Date.now() - startedAt),
        });
      } catch (finalizeErr) {
        logger.error(
          { err: finalizeErr, jobId, receiptId, requestId },
          'Failed to mark OCR job as failed after unexpected error',
        );
      }
    }
  }

  async function executePrediction({
    userId, targetDate, historyThrough, supportsModel, ingredientIds = null, requestId,
  }) {
    const { scope, cacheKey } = buildPredictCacheKey(targetDate, ingredientIds, historyThrough);

    if (inFlightPredictions.has(cacheKey)) {
      return inFlightPredictions.get(cacheKey);
    }

    const workPromise = (async () => {
      const startedAt = performance.now();
      const ingredients = await repository.getPredictionIngredientsContext({
        targetDate,
        historyThrough,
        ingredientIds,
      });
      const ingredientsContext = ingredients.map((item) => ({
        ...item,
        ds_code: env.aiStockIngredientMap[item.ingredient_id] || null,
      }));

      const upstreamPayload = {
        target_date: targetDate,
        timezone: env.businessTimezone,
        history_through: historyThrough,
        ingredients: ingredientsContext,
      };

      const upstream = supportsModel ? await aiClient.predict({
        payload: upstreamPayload,
        requestId,
      }) : { ok: false, reason: 'unsupported_target_date' };
      const { source, retryUpstream, responseData } = resolvePrediction({
        targetDate, historyThrough, ingredients: ingredientsContext, upstream,
      });
      const { model_name, provider, model_version } = responseData.metadata;

      return repository.saveHistoryRecord({
        userId,
        requestType: 'prediction',
        inputPayload: {
          cache_key: cacheKey,
          scope,
          target_date: targetDate,
          ingredient_ids: ingredientIds || null,
          ingredient_count: ingredientsContext.length,
          history_through: historyThrough,
          retry_upstream: retryUpstream,
        },
        responseData,
        source,
        modelName: model_name,
        provider,
        modelVersion: model_version,
        latencyMs: Math.min(2_147_483_647, Math.round(performance.now() - startedAt)),
        guardrailTriggered: false,
        status: 'succeeded',
        isValid: !retryUpstream,
      });
    })();

    inFlightPredictions.set(cacheKey, workPromise);
    try {
      return await workPromise;
    } finally {
      inFlightPredictions.delete(cacheKey);
    }
  }

  async function predict(req, res) {
    const todayWita = getWitaDateString(nowFn());
    const {
      target_date: requestedDate,
      ingredient_ids: ingredientIds,
      force_refresh: forceRefresh = false,
    } = req.body || {};
    const targetDate = requestedDate || addCalendarDays(todayWita, 1);
    const context = predictionContext(targetDate, todayWita);
    const { cacheKey } = buildPredictCacheKey(targetDate, ingredientIds, context.historyThrough);

    if (!forceRefresh) {
      const cachedRow = await repository.findValidCache({
        requestType: 'prediction',
        cacheKey,
      });
      if (cachedRow) {
        return sendSuccess(res, {
          statusCode: 200,
          message: 'Prediksi kebutuhan belanja berhasil diambil dari cache',
          data: formatPredictionResponse(cachedRow, {
            cached: true,
            isStale: false,
            intervalDays: scheduleDays,
          }),
        });
      }
    } else if (cooldownMinutes > 0) {
      const latest = await repository.findLatestSucceeded({
        requestType: 'prediction',
        scope: 'all',
      });
      if (latest) {
        const lastMs = new Date(latest.completed_at || latest.created_at).getTime();
        const elapsedMs = nowFn().getTime() - lastMs;
        const cooldownMs = cooldownMinutes * 60 * 1000;
        if (elapsedMs < cooldownMs) {
          const retryAfter = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
          res.setHeader('Retry-After', String(retryAfter));
          throw new TooManyRequestsError(
            `Prediksi baru saja diperbarui. Silakan tunggu ${retryAfter} detik sebelum refresh paksa lagi.`,
          );
        }
      }
    }

    const savedRow = await executePrediction({
      userId: req.user.id,
      targetDate,
      ...context,
      ingredientIds: ingredientIds || null,
      requestId: req.requestId,
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Prediksi kebutuhan belanja berhasil dihasilkan',
      data: formatPredictionResponse(savedRow, {
        cached: false,
        isStale: false,
        intervalDays: scheduleDays,
      }),
    });
  }

  async function getLatestPrediction(req, res) {
    const now = nowFn();
    const todayWita = getWitaDateString(now);
    const requestedDate = req.query.target_date || null;
    const targetDate = requestedDate || addCalendarDays(todayWita, 1);
    const context = predictionContext(targetDate, todayWita);
    const { cacheKey } = buildPredictCacheKey(targetDate, null, context.historyThrough);

    const latest = await repository.findLatestSucceeded({
      requestType: 'prediction',
      scope: 'all',
    });

    if (latest) {
      const refreshedMs = new Date(latest.completed_at || latest.created_at).getTime();
      const ageMs = now.getTime() - refreshedMs;
      const withinSchedule = ageMs < scheduleDays * MS_PER_DAY;
      const latestTargetDate =
        latest.response_data?.target_date || latest.input_payload?.target_date || null;
      const dateMatches = latestTargetDate === targetDate && latest.input_payload?.cache_key === cacheKey;

      if (withinSchedule && dateMatches && !latest.input_payload?.retry_upstream) {
        return sendSuccess(res, {
          statusCode: 200,
          message: 'Prediksi terjadwal terbaru berhasil diambil',
          data: formatPredictionResponse(latest, {
            cached: true,
            isStale: !latest.is_valid,
            intervalDays: scheduleDays,
          }),
        });
      }
    }

    const generated = await executePrediction({
      userId: req.user.id,
      targetDate,
      ...context,
      ingredientIds: null,
      requestId: req.requestId,
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Prediksi terjadwal berhasil diperbarui',
      data: formatPredictionResponse(generated, {
        cached: false,
        isStale: false,
        intervalDays: scheduleDays,
      }),
    });
  }

  async function xaiRecap(req, res) {
    const now = nowFn();
    const todayWita = getWitaDateString(now);
    const {
      target_date: requestedDate,
      ingredient_id: ingredientId = null,
      force_refresh: forceRefresh = false,
    } = req.body || {};
    const targetDate = requestedDate || addCalendarDays(todayWita, 1);
    const { historyThrough } = predictionContext(targetDate, todayWita);
    const { cacheKey: predictionKey } = buildPredictCacheKey(targetDate, null, historyThrough);
    const cacheKey = `xai:${predictionKey}:${ingredientId || 'all'}`;

    if (!forceRefresh) {
      const cachedRow = await repository.findValidCache({
        requestType: 'xai_recap',
        cacheKey,
      });
      if (cachedRow) {
        return sendSuccess(res, {
          statusCode: 200,
          message: 'Rekap XAI berhasil diambil dari cache',
          data: formatXaiResponse(cachedRow, { cached: true }),
        });
      }
    }

    const startedAt = Date.now();
    const opContext = await repository.getXaiOperationalContext({
      currentDateWita: todayWita,
      ingredientId,
    });

    if (ingredientId && !opContext.ingredientExists) {
      throw new NotFoundError('Bahan baku tidak ditemukan', {
        code: 'INGREDIENT_NOT_FOUND',
      });
    }

    const [predIngredients, cachedPredictionRow] = await Promise.all([
      repository.getPredictionIngredientsContext({
        targetDate,
        historyThrough,
        ingredientIds: ingredientId ? [ingredientId] : null,
      }),
      repository.findValidCache({
        requestType: 'prediction',
        cacheKey: predictionKey,
      }),
    ]);

    const { predictions, budget_summary: budgetSummary } = buildRecapPredictionsAndBudget({
      targetDate,
      historyThrough,
      ingredientId,
      predIngredients,
      cachedPredictionRow,
    });

    const contextPayload = {
      timezone: env.businessTimezone,
      current_date_wita: todayWita,
      budget_summary: budgetSummary,
      low_stock_ingredients: opContext.low_stock_ingredients,
      expiring_batches: opContext.expiring_batches,
      recent_waste_7d: opContext.recent_waste_7d,
      predictions,
    };

    const hasContextData = opContext.allowedIngredientNames.length > 0;
    let source = 'statistical_fallback';
    let recapData;
    let metadata;

    if (hasContextData) {
      const upstream = await aiClient.xaiRecap({
        payload: {
          target_date: targetDate,
          ingredient_id: ingredientId,
          context: contextPayload,
        },
        requestId: req.requestId,
      });

      if (upstream.ok && typeof upstream.data?.executive_summary === 'string') {
        const upstreamMeta = upstream.data.metadata || {};
        source = upstreamMeta.provider === 'fastapi-local' ? 'statistical_fallback' : 'ai_model';
        const guarded = evaluateXaiGuardrail({
          aiResponse: upstream.data,
          allowedIngredientNames: opContext.allowedIngredientNames,
          hasContextData,
        });
        const fallbackView = buildStatisticalXaiRecap({
          targetDate,
          ingredientId,
          context: contextPayload,
        });
        recapData = {
          target_date: targetDate,
          executive_summary: guarded.executive_summary,
          budget_overview:
            guarded.budget_overview && typeof guarded.budget_overview === 'object'
              ? guarded.budget_overview
              : fallbackView.budget_overview,
          shopping_bullets: Array.isArray(guarded.shopping_bullets)
            ? guarded.shopping_bullets
            : fallbackView.shopping_bullets,
          priority_actions: Array.isArray(guarded.priority_actions)
            ? guarded.priority_actions
            : [],
          explanations: Array.isArray(guarded.explanations) ? guarded.explanations : [],
          guardrail_reason: guarded.guardrail_reason || null,
          referenced_ingredients: guarded.referenced_ingredients,
        };
        metadata = {
          ...upstreamMeta,
          guardrail_triggered: guarded.guardrail_triggered,
        };
      }
    }

    if (!recapData) {
      const fallback = buildStatisticalXaiRecap({
        targetDate,
        ingredientId,
        context: contextPayload,
      });
      recapData = {
        target_date: targetDate,
        executive_summary: fallback.executive_summary,
        budget_overview: fallback.budget_overview,
        shopping_bullets: fallback.shopping_bullets,
        priority_actions: fallback.priority_actions,
        explanations: fallback.explanations,
        guardrail_reason: fallback.guardrail_reason,
        referenced_ingredients: fallback.referenced_ingredients,
      };
      metadata = {
        ...fallback.metadata,
        guardrail_triggered: fallback.guardrail_triggered,
      };
    }

    const latencyMs =
      metadata.latency_ms !== undefined
        ? Math.max(0, Math.round(Number(metadata.latency_ms)))
        : Math.max(0, Date.now() - startedAt);

    const savedRow = await repository.saveHistoryRecord({
      userId: req.user.id,
      requestType: 'xai_recap',
      inputPayload: {
        cache_key: cacheKey,
        scope: ingredientId ? 'filtered' : 'all',
        target_date: targetDate,
        ingredient_id: ingredientId,
      },
      responseData: recapData,
      source,
      modelName: metadata.model_name || null,
      provider: metadata.provider || null,
      promptVersion: metadata.prompt_version || null,
      latencyMs,
      guardrailTriggered: Boolean(metadata.guardrail_triggered),
      status: 'succeeded',
      isValid: true,
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Rekap XAI berhasil dihasilkan',
      data: formatXaiResponse(savedRow, { cached: false }),
    });
  }

  async function xaiFinance(req, res) {
    const todayWita = getWitaDateString(nowFn());
    const {
      target_date: requestedDate,
      force_refresh: forceRefresh = false,
    } = req.body || {};
    const targetDate = requestedDate || todayWita;

    if (targetDate > todayWita) {
      throw new InvariantError('Tanggal target analisis keuangan tidak boleh di masa depan', {
        code: 'VALIDATION_ERROR',
      });
    }

    const cacheKey = `xai_finance:${targetDate}`;
    if (!forceRefresh) {
      const cachedRow = await repository.findValidCache({
        requestType: 'xai_finance',
        cacheKey,
      });
      if (cachedRow) {
        return sendSuccess(res, {
          statusCode: 200,
          message: 'Rekap XAI keuangan harian berhasil diambil dari cache',
          data: formatFinanceXaiResponse(cachedRow, { cached: true }),
        });
      }
    }

    if (inFlightFinance.has(cacheKey)) {
      const sharedRow = await inFlightFinance.get(cacheKey);
      return sendSuccess(res, {
        statusCode: 200,
        message: 'Rekap XAI keuangan harian berhasil dihasilkan',
        data: formatFinanceXaiResponse(sharedRow, { cached: true }),
      });
    }

    const workPromise = (async () => {
      const startedAt = Date.now();
      const financeContext = await repository.getFinanceXaiContext({ targetDate });
      const ds = financeContext.daily_summary || {};
      const hasTx = (Number(ds.income_tx_count) || 0) > 0 || (Number(ds.expense_tx_count) || 0) > 0;

      let source = 'statistical_fallback';
      let responseData;
      let metadata;

      if (hasTx && typeof aiClient?.xaiFinance === 'function') {
        const upstream = await aiClient.xaiFinance({
          payload: financeContext,
          requestId: req.requestId,
        });

        if (upstream.ok && typeof upstream.data?.headline === 'string') {
          const guarded = evaluateFinanceXaiGuardrail({ aiResponse: upstream.data });
          const upstreamMeta = upstream.data.metadata || {};
          source = upstreamMeta.provider === 'fastapi-local' ? 'statistical_fallback' : 'ai_model';
          responseData = {
            target_date: guarded.target_date || targetDate,
            headline: guarded.headline,
            staff_report_summary: guarded.staff_report_summary,
            highlights: guarded.highlights,
            notes_for_owner: guarded.notes_for_owner,
            data_status: guarded.data_status,
            guardrail_reason: guarded.guardrail_reason,
          };
          metadata = {
            ...upstreamMeta,
            guardrail_triggered: guarded.guardrail_triggered,
          };
        }
      }

      if (!responseData) {
        const fallback = buildStatisticalXaiFinance({
          targetDate,
          context: financeContext,
        });
        responseData = {
          target_date: fallback.target_date,
          headline: fallback.headline,
          staff_report_summary: fallback.staff_report_summary,
          highlights: fallback.highlights,
          notes_for_owner: fallback.notes_for_owner,
          data_status: fallback.data_status,
          guardrail_reason: fallback.guardrail_reason,
        };
        metadata = {
          ...fallback.metadata,
          guardrail_triggered: fallback.guardrail_triggered,
        };
      }

      const latencyMs =
        metadata.latency_ms !== undefined
          ? Math.max(0, Math.round(Number(metadata.latency_ms)))
          : Math.max(0, Date.now() - startedAt);

      return repository.saveHistoryRecord({
        userId: req.user.id,
        requestType: 'xai_finance',
        inputPayload: {
          cache_key: cacheKey,
          scope: 'finance_daily',
          target_date: targetDate,
          data_status: responseData.data_status,
        },
        responseData,
        source,
        modelName: metadata.model_name || null,
        provider: metadata.provider || null,
        promptVersion: metadata.prompt_version || null,
        latencyMs,
        guardrailTriggered: Boolean(metadata.guardrail_triggered),
        status: 'succeeded',
        isValid: true,
      });
    })();

    inFlightFinance.set(cacheKey, workPromise);
    let savedRow;
    try {
      savedRow = await workPromise;
    } finally {
      inFlightFinance.delete(cacheKey);
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Rekap XAI keuangan harian berhasil dihasilkan',
      data: formatFinanceXaiResponse(savedRow, { cached: false }),
    });
  }

  async function listHistory(req, res) {
    const {
      page,
      limit,
      start_date: startDate,
      end_date: endDate,
      request_type: requestType,
      status,
      sort,
    } = req.query;

    const { items, total } = await repository.listHistory({
      page,
      limit,
      startDate,
      endDate,
      requestType,
      status,
      sort,
    });

    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Riwayat AI berhasil diambil',
      data: items,
      meta: {
        page,
        limit,
        total,
        total_pages: totalPages,
      },
    });
  }

  async function uploadReceiptOcr(req, res) {
    const upload = req.receiptUpload;
    if (!upload) {
      throw new InvariantError('File foto struk wajib diunggah pada field receipt_image', {
        code: 'MISSING_RECEIPT_FILE',
      });
    }

    const created = await repository.createOcrJob({
      userId: req.user.id,
      receiptHash: upload.receiptHash,
      storagePath: upload.storagePath,
      mimeType: upload.mimeType,
      fileSizeBytes: upload.sizeBytes,
    });

    scheduleOcrTask(() => {
      processOcrJobInBackground({
        jobId: created.job_id,
        receiptId: created.receipt_id,
        upload,
        knownIngredients: created.known_ingredients || [],
        requestId: req.requestId,
      });
    });

    return sendSuccess(res, {
      statusCode: 202,
      message: 'Foto struk diterima dan sedang diproses',
      data: {
        job_id: created.job_id,
        receipt_id: created.receipt_id,
        state: created.state,
      },
    });
  }

  async function confirmReceiptOcr(req, res) {
    const result = await repository.confirmOcrReceipt({
      receiptId: req.params.receipt_id,
      recordedAt: req.body.recorded_at || null,
      notes: req.body.notes ?? null,
      items: req.body.items,
      userId: req.user.id,
      userRole: req.user.role,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Stok masuk dan pengeluaran dari struk berhasil disimpan',
      data: result,
    });
  }

  async function getJobById(req, res) {
    const { job_id: jobId } = req.params;
    const job = await repository.findJobById(jobId);

    if (!job) {
      throw new NotFoundError('Job tidak ditemukan', {
        code: 'JOB_NOT_FOUND',
      });
    }

    if (req.user.role !== 'owner' && job.user_id && job.user_id !== req.user.id) {
      throw new AuthorizationError('Anda tidak memiliki akses untuk melihat job milik pengguna lain', {
        code: 'FORBIDDEN',
      });
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Status job berhasil diambil',
      data: {
        job_id: job.job_id,
        state: job.state,
        progress: job.progress,
        result: job.result,
        error_code: job.error_code,
        completed_at: job.completed_at,
      },
    });
  }

  return {
    predict,
    getLatestPrediction,
    xaiRecap,
    xaiFinance,
    listHistory,
    uploadReceiptOcr,
    confirmReceiptOcr,
    getJobById,
  };
}

module.exports = {
  createAiController,
};
