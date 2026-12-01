const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const logger = require('../../../config/logger');
const { AuthError } = require('../../../exceptions');
const { sendSuccess } = require('../../../utils/response');
const {
  signAccessToken,
  generateRefreshToken,
  hashRefreshToken,
  getRefreshTokenExpiresAt,
} = require('../../../utils/jwt');
const authenticationRepository = require('../repositories/authenticationRepository');

// Valid bcrypt (cost 10) dummy hash untuk menyamakan waktu komputasi saat username tidak ditemukan
const DUMMY_PASSWORD_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8l1u4M5Y7F8nG2rQ7B2V8q5M3k0l1e';

function toUserProfile(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    full_name: user.full_name,
    role: user.role,
    is_active: user.is_active,
    created_at: user.created_at,
  };
}

function createAuthenticationController({ repository = authenticationRepository } = {}) {
  async function login(req, res) {
    const { username, password } = req.body;

    const user = await repository.findUserByUsername(username);
    const passwordHash = user ? user.password_hash : DUMMY_PASSWORD_HASH;
    const isPasswordValid = await bcrypt.compare(password, passwordHash);

    if (!user || !isPasswordValid) {
      throw new AuthError('Username atau kata sandi salah', {
        code: 'INVALID_CREDENTIALS',
      });
    }

    if (!user.is_active) {
      throw new AuthError('Akun pengguna telah dinonaktifkan', {
        code: 'ACCOUNT_INACTIVE',
      });
    }

    const { token: accessToken, expiresInSeconds } = signAccessToken(user);
    const refreshToken = generateRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);
    const familyId = crypto.randomUUID();
    const expiresAt = getRefreshTokenExpiresAt();

    await repository.createRefreshToken({
      userId: user.id,
      tokenHash,
      familyId,
      expiresAt,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Login berhasil',
      data: {
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in_seconds: expiresInSeconds,
        user: toUserProfile(user),
      },
    });
  }

  async function refresh(req, res) {
    const { refresh_token: currentRefreshToken } = req.body;

    const currentTokenHash = hashRefreshToken(currentRefreshToken);
    const newRefreshToken = generateRefreshToken();
    const newTokenHash = hashRefreshToken(newRefreshToken);
    const newExpiresAt = getRefreshTokenExpiresAt();

    const result = await repository.rotateRefreshToken({
      currentTokenHash,
      newTokenHash,
      newExpiresAt,
    });

    if (result.status === 'reused') {
      logger.warn(
        {
          requestId: req.requestId,
          userId: result.userId,
          familyId: result.familyId,
        },
        'Refresh token reuse detected; revoked entire token family',
      );
      throw new AuthError(
        'Refresh token telah digunakan ulang; seluruh sesi dicabut, silakan login kembali',
        { code: 'REFRESH_TOKEN_REUSED' },
      );
    }

    if (result.status === 'expired') {
      throw new AuthError('Refresh token telah kedaluwarsa, silakan login kembali', {
        code: 'REFRESH_TOKEN_EXPIRED',
      });
    }

    if (result.status === 'inactive') {
      throw new AuthError('Akun pengguna telah dinonaktifkan', {
        code: 'ACCOUNT_INACTIVE',
      });
    }

    if (result.status !== 'rotated') {
      throw new AuthError('Refresh token tidak valid', {
        code: 'INVALID_REFRESH_TOKEN',
      });
    }

    const { token: accessToken, expiresInSeconds } = signAccessToken(result.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Token berhasil diperbarui',
      data: {
        access_token: accessToken,
        refresh_token: newRefreshToken,
        expires_in_seconds: expiresInSeconds,
      },
    });
  }

  async function logout(req, res) {
    const { refresh_token: rawRefreshToken } = req.body;
    const tokenHash = hashRefreshToken(rawRefreshToken);

    await repository.revokeByTokenHash(tokenHash);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Logout berhasil',
      data: null,
    });
  }

  return {
    login,
    refresh,
    logout,
  };
}

module.exports = {
  createAuthenticationController,
  toUserProfile,
};