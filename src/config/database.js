const { Pool } = require('pg');
const env = require('./env');
const logger = require('./logger');

let pool = null;

function shouldUseSsl(connectionString) {
  if (!connectionString) return false;
  if (connectionString.includes('sslmode=disable')) return false;
  const isLocal =
    connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  return !isLocal;
}

function getPool() {
  if (!env.databaseUrl) {
    return null;
  }

  if (!pool) {
    pool = new Pool({
      connectionString: env.databaseUrl,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      ssl: shouldUseSsl(env.databaseUrl) ? { rejectUnauthorized: false } : false,
    });

    pool.on('error', (err) => {
      logger.error({ err }, 'Unexpected PostgreSQL pool error');
    });
  }

  return pool;
}

async function checkDatabaseHealth() {
  const activePool = getPool();
  if (!activePool) {
    return { status: 'down', reason: 'DATABASE_URL not configured' };
  }

  try {
    await activePool.query('SELECT 1');
    return { status: 'up' };
  } catch (err) {
    logger.warn({ err }, 'Database readiness check failed');
    return { status: 'down', reason: 'Database connection failed' };
  }
}

async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = {
  getPool,
  checkDatabaseHealth,
  closeDatabase,
};