const { getPool } = require('../../../config/database');
const env = require('../../../config/env');
const { formatMoney } = require('../../../utils/units');
const { witaEndExclusiveIso, witaStartOfDayIso } = require('../../../utils/expiry');

const FINANCE_ORDER_BY_MAP = Object.freeze({
  'recorded_at:desc': 'recorded_at DESC, id DESC',
  'recorded_at:asc': 'recorded_at ASC, id ASC',
  'amount:desc': 'amount DESC, recorded_at DESC, id DESC',
  'amount:asc': 'amount ASC, recorded_at DESC, id DESC',
});

function requirePool() {
  const pool = getPool();
  if (!pool) {
    throw new Error('DATABASE_URL is not configured');
  }
  return pool;
}

function formatFinanceRow(row) {
  return {
    id: row.id,
    type: row.type,
    category: row.category,
    amount: formatMoney(row.amount),
    description: row.description,
    payment_method: row.payment_method,
    counterparty: row.counterparty,
    source: row.source,
    reference_type: row.reference_type,
    reference_id: row.reference_id,
    recorded_at: row.recorded_at,
    created_by: row.created_by,
    created_at: row.created_at,
  };
}

async function findAll({
  page = 1,
  limit = 20,
  startDate,
  endDate,
  type,
  category,
  source,
  sort = 'recorded_at:desc',
} = {}) {
  const pool = requirePool();
  const conditions = [];
  const params = [];

  if (startDate) {
    params.push(witaStartOfDayIso(startDate));
    conditions.push(`recorded_at >= $${params.length}::timestamptz`);
  }

  if (endDate) {
    params.push(witaEndExclusiveIso(endDate));
    conditions.push(`recorded_at < $${params.length}::timestamptz`);
  }

  if (type) {
    params.push(type);
    conditions.push(`type = $${params.length}`);
  }

  if (category) {
    params.push(category);
    conditions.push(`LOWER(category) = LOWER($${params.length})`);
  }

  if (source) {
    params.push(source);
    conditions.push(`source = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = FINANCE_ORDER_BY_MAP[sort] || FINANCE_ORDER_BY_MAP['recorded_at:desc'];

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM financial_records
     ${whereClause}`,
    params,
  );
  const total = countResult.rows[0]?.total ?? 0;

  const offset = (page - 1) * limit;
  const listParams = [...params, limit, offset];
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const { rows } = await pool.query(
    `SELECT
       id, type, category, amount, description, payment_method, counterparty,
       source, reference_type, reference_id, recorded_at, created_by, created_at
     FROM financial_records
     ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ${limitParam} OFFSET ${offsetParam}`,
    listParams,
  );

  return {
    records: rows.map(formatFinanceRow),
    total,
  };
}

async function createRecord({
  type,
  category,
  amount,
  description,
  paymentMethod = null,
  counterparty = null,
  recordedAt,
  userId,
}) {
  const pool = requirePool();
  const client = await pool.connect();
  const effectiveRecordedAt = recordedAt ? new Date(recordedAt) : new Date();

  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO financial_records (
         type, category, amount, description, payment_method, counterparty,
         source, recorded_at, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'manual', $7, $8)
       RETURNING
         id, type, category, amount, description, payment_method, counterparty,
         source, reference_type, reference_id, recorded_at, created_by, created_at`,
      [
        type,
        category,
        formatMoney(amount),
        description,
        paymentMethod,
        counterparty,
        effectiveRecordedAt.toISOString(),
        userId,
      ],
    );

    await client.query(
      `UPDATE ai_recommendations_history
       SET is_valid = false,
           invalidated_at = NOW()
       WHERE is_valid = true
         AND request_type IN ('xai_finance', 'xai_timeseries')`,
    );

    await client.query('COMMIT');
    return formatFinanceRow(rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function getSummary({ startDate, endDate } = {}) {
  const pool = requirePool();
  const conditions = [];
  const params = [];

  if (startDate) {
    params.push(witaStartOfDayIso(startDate));
    conditions.push(`recorded_at >= $${params.length}::timestamptz`);
  }

  if (endDate) {
    params.push(witaEndExclusiveIso(endDate));
    conditions.push(`recorded_at < $${params.length}::timestamptz`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await pool.query(
    `SELECT
       COALESCE(SUM(amount) FILTER (WHERE type = 'income'), 0) AS total_income,
       COALESCE(SUM(amount) FILTER (WHERE type = 'expense'), 0) AS total_expense,
       COALESCE(SUM(amount) FILTER (WHERE type = 'income'), 0)
         - COALESCE(SUM(amount) FILTER (WHERE type = 'expense'), 0) AS net_balance
     FROM financial_records
     ${whereClause}`,
    params,
  );

  const row = rows[0] || {};
  return {
    timezone: env.businessTimezone,
    total_income: formatMoney(row.total_income ?? '0'),
    total_expense: formatMoney(row.total_expense ?? '0'),
    net_balance: formatMoney(row.net_balance ?? '0'),
  };
}

module.exports = {
  findAll,
  createRecord,
  getSummary,
};
