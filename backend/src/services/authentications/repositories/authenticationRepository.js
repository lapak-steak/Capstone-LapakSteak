const { getPool } = require('../../../config/database');

function requirePool() {
  const pool = getPool();
  if (!pool) {
    throw new Error('DATABASE_URL is not configured');
  }
  return pool;
}

async function findUserByUsername(username) {
  const pool = requirePool();
  const { rows } = await pool.query(
    `SELECT id, username, email, full_name, role, is_active, password_hash, password_changed_at, created_at
     FROM users
     WHERE LOWER(username) = LOWER($1)
     LIMIT 1`,
    [username],
  );
  return rows[0] || null;
}

async function createRefreshToken({ userId, tokenHash, familyId, expiresAt }) {
  const pool = requirePool();
  const { rows } = await pool.query(
    `INSERT INTO authentications (user_id, token_hash, family_id, expires_at)
     VALUES ($1, $2, $3, $4)
     RETURNING id, user_id, family_id, expires_at, created_at`,
    [userId, tokenHash, familyId, expiresAt],
  );
  return rows[0];
}

async function rotateRefreshToken({ currentTokenHash, newTokenHash, newExpiresAt }) {
  const pool = requirePool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `SELECT a.id,
              a.user_id,
              a.family_id,
              a.expires_at,
              a.revoked_at,
              u.username,
              u.role,
              u.is_active,
              u.password_changed_at
       FROM authentications a
       JOIN users u ON u.id = a.user_id
       WHERE a.token_hash = $1
       FOR UPDATE OF a`,
      [currentTokenHash],
    );

    const record = rows[0];
    if (!record) {
      await client.query('ROLLBACK');
      return { status: 'not_found' };
    }

    if (record.revoked_at !== null) {
      await client.query(
        `UPDATE authentications
         SET revoked_at = NOW()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [record.family_id],
      );
      await client.query('COMMIT');
      return {
        status: 'reused',
        userId: record.user_id,
        familyId: record.family_id,
      };
    }

    if (new Date(record.expires_at).getTime() <= Date.now()) {
      await client.query(
        `UPDATE authentications
         SET revoked_at = NOW()
         WHERE id = $1 AND revoked_at IS NULL`,
        [record.id],
      );
      await client.query('COMMIT');
      return { status: 'expired' };
    }

    if (!record.is_active) {
      await client.query(
        `UPDATE authentications
         SET revoked_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [record.user_id],
      );
      await client.query('COMMIT');
      return { status: 'inactive' };
    }

    await client.query(
      `UPDATE authentications
       SET revoked_at = NOW()
       WHERE id = $1`,
      [record.id],
    );

    await client.query(
      `INSERT INTO authentications (user_id, token_hash, family_id, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [record.user_id, newTokenHash, record.family_id, newExpiresAt],
    );

    await client.query('COMMIT');

    return {
      status: 'rotated',
      user: {
        id: record.user_id,
        username: record.username,
        role: record.role,
        password_changed_at: record.password_changed_at,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function revokeByTokenHash(tokenHash) {
  const pool = requirePool();
  const result = await pool.query(
    `UPDATE authentications
     SET revoked_at = NOW()
     WHERE token_hash = $1 AND revoked_at IS NULL`,
    [tokenHash],
  );
  return result.rowCount > 0;
}

async function revokeAllByUserId(userId, dbClient = null) {
  const executor = dbClient || requirePool();
  const result = await executor.query(
    `UPDATE authentications
     SET revoked_at = NOW()
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
  return result.rowCount;
}

module.exports = {
  findUserByUsername,
  createRefreshToken,
  rotateRefreshToken,
  revokeByTokenHash,
  revokeAllByUserId,
};