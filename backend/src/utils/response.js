function sendSuccess(res, { statusCode = 200, message = 'OK', data = null, meta = null } = {}) {
  const payload = {
    status: 'success',
    message,
    data,
  };

  if (meta !== null) {
    payload.meta = meta;
  }

  return res.status(statusCode).json(payload);
}

function sendFail(res, { statusCode = 400, code = 'CLIENT_ERROR', message = 'Bad Request', errors = null } = {}) {
  const payload = {
    status: 'fail',
    code,
    message,
  };

  if (errors !== null) {
    payload.errors = errors;
  }

  return res.status(statusCode).json(payload);
}

function sendError(res, { statusCode = 500, code = 'INTERNAL_ERROR', message = 'Internal Server Error' } = {}) {
  return res.status(statusCode).json({
    status: 'error',
    code,
    message,
  });
}

module.exports = {
  sendSuccess,
  sendFail,
  sendError,
};