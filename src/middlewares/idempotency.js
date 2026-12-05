const crypto = require('node:crypto');
const { getPool } = require('../config/database');
const logger = require('../config/logger');
const { AuthError, ConflictError, InvariantError } = require('../exceptions');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function canonicalizeValue(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value !== null && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        sorted[key] = canonicalizeValue(value[key]);
      }
    }
    return sorted;
  }
  return value;
}

function hashRequestBody(body) {
  const normalized = canonicalizeValue(body === undefined ? null : body);
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

function normalizeEndpoint(req) {
  const fullPath = `${req.baseUrl || ''}${req.path || ''}`.replace(/\/+$/, '') || '/';
  return `${req.method.toUpperCase()} ${fullPath}`;
}

function createPostgresIdempotencyStore() {
  function requirePool() {
    const pool = getPool();
    if (!pool) {
      throw new Error('DATABASE_URL is not configured');
    }
    return pool;
  }

  return {
    async claim({ userId, key, endpoint, requestHash }) {
      const pool = requirePool();

      await pool.query(
        'DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2 AND expires_at <= NOW()',
        [userId, key],
      );

      const inserted = await pool.query(
        `INSERT INTO idempotency_keys (user_id, key, endpoint, request_hash, status, expires_at)
         VALUES ($1, $2, $3, $4, 'processing', NOW() + INTERVAL '24 hours')
         ON CONFLICT (user_id, key) DO NOTHING
         RETURNING status`,
        [userId, key, endpoint, requestHash],
      );

      if (inserted.rows.length > 0) {
        return { claimed: true, existing: null };
      }

      const existing = await pool.query(
        `SELECT endpoint, request_hash, status, response_status, response_body
         FROM idempotency_keys
         WHERE user_id = $1 AND key = $2
         LIMIT 1`,
        [userId, key],
      );

      return { claimed: false, existing: existing.rows[0] || null };
    },

    async complete({ userId, key, responseStatus, responseBody }) {
      const pool = requirePool();
      await pool.query(
        `UPDATE idempotency_keys
         SET status = 'completed',
             response_status = $3,
             response_body = $4::jsonb
         WHERE user_id = $1 AND key = $2`,
        [userId, key, responseStatus, JSON.stringify(responseBody)],
      );
    },

    async release({ userId, key }) {
      const pool = requirePool();
      await pool.query(
        `DELETE FROM idempotency_keys
         WHERE user_id = $1 AND key = $2 AND status = 'processing'`,
        [userId, key],
      );
    },
  };
}

function createIdempotencyMiddleware({
  store = createPostgresIdempotencyStore(),
  required = true,
} = {}) {
  return async (req, res, next) => {
    try {
      const rawKey = req.get('idempotency-key');
      if (!rawKey) {
        if (!required) {
          return next();
        }
        throw new InvariantError('Header Idempotency-Key (UUID) wajib disertakan', {
          code: 'INVALID_IDEMPOTENCY_KEY',
          errors: [{ field: 'Idempotency-Key', message: 'Header Idempotency-Key wajib diisi' }],
        });
      }

      const key = rawKey.trim();
      if (!UUID_REGEX.test(key)) {
        throw new InvariantError('Header Idempotency-Key harus berupa UUID yang valid', {
          code: 'INVALID_IDEMPOTENCY_KEY',
          errors: [
            { field: 'Idempotency-Key', message: 'Idempotency-Key harus berformat UUID valid' },
          ],
        });
      }

      if (!req.user?.id) {
        throw new AuthError('Autentikasi diperlukan sebelum validasi idempotency', {
          code: 'UNAUTHORIZED',
        });
      }

      const userId = req.user.id;
      const endpoint = normalizeEndpoint(req);
      const requestHash = hashRequestBody(req.body);

      const { claimed, existing } = await store.claim({
        userId,
        key,
        endpoint,
        requestHash,
      });

      if (!claimed) {
        if (!existing) {
          throw new ConflictError('Permintaan dengan Idempotency-Key ini sedang diproses', {
            code: 'IDEMPOTENCY_IN_PROGRESS',
          });
        }

        if (existing.endpoint !== endpoint || existing.request_hash !== requestHash) {
          throw new ConflictError(
            'Idempotency-Key sudah digunakan untuk payload atau endpoint yang berbeda',
            { code: 'IDEMPOTENCY_PAYLOAD_MISMATCH' },
          );
        }

        if (existing.status === 'processing') {
          throw new ConflictError('Permintaan dengan Idempotency-Key ini masih sedang diproses', {
            code: 'IDEMPOTENCY_IN_PROGRESS',
          });
        }

        res.setHeader('Idempotency-Replayed', 'true');
        return res.status(existing.response_status || 200).json(existing.response_body);
      }

      let finalized = false;
      const originalJson = res.json.bind(res);

      res.json = (body) => {
        if (finalized) {
          return originalJson(body);
        }
        finalized = true;

        const statusCode = res.statusCode || 200;
        const persistPromise =
          statusCode >= 200 && statusCode < 300
            ? store.complete({
                userId,
                key,
                responseStatus: statusCode,
                responseBody: body,
              })
            : store.release({ userId, key });

        Promise.resolve(persistPromise)
          .catch((err) => {
            logger.warn({ err, endpoint }, 'Failed to finalize idempotency record');
          })
          .finally(() => {
            originalJson(body);
          });

        return res;
      };

      res.on('close', () => {
        if (!finalized && !res.writableEnded) {
          finalized = true;
          Promise.resolve(store.release({ userId, key })).catch((err) => {
            logger.warn({ err, endpoint }, 'Failed to release aborted idempotency record');
          });
        }
      });

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

const requireIdempotencyKey = createIdempotencyMiddleware();

module.exports = {
  hashRequestBody,
  createPostgresIdempotencyStore,
  createIdempotencyMiddleware,
  requireIdempotencyKey,
};