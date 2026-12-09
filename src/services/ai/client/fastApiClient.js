const crypto = require('node:crypto');
const env = require('../../../config/env');
const logger = require('../../../config/logger');

function createCircuitBreaker({
  failureThreshold = env.aiCircuitFailureThreshold,
  openDurationMs = env.aiCircuitOpenSeconds * 1000,
  nowFn = () => Date.now(),
} = {}) {
  let state = 'CLOSED';
  let consecutiveFailures = 0;
  let openedAt = null;

  function canExecute() {
    if (state === 'CLOSED') {
      return true;
    }

    if (state === 'OPEN') {
      if (nowFn() - openedAt >= openDurationMs) {
        state = 'HALF_OPEN';
        return true;
      }
      return false;
    }

    return true;
  }

  function recordSuccess() {
    state = 'CLOSED';
    consecutiveFailures = 0;
    openedAt = null;
  }

  function recordFailure() {
    consecutiveFailures += 1;
    if (state === 'HALF_OPEN' || consecutiveFailures >= failureThreshold) {
      state = 'OPEN';
      openedAt = nowFn();
    }
  }

  function getState() {
    if (state === 'OPEN' && nowFn() - openedAt >= openDurationMs) {
      return 'HALF_OPEN';
    }
    return state;
  }

  function reset() {
    state = 'CLOSED';
    consecutiveFailures = 0;
    openedAt = null;
  }

  return {
    canExecute,
    recordSuccess,
    recordFailure,
    getState,
    reset,
  };
}

function createFastApiClient({
  baseUrl = env.aiServiceUrl,
  apiKey = env.internalApiKey,
  timeoutMs = env.aiTimeoutMs,
  ocrTimeoutMs = 30000,
  healthTimeoutMs = 2000,
  failureThreshold = env.aiCircuitFailureThreshold,
  openDurationMs = env.aiCircuitOpenSeconds * 1000,
  fetchImpl = globalThis.fetch,
  nowFn = () => Date.now(),
} = {}) {
  const breaker = createCircuitBreaker({
    failureThreshold,
    openDurationMs,
    nowFn,
  });

  function normalizedBaseUrl() {
    return String(baseUrl || '').trim().replace(/\/+$/, '');
  }

  async function postJson(endpointPath, payload, { requestId, customTimeoutMs } = {}) {
    const cleanBase = normalizedBaseUrl();
    if (!cleanBase) {
      return {
        ok: false,
        reason: 'AI_NOT_CONFIGURED',
        latencyMs: 0,
      };
    }

    if (!breaker.canExecute()) {
      return {
        ok: false,
        reason: 'CIRCUIT_OPEN',
        latencyMs: 0,
      };
    }

    const correlationId = requestId || crypto.randomUUID();
    const targetUrl = `${cleanBase}${endpointPath}`;
    const startedAt = nowFn();
    const effectiveTimeoutMs = customTimeoutMs || timeoutMs;

    try {
      const response = await fetchImpl(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Api-Key': apiKey || '',
          'X-Request-Id': correlationId,
          'X-Correlation-Id': correlationId,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(effectiveTimeoutMs),
      });

      const latencyMs = Math.max(0, nowFn() - startedAt);
      const rawText = await response.text();
      let parsedBody = null;
      if (rawText) {
        try {
          parsedBody = JSON.parse(rawText);
        } catch {
          parsedBody = null;
        }
      }

      if (response.ok && parsedBody && typeof parsedBody === 'object') {
        breaker.recordSuccess();
        return {
          ok: true,
          data: parsedBody,
          latencyMs,
        };
      }

      if (response.status === 422 || response.status === 400) {
        return {
          ok: false,
          statusCode: response.status,
          reason: parsedBody?.code || 'AI_INVALID_PAYLOAD',
          message: parsedBody?.message || 'Input tidak dapat diproses oleh layanan AI',
          latencyMs,
        };
      }

      breaker.recordFailure();
      logger.warn(
        {
          endpointPath,
          statusCode: response.status,
          circuitState: breaker.getState(),
          requestId: correlationId,
        },
        'FastAPI upstream returned non-OK response',
      );

      return {
        ok: false,
        statusCode: response.status,
        reason:
          response.status === 429
            ? 'UPSTREAM_RATE_LIMIT'
            : response.status === 401 || response.status === 403
              ? 'INVALID_INTERNAL_KEY'
              : parsedBody?.code || 'AI_UNAVAILABLE',
        latencyMs,
      };
    } catch (err) {
      const latencyMs = Math.max(0, nowFn() - startedAt);
      breaker.recordFailure();
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';

      logger.warn(
        {
          endpointPath,
          reason: isTimeout ? 'AI_TIMEOUT' : 'AI_CONNECTION_ERROR',
          circuitState: breaker.getState(),
          requestId: correlationId,
        },
        'FastAPI request failed; falling back',
      );

      return {
        ok: false,
        reason: isTimeout ? 'AI_TIMEOUT' : 'AI_CONNECTION_ERROR',
        latencyMs,
      };
    }
  }

  async function predict({ payload, requestId } = {}) {
    return postJson('/internal/v1/predict', payload, { requestId });
  }

  async function xaiRecap({ payload, requestId } = {}) {
    return postJson('/internal/v1/xai-recap', payload, { requestId });
  }

  async function xaiFinance({ payload, requestId } = {}) {
    return postJson('/internal/v1/xai/finance', payload, { requestId });
  }

  async function extractOcr({ payload, requestId } = {}) {
    return postJson('/internal/v1/ocr', payload, {
      requestId,
      customTimeoutMs: ocrTimeoutMs,
    });
  }

  async function checkHealth() {
    const cleanBase = normalizedBaseUrl();
    if (!cleanBase) {
      return { status: 'skipped' };
    }

    try {
      const response = await fetchImpl(`${cleanBase}/internal/v1/health`, {
        method: 'GET',
        headers: {
          'X-Internal-Api-Key': apiKey || '',
        },
        signal: AbortSignal.timeout(healthTimeoutMs),
      });
      return response.ok ? { status: 'up' } : { status: 'down' };
    } catch {
      return { status: 'down' };
    }
  }

  return {
    predict,
    xaiRecap,
    xaiFinance,
    extractOcr,
    checkHealth,
    getCircuitState: breaker.getState,
    resetCircuit: breaker.reset,
  };
}

const defaultFastApiClient = createFastApiClient();

module.exports = {
  createCircuitBreaker,
  createFastApiClient,
  defaultFastApiClient,
};
