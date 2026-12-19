class ClientError extends Error {
  constructor(message, { statusCode = 400, code = 'CLIENT_ERROR', errors = null } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.errors = errors;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

class InvariantError extends ClientError {
  constructor(message, { code = 'VALIDATION_ERROR', errors = null } = {}) {
    super(message, { statusCode: 400, code, errors });
  }
}

class AuthError extends ClientError {
  constructor(message = 'Authentication required', { code = 'UNAUTHORIZED' } = {}) {
    super(message, { statusCode: 401, code });
  }
}

class AuthorizationError extends ClientError {
  constructor(message = 'Forbidden', { code = 'FORBIDDEN' } = {}) {
    super(message, { statusCode: 403, code });
  }
}

class NotFoundError extends ClientError {
  constructor(message = 'Resource not found', { code = 'NOT_FOUND' } = {}) {
    super(message, { statusCode: 404, code });
  }
}

class ConflictError extends ClientError {
  constructor(message = 'Resource conflict', { code = 'CONFLICT' } = {}) {
    super(message, { statusCode: 409, code });
  }
}

class UnprocessableEntityError extends ClientError {
  constructor(message = 'Unprocessable entity', { code = 'UNPROCESSABLE_ENTITY', errors = null } = {}) {
    super(message, { statusCode: 422, code, errors });
  }
}

class TooManyRequestsError extends ClientError {
  constructor(message = 'Too many requests', { code = 'TOO_MANY_REQUESTS' } = {}) {
    super(message, { statusCode: 429, code });
  }
}

module.exports = {
  ClientError,
  InvariantError,
  AuthError,
  AuthorizationError,
  NotFoundError,
  ConflictError,
  UnprocessableEntityError,
  TooManyRequestsError,
};