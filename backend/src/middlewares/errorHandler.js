const logger = require('../config/logger');
const { ClientError, NotFoundError } = require('../exceptions');
const { sendFail, sendError } = require('../utils/response');

function notFoundHandler(req, _res, next) {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
}

function errorHandler(err, req, res, _next) {
  if (err && err.type === 'entity.too.large') {
    return sendFail(res, {
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds maximum allowed size',
    });
  }

  if (err && err.type === 'entity.parse.failed') {
    return sendFail(res, {
      statusCode: 400,
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body',
    });
  }

  if (err instanceof ClientError) {
    return sendFail(res, {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      errors: err.errors,
    });
  }

  logger.error(
    {
      err,
      requestId: req.requestId,
      method: req.method,
      url: req.originalUrl,
    },
    'Unhandled server error',
  );

  return sendError(res);
}

module.exports = {
  notFoundHandler,
  errorHandler,
};