const crypto = require('node:crypto');
const logger = require('../config/logger');

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

function resolveRequestId(rawHeader) {
  if (typeof rawHeader === 'string' && REQUEST_ID_PATTERN.test(rawHeader)) {
    return rawHeader;
  }
  return crypto.randomUUID();
}

function requestLogger(req, res, next) {
  const requestId = resolveRequestId(req.headers['x-request-id']);
  const startedAt = process.hrtime.bigint();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const latencyMs = Math.round(durationMs * 100) / 100;

    const logPayload = {
      requestId,
      method: req.method,
      url: req.originalUrl,
      statusCode: res.statusCode,
      latency_ms: latencyMs,
    };

    if (res.statusCode >= 500) {
      logger.error(logPayload, 'HTTP request failed');
    } else if (res.statusCode >= 400) {
      logger.warn(logPayload, 'HTTP client error');
    } else {
      logger.info(logPayload, 'HTTP request completed');
    }
  });

  next();
}

module.exports = requestLogger;