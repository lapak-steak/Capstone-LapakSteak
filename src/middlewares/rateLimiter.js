const { rateLimit } = require('express-rate-limit');
const { TooManyRequestsError } = require('../exceptions');

function createLoginRateLimiter({
  windowMs = 15 * 60 * 1000,
  limit = 10,
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (req, res, next, options) => {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(
          req.rateLimit?.resetTime
            ? (req.rateLimit.resetTime.getTime() - Date.now()) / 1000
            : options.windowMs / 1000,
        ),
      );

      if (!res.getHeader('Retry-After')) {
        res.setHeader('Retry-After', String(retryAfterSeconds));
      }

      next(
        new TooManyRequestsError(
          'Terlalu banyak percobaan login gagal, silakan coba lagi nanti',
        ),
      );
    },
  });
}

module.exports = {
  createLoginRateLimiter,
};