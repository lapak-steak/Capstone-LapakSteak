const { getPool } = require('../config/database');
const { AuthError, AuthorizationError } = require('../exceptions');
const { verifyAccessToken, toPasswordVersionMs } = require('../utils/jwt');

async function defaultFindUserById(userId) {
  const pool = getPool();
  if (!pool) {
    throw new Error('DATABASE_URL is not configured');
  }

  const { rows } = await pool.query(
    'SELECT id, username, full_name, email, role, is_active, password_changed_at FROM users WHERE id = $1 LIMIT 1',
    [userId],
  );
  return rows[0] || null;
}

function createAuthenticate({
  findUserById = defaultFindUserById,
  verifyToken = verifyAccessToken,
} = {}) {
  return async (req, _res, next) => {
    try {
      const authHeader = req.get('authorization');
      if (!authHeader) {
        throw new AuthError('Token autentikasi diperlukan', { code: 'UNAUTHORIZED' });
      }

      const parts = authHeader.trim().split(/\s+/);
      if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
        throw new AuthError('Format header Authorization harus Bearer <token>', {
          code: 'UNAUTHORIZED',
        });
      }

      const payload = verifyToken(parts[1]);
      const user = await findUserById(payload.sub);

      if (!user) {
        throw new AuthError('Pengguna tidak ditemukan atau sesi tidak valid', {
          code: 'UNAUTHORIZED',
        });
      }

      if (!user.is_active) {
        throw new AuthError('Akun pengguna telah dinonaktifkan', {
          code: 'ACCOUNT_INACTIVE',
        });
      }

      const currentPwdAtMs = toPasswordVersionMs(user.password_changed_at);
      if (payload.pwd_at !== undefined) {
        if (
          typeof payload.pwd_at !== 'number' ||
          !Number.isInteger(payload.pwd_at) ||
          payload.pwd_at < 0 ||
          payload.pwd_at !== currentPwdAtMs
        ) {
          throw new AuthError('Kata sandi telah diperbarui, silakan login kembali', {
            code: 'TOKEN_REVOKED',
          });
        }
      } else if (currentPwdAtMs > 0) {
        // Kompatibilitas token legacy (tanpa klaim pwd_at sebelum PR #32) tanpa celah same-second:
        // tolak bila iat <= detik password_changed_at; token legacy yang terbit >1 detik setelah reset tetap valid.
        const changedAtSec = Math.floor(currentPwdAtMs / 1000);
        if (typeof payload.iat !== 'number' || payload.iat <= changedAtSec) {
          throw new AuthError('Kata sandi telah diperbarui, silakan login kembali', {
            code: 'TOKEN_REVOKED',
          });
        }
      }

      req.user = {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        is_active: user.is_active,
      };

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AuthError('Autentikasi diperlukan', { code: 'UNAUTHORIZED' }));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AuthorizationError('Anda tidak memiliki izin untuk mengakses sumber daya ini', {
          code: 'FORBIDDEN',
        }),
      );
    }

    return next();
  };
}

const authenticate = createAuthenticate();

module.exports = {
  createAuthenticate,
  authenticate,
  authorize,
};