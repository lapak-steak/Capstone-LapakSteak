process.env.LOG_LEVEL = 'silent';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-minimum-32-characters-long-123456';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-minimum-32-characters-long-123456';

const crypto = require('node:crypto');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../src/app');
const { createAuthenticate } = require('../src/middlewares/auth');
const { createAiRateLimiter } = require('../src/middlewares/rateLimiter');
const { signAccessToken } = require('../src/utils/jwt');
const { createFastApiClient } = require('../src/services/ai/client/fastApiClient');
const {
  buildStatisticalPredictions,
  buildStatisticalXaiRecap,
  evaluateXaiGuardrail,
} = require('../src/utils/statisticalFallback');

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const STAFF_ID = '22222222-2222-4222-8222-222222222222';
const KENTANG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const BUNCIS_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

function createFakeAiRepository({ nowFn }) {
  const history = [];
  const ingredients = [
    {
      ingredient_id: KENTANG_ID,
      name: 'Kentang Kupas',
      base_unit: 'kg',
      shelf_life_days: 7,
      min_stock_threshold: 3,
      current_stock: 2,
      expiring_soon_qty: 0.5,
      daily_history: [
        { date: '2026-11-30', used_qty: 4, wasted_qty: 0, in_qty: 10 },
        { date: '2026-11-23', used_qty: 5, wasted_qty: 0, in_qty: 0 },
      ],
    },
    {
      ingredient_id: BUNCIS_ID,
      name: 'Buncis Segar',
      base_unit: 'kg',
      shelf_life_days: 4,
      min_stock_threshold: 2,
      current_stock: 1,
      expiring_soon_qty: 0.5,
      daily_history: [
        { date: '2026-11-30', used_qty: 2, wasted_qty: 0.2, in_qty: 5 },
      ],
    },
  ];

  return {
    history,
    async getPredictionIngredientsContext({ ingredientIds = null } = {}) {
      if (Array.isArray(ingredientIds) && ingredientIds.length > 0) {
        return ingredients.filter((item) => ingredientIds.includes(item.ingredient_id));
      }
      return ingredients;
    },
    async getXaiOperationalContext({ ingredientId = null } = {}) {
      const targetList = ingredientId
        ? ingredients.filter((item) => item.ingredient_id === ingredientId)
        : ingredients;

      if (ingredientId && targetList.length === 0) {
        return {
          ingredientExists: false,
          allowedIngredientNames: [],
          low_stock_ingredients: [],
          expiring_batches: [],
          recent_waste_7d: [],
        };
      }

      return {
        ingredientExists: true,
        allowedIngredientNames: targetList.map((item) => item.name),
        low_stock_ingredients: targetList
          .filter((item) => item.current_stock < item.min_stock_threshold)
          .map((item) => ({
            ingredient_id: item.ingredient_id,
            name: item.name,
            current_stock: item.current_stock,
            min_stock_threshold: item.min_stock_threshold,
            base_unit: item.base_unit,
          })),
        expiring_batches: [
          {
            ingredient_id: BUNCIS_ID,
            ingredient_name: 'Buncis Segar',
            remaining_qty: 0.5,
            base_unit: 'kg',
            remaining_days: 1,
            expiry_status: 'WARNING',
          },
        ],
        recent_waste_7d: [
          {
            ingredient_id: BUNCIS_ID,
            ingredient_name: 'Buncis Segar',
            wasted_qty: 0.2,
            base_unit: 'kg',
          },
        ],
      };
    },
    async findValidCache({ requestType, cacheKey }) {
      const matches = history.filter(
        (row) =>
          row.request_type === requestType &&
          row.is_valid === true &&
          row.status === 'succeeded' &&
          row.input_payload?.cache_key === cacheKey,
      );
      return matches.length > 0 ? matches[matches.length - 1] : null;
    },
    async findLatestSucceeded({ requestType, scope = 'all' }) {
      const matches = history.filter(
        (row) =>
          row.request_type === requestType &&
          row.status === 'succeeded' &&
          row.input_payload?.scope === scope,
      );
      return matches.length > 0 ? matches[matches.length - 1] : null;
    },
    async saveHistoryRecord({
      userId,
      requestType,
      inputPayload,
      responseData = null,
      source = null,
      modelName = null,
      provider = null,
      promptVersion = null,
      modelVersion = null,
      latencyMs = null,
      guardrailTriggered = false,
      status = 'succeeded',
      errorCode = null,
      isValid = true,
    }) {
      const timestamp = nowFn().toISOString();
      const record = {
        id: crypto.randomUUID(),
        user_id: userId,
        request_type: requestType,
        source,
        model_name: modelName,
        provider,
        prompt_version: promptVersion,
        model_version: modelVersion,
        status,
        guardrail_triggered: Boolean(guardrailTriggered),
        is_valid: Boolean(isValid),
        latency_ms: latencyMs,
        input_payload: inputPayload,
        response_data: responseData,
        error_code: errorCode,
        completed_at: timestamp,
        invalidated_at: null,
        created_at: timestamp,
      };
      history.push(record);
      return record;
    },
    async listHistory({ page = 1, limit = 20, requestType, status, sort = 'created_at:desc' } = {}) {
      let filtered = [...history];
      if (requestType) {
        filtered = filtered.filter((row) => row.request_type === requestType);
      }
      if (status) {
        filtered = filtered.filter((row) => row.status === status);
      }
      filtered.sort((a, b) =>
        sort === 'created_at:asc'
          ? new Date(a.created_at) - new Date(b.created_at)
          : new Date(b.created_at) - new Date(a.created_at),
      );
      const total = filtered.length;
      const offset = (page - 1) * limit;
      return { items: filtered.slice(offset, offset + limit), total };
    },
    async findJobById(jobId) {
      const row = history.find((item) => item.id === jobId);
      if (!row) {
        return null;
      }
      return {
        job_id: row.id,
        user_id: row.user_id,
        request_type: row.request_type,
        state: row.status,
        progress: row.status === 'succeeded' || row.status === 'failed' ? 100 : 50,
        result: row.status === 'succeeded' ? row.response_data : null,
        error_code: row.error_code,
        completed_at: row.completed_at,
      };
    },
  };
}

function createTestContext({ aiClient, aiRateLimiter, scheduleDays = 1 } = {}) {
  let currentTimeMs = new Date('2026-12-06T09:00:00+08:00').getTime();
  const nowFn = () => new Date(currentTimeMs);

  const users = [
    {
      id: OWNER_ID,
      username: 'yulia',
      email: 'yulia@lapaksteak.example.com',
      full_name: 'Yulia Agustin',
      role: 'owner',
      is_active: true,
    },
    {
      id: STAFF_ID,
      username: 'budi',
      email: null,
      full_name: 'Budi Santoso',
      role: 'staff',
      is_active: true,
    },
  ];

  const aiRepo = createFakeAiRepository({ nowFn });
  const authenticateMiddleware = createAuthenticate({
    findUserById: async (id) => users.find((u) => u.id === id) || null,
  });

  const defaultOfflineClient = createFastApiClient({
    baseUrl: '',
  });

  const app = createApp({
    aiRepository: aiRepo,
    aiClient: aiClient || defaultOfflineClient,
    authenticateMiddleware,
    aiRateLimiter: aiRateLimiter || createAiRateLimiter({ windowMs: 60_000, limit: 50 }),
    aiScheduleDays: scheduleDays,
    aiNowFn: nowFn,
  });

  return {
    app,
    aiRepo,
    advanceHours: (hours) => {
      currentTimeMs += hours * 60 * 60 * 1000;
    },
    ownerToken: signAccessToken(users[0]).token,
    staffToken: signAccessToken(users[1]).token,
  };
}

describe('AI Statistical Fallback & Circuit Breaker Units (Phase H)', () => {
  it('statisticalFallback computes DS formula (4w weekday avg + 1.28*std) and guards empty/hallucinated XAI', () => {
    const pred = buildStatisticalPredictions({
      targetDate: '2026-12-07',
      ingredients: [
        {
          ingredient_id: KENTANG_ID,
          name: 'Kentang Kupas',
          base_unit: 'kg',
          shelf_life_days: 7,
          min_stock_threshold: 3,
          current_stock: 2,
          expiring_soon_qty: 0.5,
          daily_history: [
            { date: '2026-11-30', used_qty: 4, wasted_qty: 0, in_qty: 0 },
            { date: '2026-11-23', used_qty: 5, wasted_qty: 0, in_qty: 0 },
          ],
        },
      ],
    });
    assert.equal(pred.recommendations[0].predicted_usage, '4.500');
    assert.equal(pred.recommendations[0].recommended_buy_qty, '4.000');

    const emptyXai = buildStatisticalXaiRecap({
      targetDate: '2026-12-07',
      context: {
        low_stock_ingredients: [],
        expiring_batches: [],
        recent_waste_7d: [],
        predictions: [],
      },
    });
    assert.equal(emptyXai.guardrail_triggered, true);
    assert.equal(emptyXai.guardrail_reason, 'insufficient_context');

    const guarded = evaluateXaiGuardrail({
      aiResponse: {
        executive_summary: 'Test',
        explanations: [
          { ingredient_name: 'Kentang Kupas' },
          { ingredient_name: 'Wagyu Fiktif' },
        ],
        referenced_ingredients: ['Kentang Kupas', 'Wagyu Fiktif'],
        guardrail_triggered: false,
      },
      allowedIngredientNames: ['Kentang Kupas'],
      hasContextData: true,
    });
    assert.equal(guarded.guardrail_triggered, true);
    assert.equal(guarded.guardrail_reason, 'ungrounded_claim');
    assert.deepEqual(guarded.referenced_ingredients, ['Kentang Kupas']);
    assert.equal(guarded.explanations.length, 1);
  });

  it('fastApiClient opens circuit after 3 failures, fails fast while open, and recovers after cooldown', async () => {
    let fetchCalls = 0;
    let shouldFail = true;
    let fakeNow = 1_000_000;
    const seenHeaders = [];

    const client = createFastApiClient({
      baseUrl: 'http://127.0.0.1:8000',
      apiKey: 'internal-secret-key-minimum-32-chars-ok',
      failureThreshold: 3,
      openDurationMs: 60_000,
      nowFn: () => fakeNow,
      fetchImpl: async (_url, options) => {
        fetchCalls += 1;
        seenHeaders.push(options.headers);
        if (shouldFail) {
          throw new Error('ECONNREFUSED');
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ target_date: '2026-12-07', recommendations: [] }),
        };
      },
    });

    await client.predict({ payload: {}, requestId: 'req-12345678' });
    await client.predict({ payload: {} });
    await client.predict({ payload: {} });
    assert.equal(client.getCircuitState(), 'OPEN');
    assert.equal(fetchCalls, 3);
    assert.equal(seenHeaders[0]['X-Internal-Api-Key'], 'internal-secret-key-minimum-32-chars-ok');
    assert.equal(seenHeaders[0]['X-Request-Id'], 'req-12345678');

    const fastFail = await client.predict({ payload: {} });
    assert.equal(fastFail.ok, false);
    assert.equal(fastFail.reason, 'CIRCUIT_OPEN');
    assert.equal(fetchCalls, 3);

    fakeNow += 61_000;
    shouldFail = false;
    const recovered = await client.predict({ payload: {} });
    assert.equal(recovered.ok, true);
    assert.equal(client.getCircuitState(), 'CLOSED');
    assert.equal(fetchCalls, 4);
  });
});

describe('AI & Jobs Endpoints (Phase H)', () => {
  it('LOGIN-02: blocks unauthenticated (401) and staff role (403 FORBIDDEN) on all AI & Jobs routes', async () => {
    const { app, staffToken } = createTestContext();

    const unauth = await request(app).post('/api/v1/ai/predict').send({});
    assert.equal(unauth.statusCode, 401);
    assert.equal(unauth.body.code, 'UNAUTHORIZED');

    const staffPredict = await request(app)
      .post('/api/v1/ai/predict')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({});
    assert.equal(staffPredict.statusCode, 403);
    assert.equal(staffPredict.body.code, 'FORBIDDEN');

    const staffLatest = await request(app)
      .get('/api/v1/ai/predict/latest')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(staffLatest.statusCode, 403);

    const staffXai = await request(app)
      .post('/api/v1/ai/xai-recap')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({});
    assert.equal(staffXai.statusCode, 403);

    const staffHistory = await request(app)
      .get('/api/v1/ai/history')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(staffHistory.statusCode, 403);

    const staffJob = await request(app)
      .get('/api/v1/jobs/99999999-9999-4999-8999-999999999999')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(staffJob.statusCode, 403);
  });

  it('AI-03 & Scheduled Refresh: falls back cleanly, serves Smart Cache, reuses results for 7 days, marks changed stock stale, and refreshes on first access after the interval', async () => {
    const { app, aiRepo, advanceHours, ownerToken } = createTestContext({ scheduleDays: 7 });

    const first = await request(app)
      .post('/api/v1/ai/predict')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    assert.equal(first.statusCode, 200);
    assert.equal(first.body.data.source, 'statistical_fallback');
    assert.equal(first.body.data.cached, false);
    assert.equal(first.body.data.refresh_interval_days, 7);
    assert.ok(first.body.data.last_refreshed_at);
    assert.ok(first.body.data.next_scheduled_refresh_at);
    assert.equal(first.body.data.recommendations.length, 2);

    const cached = await request(app)
      .post('/api/v1/ai/predict')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    assert.equal(cached.statusCode, 200);
    assert.equal(cached.body.data.cached, true);
    assert.equal(cached.body.data.history_id, first.body.data.history_id);
    assert.equal(aiRepo.history.length, 1);

    advanceHours(6 * 24);
    aiRepo.history[0].is_valid = false;
    const latestWithinSchedule = await request(app)
      .get('/api/v1/ai/predict/latest')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(latestWithinSchedule.statusCode, 200);
    assert.equal(latestWithinSchedule.body.data.cached, true);
    assert.equal(latestWithinSchedule.body.data.is_stale, true);
    assert.equal(latestWithinSchedule.body.data.history_id, first.body.data.history_id);
    assert.equal(aiRepo.history.length, 1);

    advanceHours(24);
    const latestAfterSchedule = await request(app)
      .get('/api/v1/ai/predict/latest')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(latestAfterSchedule.statusCode, 200);
    assert.equal(latestAfterSchedule.body.data.cached, false);
    assert.equal(latestAfterSchedule.body.data.is_stale, false);
    assert.notEqual(latestAfterSchedule.body.data.history_id, first.body.data.history_id);
    assert.equal(aiRepo.history.length, 2);
  });

  it('AI-01 & AI-02: integrates upstream ai_model, blocks hallucinated XAI ingredients, and returns 404 for unknown ingredient_id', async () => {
    const mockClient = createFastApiClient({
      baseUrl: 'http://127.0.0.1:8000',
      apiKey: 'internal-secret-key-minimum-32-chars-ok',
      fetchImpl: async (url) => {
        if (url.endsWith('/internal/v1/predict')) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                target_date: '2026-12-07',
                recommendations: [
                  {
                    ingredient_id: KENTANG_ID,
                    ingredient_name: 'Kentang Kupas',
                    base_unit: 'kg',
                    predicted_usage: 5.5,
                    recommended_buy_qty: 4.5,
                    confidence: 0.9,
                    reasoning: 'Prediksi model ML.',
                  },
                ],
                metadata: {
                  model_name: 'demand-model-v1',
                  provider: 'local-ml',
                  model_version: '1.0.0',
                  latency_ms: 120,
                },
              }),
          };
        }

        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              executive_summary: 'Disarankan beli Kentang Kupas dan Salmon Fiktif.',
              priority_actions: [],
              explanations: [
                {
                  ingredient_id: KENTANG_ID,
                  ingredient_name: 'Kentang Kupas',
                  base_unit: 'kg',
                  recommended_buy_qty: '4.500',
                  narrative: 'Stok tipis.',
                  factors: [],
                },
                {
                  ingredient_id: '99999999-9999-4999-8999-999999999999',
                  ingredient_name: 'Salmon Fiktif',
                  base_unit: 'kg',
                  recommended_buy_qty: '10.000',
                  narrative: 'Halusinasi LLM.',
                  factors: [],
                },
              ],
              guardrail_triggered: false,
              referenced_ingredients: ['Kentang Kupas', 'Salmon Fiktif'],
              metadata: {
                model_name: 'gemini-3.5-flash-lite',
                provider: 'google',
                prompt_version: 'xai-v1.0',
                latency_ms: 450,
              },
            }),
        };
      },
    });

    const { app, ownerToken } = createTestContext({ aiClient: mockClient });

    const predRes = await request(app)
      .post('/api/v1/ai/predict')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ target_date: '2026-12-07' });
    assert.equal(predRes.statusCode, 200);
    assert.equal(predRes.body.data.source, 'ai_model');
    assert.equal(predRes.body.data.recommendations[0].recommended_buy_qty, '4.500');

    const xaiRes = await request(app)
      .post('/api/v1/ai/xai-recap')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ target_date: '2026-12-07' });
    assert.equal(xaiRes.statusCode, 200);
    assert.equal(xaiRes.body.data.source, 'ai_model');
    assert.equal(xaiRes.body.data.guardrail_triggered, true);
    assert.equal(xaiRes.body.data.guardrail_reason, 'ungrounded_claim');
    assert.deepEqual(xaiRes.body.data.referenced_ingredients, ['Kentang Kupas']);
    assert.equal(xaiRes.body.data.explanations.length, 1);

    const notFoundXai = await request(app)
      .post('/api/v1/ai/xai-recap')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ ingredient_id: '99999999-9999-4999-8999-999999999999' });
    assert.equal(notFoundXai.statusCode, 404);
    assert.equal(notFoundXai.body.code, 'INGREDIENT_NOT_FOUND');
  });

  it('SEC-01, History, Jobs polling, and per-user AI rate limit (429 + Retry-After)', async () => {
    const { app, ownerToken } = createTestContext({
      aiRateLimiter: createAiRateLimiter({ windowMs: 60_000, limit: 2 }),
    });

    const sqliSort = await request(app)
      .get('/api/v1/ai/history?sort=created_at;DROP%20TABLE%20users;--')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(sqliSort.statusCode, 400);
    assert.equal(sqliSort.body.code, 'VALIDATION_ERROR');

    const r1 = await request(app)
      .post('/api/v1/ai/predict')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    assert.equal(r1.statusCode, 200);
    const jobId = r1.body.data.history_id;

    const r2 = await request(app)
      .post('/api/v1/ai/xai-recap')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    assert.equal(r2.statusCode, 200);

    const limited = await request(app)
      .post('/api/v1/ai/predict')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.body.code, 'TOO_MANY_REQUESTS');
    assert.ok(limited.headers['retry-after']);

    const historyRes = await request(app)
      .get('/api/v1/ai/history?request_type=prediction')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(historyRes.statusCode, 200);
    assert.equal(historyRes.body.meta.total, 1);

    const jobRes = await request(app)
      .get(`/api/v1/jobs/${jobId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(jobRes.statusCode, 200);
    assert.equal(jobRes.body.data.state, 'succeeded');
    assert.equal(jobRes.body.data.progress, 100);

    const missingJob = await request(app)
      .get('/api/v1/jobs/99999999-9999-4999-8999-999999999999')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(missingJob.statusCode, 404);
    assert.equal(missingJob.body.code, 'JOB_NOT_FOUND');
  });
});