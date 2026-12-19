const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const env = require('../../../config/env');
const logger = require('../../../config/logger');
const { AuthorizationError, InvariantError, NotFoundError, TooManyRequestsError } = require('../../../exceptions');
const { sendSuccess } = require('../../../utils/response');
const { addCalendarDays, getWitaDateString, MS_PER_DAY } = require('../../../utils/expiry');
const {
  formatQtyId,
  formatRupiahId,
  formatDateId,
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

function formatXaiResponse(row, { cached, isStale = null, predictionHistoryId = null }) {
  const data = row.response_data || {};
  const generatedAt = row.completed_at || row.created_at;
  const resolvedPredictionHistoryId =
    predictionHistoryId ??
    data.prediction_history_id ??
    row.input_payload?.prediction_history_id ??
    null;
  const resolvedIsStale =
    isStale !== null
      ? Boolean(isStale)
      : data.is_stale !== undefined
        ? Boolean(data.is_stale)
        : !row.is_valid;

  return {
    history_id: row.id,
    prediction_history_id: resolvedPredictionHistoryId,
    source: row.source,
    cached,
    is_stale: resolvedIsStale,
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

function buildChatSessionTitle(message) {
  const clean = String(message || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Percakapan Baru';
  return clean.length > 72 ? `${clean.slice(0, 69)}...` : clean;
}

function writeSseEvent(res, event, data) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function parseSseBlock(block) {
  let eventName = 'message';
  const dataLines = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trim());
    }
  }
  if (!dataLines.length) return null;
  const raw = dataLines.join('\n');
  try {
    return { event: eventName, data: JSON.parse(raw) };
  } catch {
    return { event: eventName, data: { raw } };
  }
}

async function consumeSseStream(readableStream, onEvent, { signal } = {}) {
  const reader = readableStream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const onAbort = () => {
    reader.cancel().catch(() => {});
  };

  if (signal) {
    if (signal.aborted) {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done || signal?.aborted) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        if (signal?.aborted) break;
        const parsed = parseSseBlock(block);
        if (parsed) await onEvent(parsed);
      }
    }
    if (!signal?.aborted && buffer.trim()) {
      const parsed = parseSseBlock(buffer);
      if (parsed) await onEvent(parsed);
    }
  } finally {
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
    if (signal?.aborted) {
      await reader.cancel().catch(() => {});
    }
    reader.releaseLock();
  }
}

function isShoppingPredictionQuestion(message) {
  const text = String(message || '').toLowerCase().trim();
  if (!text) return false;

  const hardExcludePatterns = [
    /\b(cara|panduan|tutorial|langkah|guidebook|bantuan|fifo|scan struk|ocr)\b/,
    /\b(hapus|ubah|edit|reset|ganti|simpan|catat|input)\b/,
  ];
  if (hardExcludePatterns.some((pattern) => pattern.test(text))) {
    return false;
  }

  const nonShoppingDomainPatterns = [
    /\b(pemasukan|pendapatan|pengeluaran|omzet|omset|laba|profit|rugi|arus kas|kasir|penjualan|terlaris|laris|transaksi)\b/,
    /\b(kedaluwarsa|kadaluarsa|kadaluwarsa|expired|basi|rusak|terbuang|waste)\b/,
    /\bbelanjaan\b.*\b(hari ini|kemarin|minggu|bulan|lalu|terakhir|kuartal)\b/,
  ];
  if (nonShoppingDomainPatterns.some((pattern) => pattern.test(text))) {
    return false;
  }

  const shoppingIntentPatterns = [
    /\b(saran|rekomendasi|daftar|rencana|estimasi|perkiraan)\s+(belanja|beli|pembelian|restock|restok|anggaran belanja|budget belanja)\b/,
    /\b(prediksi|perkiraan)\s+(belanja|kebutuhan|stok|bahan|pembelian)\b/,
    /\b(belanja|beli|pembelian|restock|restok)\b.*\b(besok|bahan|stok|anggaran|budget|biaya|apa saja|berapa|perlu|harus)\b/,
    /\b(perlu|harus|wajib)\s+(di)?beli\b/,
    /\b(anggaran|budget|biaya)\s+(belanja|pembelian|restock|restok)\b/,
    /\bprediksi belanja\b/,
  ];

  return shoppingIntentPatterns.some((pattern) => pattern.test(text));
}

function describeChatOutageReason(reason) {
  switch (reason) {
    case 'AI_TIMEOUT':
      return 'Layanan Asisten AI membutuhkan waktu terlalu lama untuk merespons (timeout).';
    case 'UPSTREAM_RATE_LIMIT':
      return 'Layanan Asisten AI sedang menerima terlalu banyak permintaan.';
    case 'AI_CONNECTION_ERROR':
    case 'AI_NOT_CONFIGURED':
    case 'CIRCUIT_OPEN':
      return 'Layanan Asisten AI sedang tidak terhubung untuk sementara waktu.';
    default:
      return 'Layanan Asisten AI sedang tidak tersedia atau sibuk untuk sementara waktu.';
  }
}

function buildChatFallbackAnswer({
  message = '',
  mlPredictionContext = null,
  reason = 'AI_UNAVAILABLE',
}) {
  const outagePrefix = describeChatOutageReason(reason);
  if (!isShoppingPredictionQuestion(message)) {
    return {
      text:
        `${outagePrefix} Jawaban otomatis untuk pertanyaan Anda belum dapat diproses saat ini. ` +
        'Silakan coba kembali beberapa saat lagi, atau cek data langsung di menu Beranda, Kasir, Catat Stok, Keuangan, Prediksi Belanja, maupun Bantuan.',
      usedPredictionContext: false,
    };
  }

  const items = Array.isArray(mlPredictionContext?.items) ? mlPredictionContext.items : [];
  if (items.length === 0) {
    return {
      text:
        `${outagePrefix} Data prediksi belanja tersimpan juga belum tersedia. ` +
        'Silakan coba kembali beberapa saat lagi atau buka menu Prediksi Belanja.',
      usedPredictionContext: false,
    };
  }

  const buyItems = items.filter((item) => Number(item.recommended_buy_qty) > 0);
  const budget = mlPredictionContext?.budget_summary || {};
  const formattedDate = formatDateId(mlPredictionContext?.target_date);
  const dateLabel = formattedDate ? `${formattedDate} (WITA)` : 'tanggal target';
  const staleNote = mlPredictionContext?.is_stale
    ? ' Catatan: stok telah berubah sejak prediksi terakhir dihitung.'
    : '';

  if (buyItems.length > 0) {
    const names = buyItems
      .slice(0, 5)
      .map(
        (item) =>
          `${item.ingredient_name} (${formatQtyId(item.recommended_buy_qty)} ${item.base_unit})`,
      )
      .join(', ');
    const moreNote = buyItems.length > 5 ? `, dan ${buyItems.length - 5} bahan lainnya` : '';
    const hasUnpriced = Boolean(budget.has_unpriced_items);
    const pricedCount =
      budget.priced_items_count !== undefined ? Number(budget.priced_items_count) : null;
    const allUnpriced =
      hasUnpriced &&
      (pricedCount === 0 ||
        (pricedCount === null && Number(budget.total_estimated_budget || 0) === 0));
    let budgetClause;
    if (allUnpriced) {
      budgetClause = 'dengan estimasi total anggaran belum dapat dihitung karena harga acuan bahan belum tersedia';
    } else {
      const partialNote = hasUnpriced
        ? ' (estimasi parsial karena sebagian harga acuan belum tersedia)'
        : '';
      budgetClause = `dengan estimasi total ${formatRupiahId(budget.total_estimated_budget || 0)}${partialNote}`;
    }

    return {
      text:
        `${outagePrefix} Berikut ringkasan data prediksi belanja tersimpan untuk ${dateLabel}: ` +
        `disarankan membeli ${buyItems.length} bahan (${names}${moreNote}) ${budgetClause}.${staleNote}`,
      usedPredictionContext: true,
    };
  }

  return {
    text:
      `${outagePrefix} Berdasarkan data prediksi belanja tersimpan untuk ${dateLabel}, ` +
      `stok seluruh bahan yang dipantau masih mencukupi dan belum ada bahan yang perlu dibeli.${staleNote}`,
    usedPredictionContext: true,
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
  xaiCooldownSeconds = 60,
  maxConcurrentChatPerUser = 1,
  maxConcurrentChatGlobal = 5,
  nowFn = () => new Date(),
  scheduleOcrTask = (fn) => setImmediate(fn),
} = {}) {
  const inFlightPredictions = new Map();
  const inFlightFinance = new Map();
  const lastForceRefreshAt = new Map();
  const activeChatStreamsByUser = new Map();
  let activeChatStreamsGlobal = 0;

  function acquireChatStreamSlot(userId) {
    const safeUserKey = String(userId || 'anon');
    const currentUserCount = activeChatStreamsByUser.get(safeUserKey) || 0;
    if (currentUserCount >= maxConcurrentChatPerUser) {
      return {
        ok: false,
        retryAfterSeconds: 5,
        message:
          'Pertanyaan Anda sebelumnya masih diproses oleh Asisten AI. Silakan tunggu hingga selesai sebelum mengirim pesan baru.',
      };
    }
    if (activeChatStreamsGlobal >= maxConcurrentChatGlobal) {
      return {
        ok: false,
        retryAfterSeconds: 5,
        message:
          'Asisten AI sedang sibuk melayani beberapa permintaan sekaligus. Silakan coba kembali beberapa detik lagi.',
      };
    }

    activeChatStreamsByUser.set(safeUserKey, currentUserCount + 1);
    activeChatStreamsGlobal += 1;

    let released = false;
    return {
      ok: true,
      release() {
        if (released) return;
        released = true;
        activeChatStreamsGlobal = Math.max(0, activeChatStreamsGlobal - 1);
        const remaining = (activeChatStreamsByUser.get(safeUserKey) || 1) - 1;
        if (remaining <= 0) {
          activeChatStreamsByUser.delete(safeUserKey);
        } else {
          activeChatStreamsByUser.set(safeUserKey, remaining);
        }
      },
    };
  }

  function assertXaiForceRefreshAllowed(req, res, scopeKey, label) {
    if (!(xaiCooldownSeconds > 0)) {
      return;
    }
    const cooldownMs = xaiCooldownSeconds * 1000;
    const key = `${req.user?.id || 'anon'}:${scopeKey}`;
    const prevMs = lastForceRefreshAt.get(key);
    if (prevMs === undefined) {
      return;
    }
    const elapsedMs = nowFn().getTime() - prevMs;
    if (elapsedMs < cooldownMs) {
      const retryAfter = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      throw new TooManyRequestsError(
        `${label} baru saja diperbarui. Silakan tunggu ${retryAfter} detik sebelum memperbarui lagi.`,
      );
    }
  }

  function recordXaiForceRefresh(req, scopeKey) {
    if (!(xaiCooldownSeconds > 0)) {
      return;
    }
    const nowMs = nowFn().getTime();
    const key = `${req.user?.id || 'anon'}:${scopeKey}`;
    lastForceRefreshAt.set(key, nowMs);
    if (lastForceRefreshAt.size > 500) {
      const cutoff = nowMs - xaiCooldownSeconds * 1000;
      for (const [entryKey, ts] of lastForceRefreshAt.entries()) {
        if (ts < cutoff) {
          lastForceRefreshAt.delete(entryKey);
        }
      }
    }
  }

  async function resolvePredictionForRecap({
    userId,
    targetDate,
    predictionContextMeta,
    predictionCacheKey,
    forceRefresh,
    requestId,
  }) {
    let predictionRow = await repository.findValidCache({
      requestType: 'prediction',
      cacheKey: predictionCacheKey,
    });

    if (!predictionRow) {
      const latest = await repository.findLatestSucceeded({
        requestType: 'prediction',
        scope: 'all',
      });
      if (latest) {
        const latestTargetDate =
          latest.response_data?.target_date || latest.input_payload?.target_date || null;
        const latestCacheKey = latest.input_payload?.cache_key || null;
        if (
          latestTargetDate === targetDate &&
          (!latestCacheKey || latestCacheKey === predictionCacheKey)
        ) {
          predictionRow = latest;
        }
      }
    }

    if (forceRefresh) {
      if (!predictionRow || !predictionRow.is_valid || predictionRow.input_payload?.retry_upstream) {
        predictionRow = await executePrediction({
          userId,
          targetDate,
          ...predictionContextMeta,
          ingredientIds: null,
          requestId,
        });
      }
    } else if (!predictionRow) {
      predictionRow = await executePrediction({
        userId,
        targetDate,
        ...predictionContextMeta,
        ingredientIds: null,
        requestId,
      });
    }

    return {
      predictionRow,
      isStale: predictionRow ? !predictionRow.is_valid : false,
    };
  }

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
    const predictionContextMeta = predictionContext(targetDate, todayWita);
    const { historyThrough } = predictionContextMeta;
    const { cacheKey: predictionCacheKey } = buildPredictCacheKey(
      targetDate,
      null,
      historyThrough,
    );
    const cacheKey = `xai:${predictionCacheKey}:${ingredientId || 'all'}`;
    const recapScope = ingredientId ? 'filtered' : 'all';

    if (forceRefresh) {
      assertXaiForceRefreshAllowed(req, res, `xai_recap:${cacheKey}`, 'Rekap XAI belanja');
    }

    const startedAt = Date.now();
    const opContext = await repository.getXaiOperationalContext({
      currentDateWita: todayWita,
      ingredientId,
    });

    if (ingredientId && !opContext?.ingredientExists) {
      throw new NotFoundError('Bahan baku tidak ditemukan', {
        code: 'INGREDIENT_NOT_FOUND',
      });
    }

    const { predictionRow, isStale } = await resolvePredictionForRecap({
      userId: req.user.id,
      targetDate,
      predictionContextMeta,
      predictionCacheKey,
      forceRefresh,
      requestId: req.requestId,
    });

    if (!forceRefresh) {
      const cachedRow = await repository.findValidCache({
        requestType: 'xai_recap',
        cacheKey,
      });
      if (cachedRow) {
        const cachedPredId =
          cachedRow.response_data?.prediction_history_id ||
          cachedRow.input_payload?.prediction_history_id ||
          null;
        const predAligned =
          !predictionRow ||
          (cachedPredId
            ? cachedPredId === predictionRow.id
            : new Date(cachedRow.completed_at || cachedRow.created_at).getTime() >=
              new Date(predictionRow.completed_at || predictionRow.created_at).getTime());
        if (predAligned) {
          return sendSuccess(res, {
            statusCode: 200,
            message: 'Rekap XAI berhasil diambil dari cache',
            data: formatXaiResponse(cachedRow, {
              cached: true,
              isStale,
              predictionHistoryId: predictionRow?.id || cachedPredId,
            }),
          });
        }
      }

      if (predictionRow && isStale) {
        const latestXai = await repository.findLatestSucceeded({
          requestType: 'xai_recap',
          scope: recapScope,
        });
        const latestXaiPredId =
          latestXai?.response_data?.prediction_history_id ||
          latestXai?.input_payload?.prediction_history_id ||
          null;
        if (
          latestXai &&
          latestXai.input_payload?.cache_key === cacheKey &&
          latestXaiPredId === predictionRow.id
        ) {
          return sendSuccess(res, {
            statusCode: 200,
            message: 'Rekap XAI berhasil diambil dari cache',
            data: formatXaiResponse(latestXai, {
              cached: true,
              isStale: true,
              predictionHistoryId: predictionRow.id,
            }),
          });
        }
      }
    }

    const predIngredients = await repository.getPredictionIngredientsContext({
      targetDate,
      historyThrough,
      ingredientIds: ingredientId ? [ingredientId] : null,
    });

    const snapshot = aiRepository.enrichMlPredictionSnapshot({
      targetDate,
      historyThrough,
      ingredientId,
      opContext,
      predIngredients,
      cachedPredictionRow: predictionRow,
      scheduleDays,
      now,
      prioritizeBuyItems: false,
    });

    const contextPayload = {
      timezone: env.businessTimezone,
      current_date_wita: todayWita,
      budget_summary: snapshot.budget_summary,
      low_stock_ingredients: opContext.low_stock_ingredients,
      expiring_batches: opContext.expiring_batches,
      recent_waste_7d: opContext.recent_waste_7d,
      predictions: snapshot.predictions,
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

    const predictionHistoryId = predictionRow?.id || null;
    recapData = {
      ...recapData,
      prediction_history_id: predictionHistoryId,
      is_stale: isStale,
    };

    const latencyMs =
      metadata.latency_ms !== undefined
        ? Math.max(0, Math.round(Number(metadata.latency_ms)))
        : Math.max(0, Date.now() - startedAt);

    const savedRow = await repository.saveHistoryRecord({
      userId: req.user.id,
      requestType: 'xai_recap',
      inputPayload: {
        cache_key: cacheKey,
        scope: recapScope,
        target_date: targetDate,
        ingredient_id: ingredientId,
        prediction_history_id: predictionHistoryId,
      },
      responseData: recapData,
      source,
      modelName: metadata.model_name || null,
      provider: metadata.provider || null,
      promptVersion: metadata.prompt_version || null,
      latencyMs,
      guardrailTriggered: Boolean(metadata.guardrail_triggered),
      status: 'succeeded',
      isValid: !isStale,
    });

    if (forceRefresh) {
      recordXaiForceRefresh(req, `xai_recap:${cacheKey}`);
    }

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Rekap XAI berhasil dihasilkan',
      data: formatXaiResponse(savedRow, {
        cached: false,
        isStale,
        predictionHistoryId,
      }),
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
    if (forceRefresh) {
      assertXaiForceRefreshAllowed(req, res, `xai_finance:${cacheKey}`, 'Analisis XAI keuangan');
    } else {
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

    if (forceRefresh) {
      recordXaiForceRefresh(req, `xai_finance:${cacheKey}`);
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
      userRole: req.user.role,
      receiptHash: upload.receiptHash,
      storagePath: upload.storagePath,
      mimeType: upload.mimeType,
      fileSizeBytes: upload.sizeBytes,
    });

    const isReused = Boolean(created.reused);
    if (!isReused) {
      scheduleOcrTask(() => {
        processOcrJobInBackground({
          jobId: created.job_id,
          receiptId: created.receipt_id,
          upload,
          knownIngredients: created.known_ingredients || [],
          requestId: req.requestId,
        });
      });
    }

    return sendSuccess(res, {
      statusCode: 202,
      message: isReused
        ? 'Hasil pembacaan struk sebelumnya yang belum dikonfirmasi ditemukan'
        : 'Foto struk diterima dan sedang diproses',
      data: {
        job_id: created.job_id,
        receipt_id: created.receipt_id,
        state: created.state,
        reused: isReused,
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
      now: nowFn(),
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

  async function resolveMlPredictionSnapshot({
    targetDate,
    todayWita = getWitaDateString(nowFn()),
    ingredientId = null,
    includeStale = true,
    prioritizeBuyItems = false,
  }) {
    const { historyThrough } = predictionContext(targetDate, todayWita);
    const { cacheKey: predictionCacheKey } = buildPredictCacheKey(targetDate, null, historyThrough);

    if (typeof repository.buildMlPredictionSnapshot === 'function') {
      return repository.buildMlPredictionSnapshot({
        targetDate,
        historyThrough,
        cacheKey: predictionCacheKey,
        currentDateWita: todayWita,
        ingredientId,
        includeStale,
        scheduleDays,
        now: nowFn(),
        prioritizeBuyItems,
      });
    }

    const loadCache = async () => {
      if (typeof repository.findPredictionCacheForDate === 'function') {
        return repository.findPredictionCacheForDate({
          targetDate,
          cacheKey: predictionCacheKey,
          includeStale,
        });
      }
      if (includeStale && typeof repository.findLatestSucceeded === 'function') {
        const latest = await repository.findLatestSucceeded({
          requestType: 'prediction',
          scope: 'all',
        });
        const latestTarget = latest?.response_data?.target_date || latest?.input_payload?.target_date;
        if (latest && latestTarget === targetDate) {
          return latest;
        }
      }
      return repository.findValidCache({
        requestType: 'prediction',
        cacheKey: predictionCacheKey,
      });
    };

    const [opContext, predIngredients, cachedPredictionRow] = await Promise.all([
      repository.getXaiOperationalContext({ currentDateWita: todayWita, ingredientId }),
      repository.getPredictionIngredientsContext({
        targetDate,
        historyThrough,
        ingredientIds: ingredientId ? [ingredientId] : null,
      }),
      loadCache(),
    ]);

    return aiRepository.enrichMlPredictionSnapshot({
      targetDate,
      historyThrough,
      ingredientId,
      opContext,
      predIngredients,
      cachedPredictionRow,
      scheduleDays,
      now: nowFn(),
      prioritizeBuyItems,
    });
  }

  async function buildMlPredictionSnapshot({ targetDate, todayWita = getWitaDateString(nowFn()) }) {
    const snapshot = await resolveMlPredictionSnapshot({
      targetDate,
      todayWita,
      ingredientId: null,
      includeStale: true,
      prioritizeBuyItems: true,
    });
    return {
      target_date: snapshot.target_date,
      prediction_source: snapshot.prediction_source,
      is_stale: snapshot.is_stale,
      budget_summary: snapshot.budget_summary,
      items: snapshot.items,
    };
  }

  async function listChatSessions(req, res) {
    const sessions = await repository.listChatSessions({ userId: req.user.id });
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Daftar sesi chat AI berhasil diambil',
      data: sessions,
    });
  }

  async function listChatMessages(req, res) {
    const messages = await repository.listChatMessages({
      sessionId: req.params.session_id,
      userId: req.user.id,
    });
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Riwayat pesan chat AI berhasil diambil',
      data: messages,
    });
  }

  async function deleteChatSession(req, res) {
    const result = await repository.deleteChatSession({
      sessionId: req.params.session_id,
      userId: req.user.id,
    });
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Sesi chat AI berhasil dihapus',
      data: result,
    });
  }

  async function chat(req, res) {
    const startedAt = Date.now();
    const todayWita = getWitaDateString(nowFn());
    const {
      session_id: requestedSessionId = null,
      message,
      target_date: requestedDate,
    } = req.body || {};

    const targetDate = requestedDate || addCalendarDays(todayWita, 1);
    const maxAllowedDate = addCalendarDays(todayWita, 1);
    if (targetDate > maxAllowedDate) {
      throw new InvariantError(
        'Tanggal target prediksi pada chat maksimal besok (zona waktu WITA)',
        { code: 'VALIDATION_ERROR' },
      );
    }

    const abortController = new AbortController();
    const isClientDisconnected = () =>
      abortController.signal.aborted || Boolean(res.destroyed && !res.writableFinished);
    const handleResponseClose = () => {
      if (!res.writableFinished) {
        abortController.abort();
      }
    };
    res.on('close', handleResponseClose);

    const slot = acquireChatStreamSlot(req.user?.id);
    if (!slot.ok) {
      res.off('close', handleResponseClose);
      res.setHeader('Retry-After', String(slot.retryAfterSeconds));
      throw new TooManyRequestsError(slot.message);
    }

    try {
      if (isClientDisconnected()) {
        return;
      }

      const session = requestedSessionId
        ? await repository.findChatSessionById({ sessionId: requestedSessionId, userId: req.user.id })
        : await repository.createChatSession({
            userId: req.user.id,
            title: buildChatSessionTitle(message),
          });

      if (isClientDisconnected()) {
        return;
      }

      const recentHistory = requestedSessionId
        ? await repository.getRecentChatHistory({
            sessionId: session.id,
            limit: aiRepository.CHAT_HISTORY_LIMIT,
          })
        : [];

      await repository.appendChatMessage({
        sessionId: session.id,
        role: 'user',
        content: message,
      });

      if (isClientDisconnected()) {
        logger.info(
          { requestId: req.requestId, sessionId: session.id },
          'AI chat cancelled by client before prediction snapshot; preserving user message only',
        );
        return;
      }

      const mlPredictionContext = await buildMlPredictionSnapshot({ targetDate, todayWita });

      if (isClientDisconnected()) {
        logger.info(
          { requestId: req.requestId, sessionId: session.id },
          'AI chat cancelled by client before SSE headers; skipping upstream and fallback',
        );
        return;
      }

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
      }

      writeSseEvent(res, 'session', { session_id: session.id, title: session.title });

      const upstream =
        typeof aiClient?.chatStream === 'function'
          ? await aiClient.chatStream({
              payload: {
                message,
                target_date: targetDate,
                timezone: env.businessTimezone,
                history: recentHistory,
                ml_prediction_context: mlPredictionContext,
              },
              requestId: req.requestId,
              signal: abortController.signal,
            })
          : { ok: false, aborted: false, reason: 'AI_NOT_CONFIGURED' };

      if (isClientDisconnected() || upstream?.aborted || upstream?.reason === 'CLIENT_ABORTED') {
        upstream?.response?.body?.cancel?.().catch(() => {});
        logger.info(
          { requestId: req.requestId, sessionId: session.id },
          'AI chat cancelled by client while connecting upstream; skipping fallback and assistant persistence',
        );
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }

      let streamedText = '';
      let verificationData = null;
      let doneData = {};
      let upstreamError = null;

      if (upstream.ok && upstream.response?.body) {
        try {
          await consumeSseStream(
            upstream.response.body,
            ({ event, data }) => {
              if (isClientDisconnected()) return;
              if (event === 'status') {
                writeSseEvent(res, 'status', data);
              } else if (event === 'token') {
                const delta = String(data?.delta || '');
                if (delta) {
                  streamedText += delta;
                  writeSseEvent(res, 'token', { delta });
                }
              } else if (event === 'verification') {
                verificationData = data;
                writeSseEvent(res, 'verification', data);
              } else if (event === 'done') {
                doneData = data || {};
              } else if (event === 'error') {
                upstreamError = data;
              }
            },
            { signal: abortController.signal },
          );
        } catch (err) {
          if (!isClientDisconnected()) {
            logger.warn({ err, requestId: req.requestId }, 'Error while relaying AI chat SSE stream');
            upstreamError = { code: 'STREAM_INTERRUPTED', message: 'Koneksi stream terputus' };
          }
        }
      } else {
        upstreamError = { code: upstream.reason || 'AI_UNAVAILABLE', message: 'Layanan AI tidak tersedia' };
      }

      if (isClientDisconnected()) {
        logger.info(
          {
            requestId: req.requestId,
            sessionId: session.id,
            partialTokens: streamedText.length > 0,
            verifiedReceived: Boolean(verificationData),
          },
          'AI chat stream cancelled by client; skipping fallback and unverified assistant persistence',
        );
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }

      let usedFallbackPrediction = false;
      if (!streamedText.trim() || upstreamError) {
        if (!streamedText.trim()) {
          const fallback = buildChatFallbackAnswer({
            message,
            mlPredictionContext,
            reason: upstreamError?.code || upstream.reason || 'AI_UNAVAILABLE',
          });
          streamedText = fallback.text;
          usedFallbackPrediction = fallback.usedPredictionContext;
          writeSseEvent(res, 'token', { delta: fallback.text });
        }
        if (!verificationData) {
          const includePredictionCitation =
            usedFallbackPrediction && mlPredictionContext.items.length > 0;
          verificationData = {
            verified: true,
            guardrail_triggered: false,
            guardrail_reason: null,
            data_status: includePredictionCitation ? 'sufficient' : 'empty',
            sources_used: includePredictionCitation ? ['ml_prediction'] : [],
            citations: includePredictionCitation
              ? [
                  {
                    source: 'Prediksi ML & Harga',
                    target_date: mlPredictionContext.target_date,
                    prediction_source: mlPredictionContext.prediction_source,
                    is_stale: mlPredictionContext.is_stale,
                    has_unpriced_items: mlPredictionContext.budget_summary.has_unpriced_items,
                  },
                ]
              : [],
            sql_audit: null,
            corrected_answer: null,
          };
          writeSseEvent(res, 'verification', verificationData);
        }
      }

      if (isClientDisconnected()) {
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }

      const finalContent =
        (verificationData?.corrected_answer && String(verificationData.corrected_answer).trim()) ||
        streamedText.trim();

      const metadataPayload = {
        latency_ms: doneData?.latency_ms ?? Math.max(0, Date.now() - startedAt),
        source: upstreamError && !doneData?.source ? 'statistical_fallback' : doneData?.source || 'ai_model',
        sql_audit: verificationData?.sql_audit || null,
        guardrail_reason: verificationData?.guardrail_reason || null,
        data_status: verificationData?.data_status || 'sufficient',
      };
      if (Array.isArray(verificationData?.display_summary) && verificationData.display_summary.length > 0) {
        metadataPayload.display_summary = verificationData.display_summary.slice(0, 3);
      }
      if (Array.isArray(verificationData?.guardrail_failures) && verificationData.guardrail_failures.length > 0) {
        metadataPayload.guardrail_failures = verificationData.guardrail_failures.slice(0, 5);
      }

      const savedAssistant = await repository.appendChatMessage({
        sessionId: session.id,
        role: 'assistant',
        content: finalContent,
        citations: verificationData?.citations || [],
        sourcesUsed: verificationData?.sources_used || [],
        guardrailTriggered: Boolean(verificationData?.guardrail_triggered),
        metadata: metadataPayload,
      });

      writeSseEvent(res, 'done', {
        message_id: savedAssistant.id,
        session_id: session.id,
        latency_ms: savedAssistant.metadata.latency_ms,
        source: savedAssistant.metadata.source,
      });
      if (!res.writableEnded) {
        res.end();
      }
    } finally {
      res.off('close', handleResponseClose);
      slot.release();
    }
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
    listChatSessions,
    listChatMessages,
    deleteChatSession,
    chat,
  };
}

module.exports = {
  createAiController,
  isShoppingPredictionQuestion,
  buildChatFallbackAnswer,
};
