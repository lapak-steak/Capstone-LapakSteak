const { getPool } = require('../../../config/database');
const env = require('../../../config/env');
const {
  addCalendarDays,
  getBatchExpiryInfo,
  witaEndExclusiveIso,
  witaStartOfDayIso,
} = require('../../../utils/expiry');

const AI_HISTORY_ORDER_BY_MAP = Object.freeze({
  'created_at:desc': 'created_at DESC, id DESC',
  'created_at:asc': 'created_at ASC, id ASC',
});

function requirePool() {
  const pool = getPool();
  if (!pool) {
    throw new Error('DATABASE_URL is not configured');
  }
  return pool;
}

function formatHistoryRow(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    request_type: row.request_type,
    source: row.source,
    model_name: row.model_name,
    provider: row.provider,
    prompt_version: row.prompt_version,
    model_version: row.model_version,
    status: row.status,
    guardrail_triggered: Boolean(row.guardrail_triggered),
    is_valid: Boolean(row.is_valid),
    latency_ms: row.latency_ms === null ? null : Number(row.latency_ms),
    input_payload: row.input_payload,
    response_data: row.response_data,
    error_code: row.error_code,
    completed_at: row.completed_at,
    invalidated_at: row.invalidated_at,
    created_at: row.created_at,
  };
}

async function getPredictionIngredientsContext({ targetDate, ingredientIds = null }) {
  const pool = requirePool();
  const hasFilter = Array.isArray(ingredientIds) && ingredientIds.length > 0;
  const historyStartDate = addCalendarDays(targetDate, -56);
  const historyStartIso = witaStartOfDayIso(historyStartDate);
  const historyEndExclusiveIso = witaStartOfDayIso(targetDate);
  const expiringCutoffIso = witaEndExclusiveIso(addCalendarDays(targetDate, 1));

  const ingParams = hasFilter ? [expiringCutoffIso, ingredientIds] : [expiringCutoffIso];
  const ingFilterSql = hasFilter ? 'AND i.id = ANY($2::uuid[])' : '';

  const histParams = hasFilter
    ? [env.businessTimezone, historyStartIso, historyEndExclusiveIso, ingredientIds]
    : [env.businessTimezone, historyStartIso, historyEndExclusiveIso];
  const histFilterSql = hasFilter ? 'AND m.ingredient_id = ANY($4::uuid[])' : '';

  const [ingredientsResult, historyResult] = await Promise.all([
    pool.query(
      `SELECT
         i.id AS ingredient_id,
         i.name,
         i.base_unit,
         i.shelf_life_days,
         i.min_stock_threshold,
         COALESCE(
           SUM(CASE WHEN b.expired_at > NOW() THEN b.remaining_qty ELSE 0 END),
           0
         ) AS current_stock,
         COALESCE(
           SUM(
             CASE
               WHEN b.expired_at > NOW() AND b.expired_at <= $1::timestamptz
               THEN b.remaining_qty
               ELSE 0
             END
           ),
           0
         ) AS expiring_soon_qty
       FROM ingredients i
       LEFT JOIN stock_batches b
         ON b.ingredient_id = i.id AND b.remaining_qty > 0
       WHERE i.is_active = true
         ${ingFilterSql}
       GROUP BY i.id
       ORDER BY i.name ASC`,
      ingParams,
    ),
    pool.query(
      `SELECT
         m.ingredient_id,
         TO_CHAR((m.created_at AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS date,
         COALESCE(SUM(CASE WHEN m.type = 'used' THEN m.qty ELSE 0 END), 0) AS used_qty,
         COALESCE(SUM(CASE WHEN m.type = 'wasted' THEN m.qty ELSE 0 END), 0) AS wasted_qty,
         COALESCE(SUM(CASE WHEN m.type = 'in' THEN m.qty ELSE 0 END), 0) AS in_qty
       FROM stock_mutations m
       WHERE m.created_at >= $2::timestamptz
         AND m.created_at < $3::timestamptz
         ${histFilterSql}
       GROUP BY m.ingredient_id, (m.created_at AT TIME ZONE $1)::date
       ORDER BY date ASC`,
      histParams,
    ),
  ]);

  const historyByIngredient = new Map();
  for (const row of historyResult.rows) {
    if (!historyByIngredient.has(row.ingredient_id)) {
      historyByIngredient.set(row.ingredient_id, []);
    }
    historyByIngredient.get(row.ingredient_id).push({
      date: row.date,
      used_qty: Number(row.used_qty) || 0,
      wasted_qty: Number(row.wasted_qty) || 0,
      in_qty: Number(row.in_qty) || 0,
    });
  }

  return ingredientsResult.rows.map((row) => ({
    ingredient_id: row.ingredient_id,
    name: row.name,
    base_unit: row.base_unit,
    shelf_life_days: Number(row.shelf_life_days),
    min_stock_threshold: Number(row.min_stock_threshold) || 0,
    current_stock: Number(row.current_stock) || 0,
    expiring_soon_qty: Number(row.expiring_soon_qty) || 0,
    daily_history: historyByIngredient.get(row.ingredient_id) || [],
  }));
}

async function getXaiOperationalContext({ currentDateWita, ingredientId = null }) {
  const pool = requirePool();
  const wasteStartIso = witaStartOfDayIso(addCalendarDays(currentDateWita, -6));
  const wasteEndExclusiveIso = witaEndExclusiveIso(currentDateWita);

  const ingParams = ingredientId ? [ingredientId] : [];
  const ingWhere = ingredientId ? 'AND i.id = $1' : '';
  const batchParams = ingredientId ? [ingredientId] : [];
  const batchWhere = ingredientId ? 'AND b.ingredient_id = $1' : '';
  const wasteParams = ingredientId
    ? [wasteStartIso, wasteEndExclusiveIso, ingredientId]
    : [wasteStartIso, wasteEndExclusiveIso];
  const wasteWhere = ingredientId ? 'AND m.ingredient_id = $3' : '';

  const [ingredientsResult, batchesResult, wasteResult] = await Promise.all([
    pool.query(
      `SELECT
         i.id AS ingredient_id,
         i.name,
         i.base_unit,
         i.min_stock_threshold,
         COALESCE(
           SUM(CASE WHEN b.expired_at > NOW() THEN b.remaining_qty ELSE 0 END),
           0
         ) AS current_stock
       FROM ingredients i
       LEFT JOIN stock_batches b
         ON b.ingredient_id = i.id AND b.remaining_qty > 0
       WHERE i.is_active = true
         ${ingWhere}
       GROUP BY i.id
       ORDER BY i.name ASC`,
      ingParams,
    ),
    pool.query(
      `SELECT
         b.id,
         b.ingredient_id,
         i.name AS ingredient_name,
         i.base_unit,
         b.remaining_qty,
         b.received_at,
         b.expired_at,
         NOW() AS server_now
       FROM stock_batches b
       INNER JOIN ingredients i ON i.id = b.ingredient_id
       WHERE i.is_active = true
         AND b.remaining_qty > 0
         ${batchWhere}
       ORDER BY b.expired_at ASC, b.id ASC`,
      batchParams,
    ),
    pool.query(
      `SELECT
         m.ingredient_id,
         i.name AS ingredient_name,
         i.base_unit,
         COALESCE(SUM(m.qty), 0) AS wasted_qty
       FROM stock_mutations m
       INNER JOIN ingredients i ON i.id = m.ingredient_id
       WHERE m.type = 'wasted'
         AND i.is_active = true
         AND m.created_at >= $1::timestamptz
         AND m.created_at < $2::timestamptz
         ${wasteWhere}
       GROUP BY m.ingredient_id, i.name, i.base_unit
       HAVING SUM(m.qty) > 0
       ORDER BY wasted_qty DESC`,
      wasteParams,
    ),
  ]);

  if (ingredientId && ingredientsResult.rows.length === 0) {
    return {
      ingredientExists: false,
      allowedIngredientNames: [],
      low_stock_ingredients: [],
      expiring_batches: [],
      recent_waste_7d: [],
    };
  }

  const allowedIngredientNames = ingredientsResult.rows.map((row) => row.name);
  const lowStockIngredients = ingredientsResult.rows
    .filter((row) => Number(row.current_stock) < Number(row.min_stock_threshold))
    .map((row) => ({
      ingredient_id: row.ingredient_id,
      name: row.name,
      current_stock: Number(row.current_stock) || 0,
      min_stock_threshold: Number(row.min_stock_threshold) || 0,
      base_unit: row.base_unit,
    }));

  const expiringBatches = batchesResult.rows
    .map((row) => {
      const expiryInfo = getBatchExpiryInfo({
        receivedAt: row.received_at,
        expiredAt: row.expired_at,
        now: row.server_now,
      });
      return {
        ingredient_id: row.ingredient_id,
        ingredient_name: row.ingredient_name,
        remaining_qty: Number(row.remaining_qty) || 0,
        base_unit: row.base_unit,
        remaining_days: expiryInfo.remaining_days,
        expiry_status: expiryInfo.expiry_status,
      };
    })
    .filter((item) => item.expiry_status === 'WARNING' || item.expiry_status === 'EXPIRED');

  const recentWaste7d = wasteResult.rows.map((row) => ({
    ingredient_id: row.ingredient_id,
    ingredient_name: row.ingredient_name,
    wasted_qty: Number(row.wasted_qty) || 0,
    base_unit: row.base_unit,
  }));

  return {
    ingredientExists: true,
    allowedIngredientNames,
    low_stock_ingredients: lowStockIngredients,
    expiring_batches: expiringBatches,
    recent_waste_7d: recentWaste7d,
  };
}

async function findValidCache({ requestType, cacheKey }) {
  const pool = requirePool();
  const { rows } = await pool.query(
    `SELECT *
     FROM ai_recommendations_history
     WHERE request_type = $1
       AND is_valid = true
       AND status = 'succeeded'
       AND input_payload->>'cache_key' = $2
     ORDER BY created_at DESC
     LIMIT 1`,
    [requestType, cacheKey],
  );

  return rows[0] ? formatHistoryRow(rows[0]) : null;
}

async function findLatestSucceeded({ requestType, scope = 'all' }) {
  const pool = requirePool();
  const { rows } = await pool.query(
    `SELECT *
     FROM ai_recommendations_history
     WHERE request_type = $1
       AND status = 'succeeded'
       AND input_payload->>'scope' = $2
     ORDER BY created_at DESC
     LIMIT 1`,
    [requestType, scope],
  );

  return rows[0] ? formatHistoryRow(rows[0]) : null;
}

async function saveHistoryRecord({
  userId,
  requestType,
  inputPayload,
  responseData = null,
  source = null,
  modelName = null,
  provider = null,
  promptVersion = null,
  modelVersion = null,
  latencyMs = null,
  guardrailTriggered = false,
  status = 'succeeded',
  errorCode = null,
  isValid = true,
}) {
  const pool = requirePool();
  const isTerminal = status === 'succeeded' || status === 'failed';

  const { rows } = await pool.query(
    `INSERT INTO ai_recommendations_history (
       user_id,
       request_type,
       input_payload,
       response_data,
       source,
       model_name,
       provider,
       prompt_version,
       model_version,
       latency_ms,
       guardrail_triggered,
       status,
       error_code,
       completed_at,
       is_valid
     )
     VALUES (
       $1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, $13,
       CASE WHEN $14::boolean THEN NOW() ELSE NULL END,
       $15
     )
     RETURNING *`,
    [
      userId,
      requestType,
      JSON.stringify(inputPayload || {}),
      responseData === null ? null : JSON.stringify(responseData),
      source,
      modelName,
      provider,
      promptVersion,
      modelVersion,
      latencyMs,
      Boolean(guardrailTriggered),
      status,
      errorCode,
      isTerminal,
      Boolean(isValid),
    ],
  );

  return formatHistoryRow(rows[0]);
}

async function listHistory({
  page = 1,
  limit = 20,
  startDate,
  endDate,
  requestType,
  status,
  sort = 'created_at:desc',
} = {}) {
  const pool = requirePool();
  const conditions = [];
  const params = [];

  if (startDate) {
    params.push(witaStartOfDayIso(startDate));
    conditions.push(`created_at >= $${params.length}::timestamptz`);
  }

  if (endDate) {
    params.push(witaEndExclusiveIso(endDate));
    conditions.push(`created_at < $${params.length}::timestamptz`);
  }

  if (requestType) {
    params.push(requestType);
    conditions.push(`request_type = $${params.length}`);
  }

  if (status) {
    params.push(status);
    conditions.push(`status = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = AI_HISTORY_ORDER_BY_MAP[sort] || AI_HISTORY_ORDER_BY_MAP['created_at:desc'];

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM ai_recommendations_history
     ${whereClause}`,
    params,
  );
  const total = countResult.rows[0]?.total ?? 0;

  const offset = (page - 1) * limit;
  const listParams = [...params, limit, offset];
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const { rows } = await pool.query(
    `SELECT *
     FROM ai_recommendations_history
     ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ${limitParam} OFFSET ${offsetParam}`,
    listParams,
  );

  return {
    items: rows.map(formatHistoryRow),
    total,
  };
}

async function findJobById(jobId) {
  const pool = requirePool();
  const { rows } = await pool.query(
    `SELECT
       id,
       user_id,
       request_type,
       status,
       response_data,
       error_code,
       completed_at,
       created_at
     FROM ai_recommendations_history
     WHERE id = $1
     LIMIT 1`,
    [jobId],
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  const progress =
    row.status === 'succeeded' || row.status === 'failed'
      ? 100
      : row.status === 'processing'
        ? 50
        : 0;

  return {
    job_id: row.id,
    user_id: row.user_id,
    request_type: row.request_type,
    state: row.status,
    progress,
    result: row.status === 'succeeded' ? row.response_data : null,
    error_code: row.error_code,
    completed_at: row.completed_at,
  };
}

module.exports = {
  getPredictionIngredientsContext,
  getXaiOperationalContext,
  findValidCache,
  findLatestSucceeded,
  saveHistoryRecord,
  listHistory,
  findJobById,
};