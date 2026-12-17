const env = require('../config/env');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WARNING_URGENT_DAYS = 1;
const WARNING_REMAINING_DAYS = 2;
const WARNING_ELAPSED_RATIO = 0.7;

const EXPIRY_STATUS = Object.freeze({
  SAFE: 'SAFE',
  WARNING: 'WARNING',
  EXPIRED: 'EXPIRED',
});

function toDate(value, fieldName = 'date') {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid ${fieldName} value`);
  }
  return date;
}

function getWitaDateString(date = new Date()) {
  const validDate = toDate(date, 'date');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: env.businessTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(validDate);

  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function addCalendarDays(dateString, days) {
  const [year, month, day] = dateString.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const y = String(utc.getUTCFullYear()).padStart(4, '0');
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function witaStartOfDayIso(dateString) {
  return `${dateString}T00:00:00+08:00`;
}

function witaEndExclusiveIso(dateString) {
  return `${addCalendarDays(dateString, 1)}T00:00:00+08:00`;
}

function computeExpiredAt(receivedAt, shelfLifeDays) {
  const receivedDate = toDate(receivedAt, 'receivedAt');
  const days = Number(shelfLifeDays);
  if (!Number.isInteger(days) || days <= 0) {
    throw new Error('shelfLifeDays must be a positive integer');
  }
  return new Date(receivedDate.getTime() + days * MS_PER_DAY);
}

function getBatchExpiryInfo({ receivedAt, expiredAt, now = new Date() }) {
  const nowMs = toDate(now, 'now').getTime();
  const receivedMs = toDate(receivedAt, 'receivedAt').getTime();
  const expiredMs = toDate(expiredAt, 'expiredAt').getTime();
  const remainingMs = expiredMs - nowMs;

  if (remainingMs <= 0) {
    return {
      expiry_status: EXPIRY_STATUS.EXPIRED,
      remaining_days: Math.min(0, Math.floor(remainingMs / MS_PER_DAY)),
    };
  }

  const totalMs = Math.max(1, expiredMs - receivedMs);
  const elapsedMs = Math.max(0, nowMs - receivedMs);
  const remainingDays = Math.ceil(remainingMs / MS_PER_DAY);

  const urgentExpiryLimitMs = WARNING_URGENT_DAYS * MS_PER_DAY;
  const nearExpiryLimitMs = WARNING_REMAINING_DAYS * MS_PER_DAY;
  const isUrgentExpiry = remainingMs <= urgentExpiryLimitMs;
  const isNearExpiry = totalMs > nearExpiryLimitMs && remainingMs <= nearExpiryLimitMs;
  const isPastElapsedThreshold = elapsedMs / totalMs >= WARNING_ELAPSED_RATIO;

  return {
    expiry_status:
      isUrgentExpiry || isNearExpiry || isPastElapsedThreshold
        ? EXPIRY_STATUS.WARNING
        : EXPIRY_STATUS.SAFE,
    remaining_days: remainingDays,
  };
}

function buildWarningConditionSql(alias = '') {
  const prefix = alias ? `${alias}.` : '';
  return `(
    (${prefix}expired_at - NOW()) <= INTERVAL '${WARNING_URGENT_DAYS} day'
    OR (
      (${prefix}expired_at - ${prefix}received_at) > INTERVAL '${WARNING_REMAINING_DAYS} days'
      AND (${prefix}expired_at - NOW()) <= INTERVAL '${WARNING_REMAINING_DAYS} days'
    )
    OR (
      GREATEST(0, EXTRACT(EPOCH FROM (NOW() - ${prefix}received_at)))
      / GREATEST(1, EXTRACT(EPOCH FROM (${prefix}expired_at - ${prefix}received_at)))
    ) >= ${WARNING_ELAPSED_RATIO}
  )`;
}

module.exports = {
  MS_PER_DAY,
  WARNING_URGENT_DAYS,
  EXPIRY_STATUS,
  getWitaDateString,
  addCalendarDays,
  witaStartOfDayIso,
  witaEndExclusiveIso,
  computeExpiredAt,
  getBatchExpiryInfo,
  buildWarningConditionSql,
};