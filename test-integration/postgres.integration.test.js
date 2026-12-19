process.env.LOG_LEVEL = 'silent';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const env = require('../src/config/env');
const { getPool, cleanupExpiredRecords, closeDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const { createPostgresIdempotencyStore } = require('../src/middlewares/idempotency');
const aiRepository = require('../src/services/ai/repositories/aiRepository');
const { DS_MENUS } = require('../src/database/seeds/dsMasterData');
const { addCalendarDays, getWitaDateString } = require('../src/utils/expiry');
const { invalidateAiSmartCache } = require('../src/services/stocks/repositories/stockRepository');
const { createFastApiClient } = require('../src/services/ai/client/fastApiClient');
const { ingestGuidebook } = require('../src/scripts/ingestGuidebook');

function assertSafeIsolatedDatabase() {
  if (process.env.ALLOW_DESTRUCTIVE_TEST_DB !== 'true') {
    throw new Error(
      'SAFETY LOCK: Set ALLOW_DESTRUCTIVE_TEST_DB=true hanya pada PostgreSQL testing terisolasi',
    );
  }
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL wajib diisi untuk integration test');
  }
  const parsed = new URL(env.databaseUrl);
  const host = parsed.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(
      `SAFETY LOCK: Integration test hanya boleh berjalan di localhost/127.0.0.1 (terdeteksi: ${host})`,
    );
  }
}

const noopLimiter = (_req, _res, next) => next();

describe('Real PostgreSQL Integration Suite (AUD-26)', () => {
  let app;
  let pool;
  let ownerToken;
  let staffToken;
  let ownerId;
  let staffId;
  let concurrentIngredientId;
  let buncisId;
  let buncisExpiredBatchId;
  let rotiId;
  let simulateStockOutage = false;

  before(async () => {
    assertSafeIsolatedDatabase();
    pool = getPool();
    app = createApp({
      apiRateLimiter: noopLimiter,
      loginRateLimiter: noopLimiter,
      aiRateLimiter: noopLimiter,
      aiClient: createFastApiClient({
        fetchImpl: async (...args) => {
          if (simulateStockOutage) throw new Error('Simulated transport outage');
          return globalThis.fetch(...args);
        },
      }),
    });

    const ownerPassword = process.env.SEED_OWNER_PASSWORD;
    const staffPassword = process.env.SEED_STAFF_PASSWORD;
    assert.ok(ownerPassword && staffPassword, 'SEED_OWNER_PASSWORD & SEED_STAFF_PASSWORD wajib tersedia');

    const ownerLogin = await request(app)
      .post('/api/v1/authentications')
      .send({ username: 'yulia', password: ownerPassword });
    assert.equal(ownerLogin.status, 201);
    ownerToken = ownerLogin.body.data.access_token;
    ownerId = ownerLogin.body.data.user.id;

    const staffLogin = await request(app)
      .post('/api/v1/authentications')
      .send({ username: 'budi', password: staffPassword });
    assert.equal(staffLogin.status, 201);
    staffToken = staffLogin.body.data.access_token;
    staffId = staffLogin.body.data.user.id;
  });

  after(async () => {
    await closeDatabase();
  });

  it('stores a live ML response, reuses its cache and refreshes after invalidation', {
    skip: process.env.TEST_LIVE_STOCK_AI !== 'true',
  }, async () => {
    const [ingredientId] = Object.keys(env.aiStockIngredientMap);
    assert.ok(ingredientId && env.aiServiceUrl && env.aiStockModelVersion);
    const today = getWitaDateString();
    const target = addCalendarDays(today, 1);
    const cutoff = addCalendarDays(today, -1);
    const marker = crypto.randomUUID();
    const { rows: [batch] } = await pool.query(
      'SELECT id FROM stock_batches WHERE ingredient_id = $1 LIMIT 1', [ingredientId],
    );
    assert.ok(batch, 'The mapped ingredient must have a demo batch');
    const { rows: [fanta] } = await pool.query("SELECT id FROM ingredients WHERE name = 'Fanta'");
    await pool.query(
      `INSERT INTO stock_mutations (ingredient_id, batch_id, type, qty, source, created_by, created_at, notes)
       SELECT $1, $2, 'used', 0.4, 'manual', $3, day::date + TIME '04:00', $4
       FROM generate_series($5::date - 33, $5::date, INTERVAL '1 day') AS day`,
      [ingredientId, batch.id, ownerId, marker, cutoff],
    );
    try {
      const input = { target_date: target, ingredient_ids: [ingredientId, fanta.id] };
      const post = (body) => request(app).post('/api/v1/ai/predict')
        .set('Authorization', `Bearer ${ownerToken}`).send(body);
      const fresh = await post({ ...input, force_refresh: true });
      assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
      const data = fresh.body.data;
      assert.equal(data.source, 'ai_model', JSON.stringify(data));
      assert.equal(data.metadata.model_version, env.aiStockModelVersion);
      assert.equal(data.recommendations.find((item) => item.ingredient_id === ingredientId).prediction_source, 'ai_model');
      const fallback = data.recommendations.find((item) => item.ingredient_id === fanta.id);
      assert.equal(fallback.prediction_source, 'statistical_fallback');
      assert.equal(fallback.base_unit, 'pcs');
      assert.ok(Number.isInteger(Number(fallback.recommended_buy_qty)));
      const { rows: [saved] } = await pool.query(
        'SELECT source, model_version, input_payload, response_data FROM ai_recommendations_history WHERE id = $1',
        [data.history_id],
      );
      assert.equal(saved.source, 'ai_model');
      assert.equal(saved.model_version, env.aiStockModelVersion);
      assert.equal(saved.input_payload.history_through, cutoff);
      assert.deepEqual(saved.response_data.recommendations, data.recommendations);
      const hit = await post(input);
      assert.equal(hit.body.data.cached, true);
      assert.equal(hit.body.data.history_id, data.history_id);
      await invalidateAiSmartCache(pool);
      simulateStockOutage = true;
      const unavailable = await post(input);
      assert.equal(unavailable.status, 200);
      assert.equal(unavailable.body.data.source, 'statistical_fallback');
      const { rows: [outage] } = await pool.query(
        'SELECT is_valid FROM ai_recommendations_history WHERE id = $1', [unavailable.body.data.history_id],
      );
      assert.equal(outage.is_valid, false);
      simulateStockOutage = false;
      const refreshed = await post(input);
      assert.equal(refreshed.body.data.cached, false);
      assert.equal(refreshed.body.data.source, 'ai_model');
      assert.notEqual(refreshed.body.data.history_id, data.history_id);
    } finally {
      simulateStockOutage = false;
      await pool.query('DELETE FROM stock_mutations WHERE notes = $1', [marker]);
    }
  });

  it('enforces RLS on all public tables and security_invoker=true on all 3 semantic WITA views', async () => {
    const { rows: tables } = await pool.query(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       INNER JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
       ORDER BY c.relname`,
    );
    assert.ok(tables.length >= 14, `Expected >= 14 public tables, got ${tables.length}`);
    for (const tbl of tables) {
      assert.equal(tbl.relrowsecurity, true, `RLS belum aktif pada tabel ${tbl.relname}`);
    }

    const { rows: views } = await pool.query(
      `SELECT c.relname, c.reloptions
       FROM pg_class c
       INNER JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'v'
         AND c.relname IN ('v_daily_financial_summary', 'v_daily_stock_flow', 'v_daily_menu_sales')`,
    );
    assert.equal(views.length, 3);
    for (const view of views) {
      assert.ok(
        Array.isArray(view.reloptions) && view.reloptions.includes('security_invoker=true'),
        `View ${view.relname} wajib security_invoker=true`,
      );
      await pool.query(`SELECT * FROM ${view.relname} LIMIT 1`);
    }
  });

  it('enforces refresh token rotation, reuse family revocation, LOGIN-02 RBAC, and POST /users idempotency (AUD-27)', async () => {
    const freshLogin = await request(app)
      .post('/api/v1/authentications')
      .send({ username: 'budi', password: process.env.SEED_STAFF_PASSWORD });
    assert.equal(freshLogin.status, 201);
    const r1 = freshLogin.body.data.refresh_token;

    const rotated = await request(app)
      .put('/api/v1/authentications')
      .send({ refresh_token: r1 });
    assert.equal(rotated.status, 200);
    const r2 = rotated.body.data.refresh_token;
    assert.notEqual(r2, r1);

    const reused = await request(app)
      .put('/api/v1/authentications')
      .send({ refresh_token: r1 });
    assert.equal(reused.status, 401);

    const familyRevoked = await request(app)
      .put('/api/v1/authentications')
      .send({ refresh_token: r2 });
    assert.equal(familyRevoked.status, 401);

    const staffBlocked = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(staffBlocked.status, 403);
    assert.equal(staffBlocked.body.code, 'FORBIDDEN');

    const userKey = crypto.randomUUID();
    const userPayload = {
      username: 'staf_ci_int',
      password: 'CiNewUserPass#2026!',
      full_name: 'Staf CI Integrasi',
    };
    const u1 = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', userKey)
      .send(userPayload);
    assert.equal(u1.status, 201);

    const uReplay = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', userKey)
      .send(userPayload);
    assert.equal(uReplay.status, 201);
    assert.equal(uReplay.headers['idempotency-replayed'], 'true');
    assert.equal(uReplay.body.data.id, u1.body.data.id);
  });

  it('handles concurrent FIFO stock deductions and concurrent Cashier BOM orders atomically without negative stock', async () => {
    const ingRes = await request(app)
      .post('/api/v1/ingredients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        name: 'Ayam Concurrency CI',
        category: 'Protein',
        base_unit: 'kg',
        shelf_life_days: 5,
        min_stock_threshold: 1,
        default_unit_cost: 40000,
      });
    assert.equal(ingRes.status, 201);
    concurrentIngredientId = ingRes.body.data.id;

    const stockIn = await request(app)
      .post('/api/v1/stocks/mutations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        ingredient_id: concurrentIngredientId,
        type: 'in',
        qty: 1,
        unit_cost: 40000,
      });
    assert.equal(stockIn.status, 201);
    assert.equal(stockIn.body.data.expense_recorded, '40000.00');

    // 5 request konkuren masing-masing 0.300 kg terhadap stok 1.000 kg -> tepat 3 sukses, 2 ditolak 409
    const concurrentUsed = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post('/api/v1/stocks/mutations')
          .set('Authorization', `Bearer ${ownerToken}`)
          .set('Idempotency-Key', crypto.randomUUID())
          .send({
            ingredient_id: concurrentIngredientId,
            type: 'used',
            qty: 0.3,
          }),
      ),
    );
    const usedSuccess = concurrentUsed.filter((r) => r.status === 201);
    const usedConflict = concurrentUsed.filter(
      (r) => r.status === 409 && r.body.code === 'INSUFFICIENT_STOCK',
    );
    assert.equal(usedSuccess.length, 3);
    assert.equal(usedConflict.length, 2);
    assert.match(usedConflict[0].body.message, /\(belum kedaluwarsa\)/);
    assert.match(usedConflict[0].body.message, /\(tersedia 0,1 kg\)/);
    assert.doesNotMatch(usedConflict[0].body.message, /non-expired|0\.100 kg/);

    const { rows: [afterUsed] } = await pool.query(
      'SELECT COALESCE(SUM(remaining_qty), 0)::text AS rem FROM stock_batches WHERE ingredient_id = $1',
      [concurrentIngredientId],
    );
    assert.equal(afterUsed.rem, '0.100');

    // Menu memakai 0.100 kg Ayam Concurrency CI; 2 pesanan kasir konkuren -> tepat 1 sukses, 1 ditolak 409
    const menuRes = await request(app)
      .post('/api/v1/menus')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ name: 'Steak Concurrency CI', category: 'Makanan', price: 25000 });
    assert.equal(menuRes.status, 201);
    const menuId = menuRes.body.data.id;

    const recipeRes = await request(app)
      .put(`/api/v1/menus/${menuId}/recipes`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ recipes: [{ ingredient_id: concurrentIngredientId, qty_per_portion: 0.1 }] });
    assert.equal(recipeRes.status, 200);

    const concurrentOrders = await Promise.all(
      Array.from({ length: 2 }, () =>
        request(app)
          .post('/api/v1/cashier/transactions')
          .set('Authorization', `Bearer ${staffToken}`)
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ service_type: 'takeaway', items: [{ menu_id: menuId, portions: 1 }] }),
      ),
    );
    const orderOk = concurrentOrders.filter((r) => r.status === 201);
    const orderConflict = concurrentOrders.filter(
      (r) => r.status === 409 && r.body.code === 'INSUFFICIENT_STOCK',
    );
    assert.equal(orderOk.length, 1);
    assert.equal(orderConflict.length, 1);
    assert.match(orderConflict[0].body.message, /\(belum kedaluwarsa\)/);
    assert.match(orderConflict[0].body.message, /dibutuhkan 0,1 kg, tersedia 0 kg/);
    assert.doesNotMatch(orderConflict[0].body.message, /non-expired/);

    const { rows: finDescRows } = await pool.query(
      `SELECT description FROM financial_records
       WHERE description LIKE 'Belanja stok masuk:%Ayam Concurrency CI%'
          OR description LIKE 'Penjualan kasir%Steak Concurrency CI%'
       ORDER BY created_at ASC`,
    );
    assert.ok(finDescRows.some((r) => r.description === 'Belanja stok masuk: 1 kg Ayam Concurrency CI'));
    assert.ok(finDescRows.some((r) => r.description === 'Penjualan kasir [Bungkus]: 1x Steak Concurrency CI'));

    const { rows: [afterCashier] } = await pool.query(
      'SELECT COALESCE(SUM(remaining_qty), 0)::text AS rem FROM stock_batches WHERE ingredient_id = $1',
      [concurrentIngredientId],
    );
    assert.equal(afterCashier.rem, '0.000');
  });

  it('enforces Postgres idempotency 2-tier TTL (90s -> 24h), replay, and stale lock recovery (AUD-02)', async () => {
    const store = createPostgresIdempotencyStore();
    const key = crypto.randomUUID();
    const hash = crypto.createHash('sha256').update('{"ci":1}').digest('hex');

    const c1 = await store.claim({ userId: ownerId, key, endpoint: 'POST /api/v1/finances', requestHash: hash });
    assert.equal(c1.claimed, true);

    const { rows: [procRow] } = await pool.query(
      `SELECT status, EXTRACT(EPOCH FROM (expires_at - created_at))::int AS ttl_sec
       FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
      [ownerId, key],
    );
    assert.equal(procRow.status, 'processing');
    assert.ok(procRow.ttl_sec >= 85 && procRow.ttl_sec <= 95);

    await store.complete({
      userId: ownerId,
      key,
      responseStatus: 201,
      responseBody: { status: 'success', data: { ok: true } },
    });
    const { rows: [compRow] } = await pool.query(
      `SELECT status, EXTRACT(EPOCH FROM (expires_at - NOW()))::int AS rem_sec
       FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
      [ownerId, key],
    );
    assert.equal(compRow.status, 'completed');
    assert.ok(compRow.rem_sec >= 86000);

    const shortStore = createPostgresIdempotencyStore({ processingTtlSeconds: 1 });
    const crashKey = crypto.randomUUID();
    await shortStore.claim({ userId: ownerId, key: crashKey, endpoint: 'POST /api/v1/finances', requestHash: hash });
    await pool.query(
      `UPDATE idempotency_keys
       SET created_at = NOW() - INTERVAL '5 seconds', expires_at = NOW() - INTERVAL '4 seconds'
       WHERE user_id = $1 AND key = $2`,
      [ownerId, crashKey],
    );
    const recovered = await shortStore.claim({
      userId: ownerId,
      key: crashKey,
      endpoint: 'POST /api/v1/finances',
      requestHash: hash,
    });
    assert.equal(recovered.claimed, true);
  });

  it('syncs usable_stock vs expired_stock, base_unit_locked, and Decision 2 delete guards (AUD-06, AUD-51)', async () => {
    const buncisRes = await request(app)
      .post('/api/v1/ingredients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        name: 'Buncis CI Integrasi',
        category: 'Sayur',
        base_unit: 'kg',
        shelf_life_days: 4,
        min_stock_threshold: 2,
        default_unit_cost: 50000,
      });
    assert.equal(buncisRes.status, 201);
    buncisId = buncisRes.body.data.id;

    const emptyRes = await request(app)
      .post('/api/v1/ingredients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        name: 'Bumbu Kosong CI',
        category: 'Bumbu',
        base_unit: 'kg',
        shelf_life_days: 30,
        min_stock_threshold: 0,
      });
    assert.equal(emptyRes.status, 201);
    const emptyId = emptyRes.body.data.id;

    const { rows: [expBatch] } = await pool.query(
      `INSERT INTO stock_batches (ingredient_id, initial_qty, remaining_qty, unit_cost, received_at, expired_at, created_by)
       VALUES ($1, 1.500, 1.500, 50000.00, NOW() - INTERVAL '5 days', NOW() - INTERVAL '1 day', $2)
       RETURNING id`,
      [buncisId, ownerId],
    );
    buncisExpiredBatchId = expBatch.id;

    await pool.query(
      `INSERT INTO stock_batches (ingredient_id, initial_qty, remaining_qty, unit_cost, received_at, expired_at, created_by)
       VALUES ($1, 0.500, 0.500, 50000.00, NOW() - INTERVAL '1 day', NOW() + INTERVAL '3 days', $2)`,
      [buncisId, ownerId],
    );

    const buncisDetail = await request(app)
      .get(`/api/v1/ingredients/${buncisId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(buncisDetail.status, 200);
    assert.equal(buncisDetail.body.data.current_stock, '0.500');
    assert.equal(buncisDetail.body.data.usable_stock, '0.500');
    assert.equal(buncisDetail.body.data.expired_stock, '1.500');
    assert.equal(buncisDetail.body.data.is_low_stock, true);
    assert.equal(buncisDetail.body.data.base_unit_locked, true);

    const { rows: [aiStockRow] } = await pool.query(
      'SELECT usable_stock, expiring_soon_qty, expired_unwasted_qty, stock_status FROM public.fn_ai_stock_status() WHERE ingredient_id = $1',
      [buncisId],
    );
    assert.ok(aiStockRow, 'fn_ai_stock_status() wajib mengembalikan baris bahan aktif');
    assert.equal(Number(aiStockRow.usable_stock), 0.5);
    assert.equal(Number(aiStockRow.expiring_soon_qty), 0.5);
    assert.equal(Number(aiStockRow.expired_unwasted_qty), 1.5);
    assert.equal(aiStockRow.stock_status, 'LOW');

    const emptyDetail = await request(app)
      .get(`/api/v1/ingredients/${emptyId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(emptyDetail.body.data.base_unit_locked, false);

    // Blokir hapus bahan dengan stok aktif (AUD-06 / Decision 2)
    const blockStocked = await request(app)
      .delete(`/api/v1/ingredients/${buncisId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(blockStocked.status, 409);
    assert.equal(blockStocked.body.code, 'INGREDIENT_HAS_ACTIVE_STOCK');

    // Blokir hapus bahan yang dipakai menu aktif meski stok 0 (PR #24)
    const blockInMenu = await request(app)
      .delete(`/api/v1/ingredients/${concurrentIngredientId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(blockInMenu.status, 409);
    assert.equal(blockInMenu.body.code, 'INGREDIENT_IN_ACTIVE_MENU');

    // Bahan kosong & tidak dipakai menu boleh dinonaktifkan
    const deleteEmpty = await request(app)
      .delete(`/api/v1/ingredients/${emptyId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(deleteEmpty.status, 200);
  });

  it('computes Rupiah-based waste_rate_pct (AUD-07) and serves detail /:id routes (AUD-17)', async () => {
    const rotiRes = await request(app)
      .post('/api/v1/ingredients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        name: 'Roti CI Integrasi',
        category: 'Bakery',
        base_unit: 'pcs',
        shelf_life_days: 5,
        min_stock_threshold: 2,
        default_unit_cost: 500,
      });
    assert.equal(rotiRes.status, 201);
    rotiId = rotiRes.body.data.id;

    await pool.query(
      `INSERT INTO stock_batches (ingredient_id, initial_qty, remaining_qty, unit_cost, received_at, expired_at, created_by)
       VALUES ($1, 20.000, 20.000, 500.00, NOW() - INTERVAL '1 day', NOW() + INTERVAL '4 days', $2)`,
      [rotiId, ownerId],
    );

    const usedRoti = await request(app)
      .post('/api/v1/stocks/mutations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ ingredient_id: rotiId, type: 'used', qty: 10 });
    assert.equal(usedRoti.status, 201);
    const mutationId = usedRoti.body.data.mutations[0].id;

    const wastedBuncis = await request(app)
      .post('/api/v1/stocks/mutations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        ingredient_id: buncisId,
        type: 'wasted',
        qty: 1,
        batch_id: buncisExpiredBatchId,
      });
    assert.equal(wastedBuncis.status, 201);

    const dashSummary = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(dashSummary.status, 200);
    assert.equal(dashSummary.body.data.waste_rate_basis, 'value_rp');
    assert.ok(Number(dashSummary.body.data.total_wasted_value_period) >= 50000);
    assert.ok(Number(dashSummary.body.data.total_used_value_period) >= 5000);

    const mutDetail = await request(app)
      .get(`/api/v1/stocks/mutations/${mutationId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(mutDetail.status, 200);
    assert.equal(mutDetail.body.data.id, mutationId);

    const mutNotFound = await request(app)
      .get(`/api/v1/stocks/mutations/${crypto.randomUUID()}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(mutNotFound.status, 404);
    assert.equal(mutNotFound.body.code, 'MUTATION_NOT_FOUND');

    const finRes = await request(app)
      .post('/api/v1/finances')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        type: 'expense',
        category: 'Operasional',
        amount: 30000,
        description: 'Gas CI Integrasi',
      });
    assert.equal(finRes.status, 201);
    const finId = finRes.body.data.id;

    const finDetail = await request(app)
      .get(`/api/v1/finances/${finId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(finDetail.status, 200);
    assert.equal(finDetail.body.data.id, finId);

    const finSummary = await request(app)
      .get('/api/v1/finances/summary')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(finSummary.status, 200);

    const finNotFound = await request(app)
      .get(`/api/v1/finances/${crypto.randomUUID()}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(finNotFound.status, 404);
    assert.equal(finNotFound.body.code, 'FINANCE_RECORD_NOT_FOUND');
  });

  it('enforces OCR state machine, non-overwrite completeOcrJob, and horizontal IDOR guard (AUD-04, AUD-05)', async () => {
    const ocrJob = await aiRepository.createOcrJob({
      userId: ownerId,
      receiptHash: crypto.createHash('sha256').update(`ci-ocr-${crypto.randomUUID()}`).digest('hex'),
      storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
      mimeType: 'image/png',
      fileSizeBytes: 1024,
    });

    const earlyConfirm = await request(app)
      .post(`/api/v1/ai/ocr/${ocrJob.receipt_id}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ items: [{ ingredient_id: buncisId, qty: 1, unit_cost: 50000 }] });
    assert.equal(earlyConfirm.status, 422);
    assert.equal(earlyConfirm.body.code, 'RECEIPT_NOT_CONFIRMABLE');

    const completed = await aiRepository.completeOcrJob({
      jobId: ocrJob.job_id,
      receiptId: ocrJob.receipt_id,
      status: 'succeeded',
      responseData: { items: [], total_amount: 50000 },
      latencyMs: 100,
    });
    assert.equal(completed.updated, true);

    const lateOverwrite = await aiRepository.completeOcrJob({
      jobId: ocrJob.job_id,
      receiptId: ocrJob.receipt_id,
      status: 'failed',
      errorCode: 'LATE_ERROR',
      latencyMs: 500,
    });
    assert.equal(lateOverwrite.updated, false);

    const staffPollOther = await request(app)
      .get(`/api/v1/jobs/${ocrJob.job_id}`)
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(staffPollOther.status, 403);
    assert.equal(staffPollOther.body.code, 'FORBIDDEN');

    const staffConfirmOther = await request(app)
      .post(`/api/v1/ai/ocr/${ocrJob.receipt_id}/confirm`)
      .set('Authorization', `Bearer ${staffToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ items: [{ ingredient_id: buncisId, qty: 1, unit_cost: 50000 }] });
    assert.equal(staffConfirmOther.status, 403);
    assert.equal(staffConfirmOther.body.code, 'FORBIDDEN');

    const ownerConfirm = await request(app)
      .post(`/api/v1/ai/ocr/${ocrJob.receipt_id}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ items: [{ ingredient_id: buncisId, qty: 1, unit_cost: 50000 }] });
    assert.equal(ownerConfirm.status, 201);
    assert.equal(ownerConfirm.body.data.batches_created, 1);
    assert.equal(ownerConfirm.body.data.total_expense, '50000.00');

    const doubleConfirm = await request(app)
      .post(`/api/v1/ai/ocr/${ocrJob.receipt_id}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ items: [{ ingredient_id: buncisId, qty: 1, unit_cost: 50000 }] });
    assert.equal(doubleConfirm.status, 409);
    assert.equal(doubleConfirm.body.code, 'RECEIPT_ALREADY_CONFIRMED');

    // Setelah dikonfirmasi, createOcrJob dengan hash yang sama wajib ditolak 409 DUPLICATE_RECEIPT
    const { rows: hashRows } = await pool.query(
      'SELECT receipt_hash FROM receipt_uploads WHERE id = $1',
      [ocrJob.receipt_id],
    );
    await assert.rejects(
      () =>
        aiRepository.createOcrJob({
          userId: ownerId,
          userRole: 'owner',
          receiptHash: hashRows[0].receipt_hash,
          storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
          mimeType: 'image/png',
          fileSizeBytes: 1024,
        }),
      (err) => err?.statusCode === 409 && err?.code === 'DUPLICATE_RECEIPT',
    );
  });

  it('reuses unconfirmed OCR receipt on real PG17 index while enforcing RBAC isolation, failed retry, and anti-duplicate confirm', async () => {
    const staffHash = crypto.createHash('sha256').update(`pg17-ocr-staff-${crypto.randomUUID()}`).digest('hex');

    // 1. Staff buat job baru (processing) -> unggah ulang saat processing reuse tanpa buat job baru & tanpa ubah status failed
    const staffJob = await aiRepository.createOcrJob({
      userId: staffId,
      userRole: 'staff',
      receiptHash: staffHash,
      storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
      mimeType: 'image/png',
      fileSizeBytes: 2048,
    });
    assert.equal(staffJob.reused, false);
    assert.equal(staffJob.state, 'processing');

    const staffReuseProcessing = await aiRepository.createOcrJob({
      userId: staffId,
      userRole: 'staff',
      receiptHash: staffHash,
      storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
      mimeType: 'image/png',
      fileSizeBytes: 2048,
    });
    assert.equal(staffReuseProcessing.reused, true);
    assert.equal(staffReuseProcessing.state, 'processing');
    assert.equal(staffReuseProcessing.job_id, staffJob.job_id);
    assert.equal(staffReuseProcessing.receipt_id, staffJob.receipt_id);

    // 2. Selesaikan job -> Staff dan Owner dapat membuka kembali hasil belum terkonfirmasi
    await aiRepository.completeOcrJob({
      jobId: staffJob.job_id,
      receiptId: staffJob.receipt_id,
      status: 'succeeded',
      responseData: { items: [{ raw_name: 'Buncis', qty: 1, unit: 'kg' }], total_amount: 14000 },
      latencyMs: 120,
    });

    const staffReuseSucceeded = await aiRepository.createOcrJob({
      userId: staffId,
      userRole: 'staff',
      receiptHash: staffHash,
      storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
      mimeType: 'image/png',
      fileSizeBytes: 2048,
    });
    assert.equal(staffReuseSucceeded.reused, true);
    assert.equal(staffReuseSucceeded.state, 'succeeded');
    assert.equal(staffReuseSucceeded.job_id, staffJob.job_id);

    const ownerReuseStaff = await aiRepository.createOcrJob({
      userId: ownerId,
      userRole: 'owner',
      receiptHash: staffHash,
      storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
      mimeType: 'image/png',
      fileSizeBytes: 2048,
    });
    assert.equal(ownerReuseStaff.reused, true);
    assert.equal(ownerReuseStaff.receipt_id, staffJob.receipt_id);

    // 3. Owner konfirmasi -> transaksi tercatat sekali, unggah ulang setelahnya ditolak 409 DUPLICATE_RECEIPT
    const confirmRes = await request(app)
      .post(`/api/v1/ai/ocr/${ownerReuseStaff.receipt_id}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ items: [{ ingredient_id: buncisId, qty: 1, unit_cost: 14000 }] });
    assert.equal(confirmRes.status, 201);

    for (const actor of [
      { userId: ownerId, userRole: 'owner' },
      { userId: staffId, userRole: 'staff' },
    ]) {
      await assert.rejects(
        () =>
          aiRepository.createOcrJob({
            ...actor,
            receiptHash: staffHash,
            storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
            mimeType: 'image/png',
            fileSizeBytes: 2048,
          }),
        (err) => err?.statusCode === 409 && err?.code === 'DUPLICATE_RECEIPT',
      );
    }

    // 4. Isolasi akses: Owner unggah struk belum dikonfirmasi -> Staff wajib ditolak 409 generik tanpa bocor info
    const ownerHash = crypto.createHash('sha256').update(`pg17-ocr-owner-${crypto.randomUUID()}`).digest('hex');
    const ownerJob = await aiRepository.createOcrJob({
      userId: ownerId,
      userRole: 'owner',
      receiptHash: ownerHash,
      storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
      mimeType: 'image/png',
      fileSizeBytes: 2048,
    });
    await aiRepository.completeOcrJob({
      jobId: ownerJob.job_id,
      receiptId: ownerJob.receipt_id,
      status: 'succeeded',
      responseData: { items: [], total_amount: 0 },
      latencyMs: 90,
    });

    await assert.rejects(
      () =>
        aiRepository.createOcrJob({
          userId: staffId,
          userRole: 'staff',
          receiptHash: ownerHash,
          storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
          mimeType: 'image/png',
          fileSizeBytes: 2048,
        }),
      (err) =>
        err?.statusCode === 409 &&
        err?.code === 'DUPLICATE_RECEIPT' &&
        !String(err.message).includes(ownerJob.job_id) &&
        !String(err.message).includes(ownerJob.receipt_id) &&
        !String(err.message).toLowerCase().includes('dikonfirmasi'),
    );

    // 5. Failed receipt tetap boleh diunggah ulang membuat job baru (reused: false)
    const failHash = crypto.createHash('sha256').update(`pg17-ocr-fail-${crypto.randomUUID()}`).digest('hex');
    const failedJob = await aiRepository.createOcrJob({
      userId: staffId,
      userRole: 'staff',
      receiptHash: failHash,
      storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
      mimeType: 'image/png',
      fileSizeBytes: 1024,
    });
    await aiRepository.completeOcrJob({
      jobId: failedJob.job_id,
      receiptId: failedJob.receipt_id,
      status: 'failed',
      errorCode: 'OCR_UNREADABLE',
      latencyMs: 80,
    });

    const retryAfterFail = await aiRepository.createOcrJob({
      userId: staffId,
      userRole: 'staff',
      receiptHash: failHash,
      storagePath: `memory://ocr/${crypto.randomUUID()}.png`,
      mimeType: 'image/png',
      fileSizeBytes: 1024,
    });
    assert.equal(retryAfterFail.reused, false);
    assert.notEqual(retryAfterFail.job_id, failedJob.job_id);
    assert.notEqual(retryAfterFail.receipt_id, failedJob.receipt_id);
  });

  it('verifies Migration 004 indexes, app_backend least-privilege role, instant JWT revocation, and 90-day AI pruning (AUD-28, AUD-29, AUD-38, AUD-42)', async () => {
    // 1) Verifikasi 4 performance indexes Migrasi 004
    const expectedIndexes = [
      'idx_stock_batches_ing_expired_active',
      'idx_stock_mutations_type_created',
      'idx_ai_history_cleanup_finished',
      'idx_receipt_uploads_status_created',
    ];
    const { rows: idxRows } = await pool.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
      [expectedIndexes],
    );
    assert.equal(idxRows.length, 4, `Expected 4 new indexes, found ${idxRows.length}`);

    // 2) Verifikasi role app_backend least-privilege (NOLOGIN, non-superuser, tanpa CREATE schema, 13 kebijakan RLS)
    const { rows: roleRows } = await pool.query(
      `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
              has_schema_privilege('app_backend', 'public', 'CREATE') AS can_create_schema,
              has_table_privilege('app_backend', 'public.users', 'SELECT,INSERT,UPDATE,DELETE') AS can_dml_users,
              has_table_privilege('app_backend', 'public.v_daily_financial_summary', 'SELECT') AS can_select_view
       FROM pg_roles
       WHERE rolname = 'app_backend'`,
    );
    assert.equal(roleRows.length, 1);
    assert.equal(roleRows[0].rolcanlogin, false);
    assert.equal(roleRows[0].rolsuper, false);
    assert.equal(roleRows[0].rolcreatedb, false);
    assert.equal(roleRows[0].rolcreaterole, false);
    assert.equal(roleRows[0].can_create_schema, false);
    assert.equal(roleRows[0].can_dml_users, true);
    assert.equal(roleRows[0].can_select_view, true);

    const { rows: policyRows } = await pool.query(
      `SELECT tablename FROM pg_policies
       WHERE schemaname = 'public' AND policyname = 'p_app_backend_all'`,
    );
    assert.equal(policyRows.length, 16, `Expected 16 RLS policies for app_backend, got ${policyRows.length}`);

    // 3) Verifikasi instant Access JWT & refresh token revocation pada DETIK YANG SAMA tanpa sleep (AUD-42 / P2C-BE-01)
    const tempUsername = `pr29_${crypto.randomUUID().slice(0, 8)}`;
    const createdUser = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        username: tempUsername,
        full_name: 'Staf Uji PR29',
        role: 'staff',
        password: 'StafInit#2026!',
      });
    assert.equal(createdUser.status, 201);
    const tempUserId = createdUser.body.data.id;

    const firstLogin = await request(app)
      .post('/api/v1/authentications')
      .send({ username: tempUsername, password: 'StafInit#2026!' });
    assert.equal(firstLogin.status, 201);
    const oldToken = firstLogin.body.data.access_token;
    const oldRefreshToken = firstLogin.body.data.refresh_token;

    const meBefore = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${oldToken}`);
    assert.equal(meBefore.status, 200);

    // Reset password segera (0 ms sleep, dalam detik yang sama)
    const pwUpdate = await request(app)
      .patch(`/api/v1/users/${tempUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ password: 'StafBaru#2026!' });
    assert.equal(pwUpdate.status, 200);

    // Access token lama wajib langsung dicabut (401 TOKEN_REVOKED) dan refresh token lama ikut dicabut (401)
    const meRevoked = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${oldToken}`);
    assert.equal(meRevoked.status, 401);
    assert.equal(meRevoked.body.code, 'TOKEN_REVOKED');

    const oldRefreshAttempt = await request(app)
      .put('/api/v1/authentications')
      .send({ refresh_token: oldRefreshToken });
    assert.equal(oldRefreshAttempt.status, 401);

    // Login baru segera setelah reset (detik yang sama) wajib 201 + /me 200 + refresh rotation 200
    const secondLogin = await request(app)
      .post('/api/v1/authentications')
      .send({ username: tempUsername, password: 'StafBaru#2026!' });
    assert.equal(secondLogin.status, 201);

    const meAfter = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${secondLogin.body.data.access_token}`);
    assert.equal(meAfter.status, 200);

    const rotatedAfterReset = await request(app)
      .put('/api/v1/authentications')
      .send({ refresh_token: secondLogin.body.data.refresh_token });
    assert.equal(rotatedAfterReset.status, 200);

    const meAfterRotate = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${rotatedAfterReset.body.data.access_token}`);
    assert.equal(meAfterRotate.status, 200);

    // Reset kedua berturut-turut tanpa sleep -> token hasil login & rotasi sebelumnya wajib langsung dicabut
    const pwUpdate2 = await request(app)
      .patch(`/api/v1/users/${tempUserId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ password: 'StafBaru2#2026!' });
    assert.equal(pwUpdate2.status, 200);

    const meRevoked2 = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${rotatedAfterReset.body.data.access_token}`);
    assert.equal(meRevoked2.status, 401);
    assert.equal(meRevoked2.body.code, 'TOKEN_REVOKED');

    const thirdLogin = await request(app)
      .post('/api/v1/authentications')
      .send({ username: tempUsername, password: 'StafBaru2#2026!' });
    assert.equal(thirdLogin.status, 201);
    const meThird = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${thirdLogin.body.data.access_token}`);
    assert.equal(meThird.status, 200);

    // 4) Verifikasi pruning 90 hari ai_recommendations_history (AUD-29)
    const oldHist = await pool.query(
      `INSERT INTO ai_recommendations_history (user_id, request_type, input_payload, status, created_at)
       VALUES ($1, 'prediction', '{}'::jsonb, 'succeeded', NOW() - INTERVAL '95 days')
       RETURNING id`,
      [ownerId],
    );
    const recentHist = await pool.query(
      `INSERT INTO ai_recommendations_history (user_id, request_type, input_payload, status, created_at)
       VALUES ($1, 'prediction', '{}'::jsonb, 'succeeded', NOW())
       RETURNING id`,
      [ownerId],
    );

    const cleanupRes = await cleanupExpiredRecords(pool);
    assert.equal(cleanupRes.skipped, false);
    assert.ok(cleanupRes.deletedAiHistory >= 1);

    const checkOld = await pool.query(
      'SELECT id FROM ai_recommendations_history WHERE id = $1',
      [oldHist.rows[0].id],
    );
    const checkRecent = await pool.query(
      'SELECT id FROM ai_recommendations_history WHERE id = $1',
      [recentHist.rows[0].id],
    );
    assert.equal(checkOld.rows.length, 0);
    assert.equal(checkRecent.rows.length, 1);
  });

  it('verifies Migration 005 revokes raw table SELECT from lapak_ai_readonly, exposes SECURITY DEFINER aggregate functions, and invalidates AI cache atomically on createIngredient (AUD-11, AUD-43)', async () => {
    const rawTargets = [
      'public.financial_records',
      'public.stock_mutations',
      'public.ingredients',
      'public.stock_batches',
      'public.cashier_transactions',
      'public.cashier_transaction_items',
      'public.menus',
      'public.v_daily_financial_summary',
      'public.v_daily_stock_flow',
      'public.v_daily_menu_sales',
    ];

    for (const target of rawTargets) {
      const { rows } = await pool.query(
        `SELECT has_table_privilege('lapak_ai_readonly', $1, 'SELECT') AS can_select`,
        [target],
      );
      assert.equal(
        rows[0].can_select,
        false,
        `lapak_ai_readonly seharusnya tidak lagi memiliki SELECT langsung pada ${target}`,
      );
    }

    const { rows: leftoverPolicies } = await pool.query(
      `SELECT tablename FROM pg_policies
       WHERE schemaname = 'public' AND policyname = 'lapak_ai_readonly_select'`,
    );
    assert.equal(leftoverPolicies.length, 0);

    const fnSignatures = [
      'public.fn_ai_daily_financial_summary(integer)',
      'public.fn_ai_daily_stock_flow(integer)',
      'public.fn_ai_daily_menu_sales(integer)',
      'public.fn_ai_stock_status()',
    ];
    for (const sig of fnSignatures) {
      const { rows } = await pool.query(
        `SELECT has_function_privilege('lapak_ai_readonly', $1, 'EXECUTE') AS can_exec`,
        [sig],
      );
      assert.equal(rows[0].can_exec, true, `lapak_ai_readonly wajib punya EXECUTE pada ${sig}`);
    }

    const { rows: [publicExecStatus] } = await pool.query(
      `SELECT
         has_function_privilege('public', 'public.fn_ai_stock_status()', 'EXECUTE') AS public_exec,
         CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
           THEN has_function_privilege('anon', 'public.fn_ai_stock_status()', 'EXECUTE')
           ELSE false
         END AS anon_exec,
         CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
           THEN has_function_privilege('authenticated', 'public.fn_ai_stock_status()', 'EXECUTE')
           ELSE false
         END AS auth_exec`,
    );
    assert.equal(publicExecStatus.public_exec, false);
    assert.equal(publicExecStatus.anon_exec, false);
    assert.equal(publicExecStatus.auth_exec, false);

    // Buktikan tipe kolom & eksekusi keempat fungsi SECURITY DEFINER valid di PostgreSQL nyata
    const finAgg = await pool.query('SELECT * FROM public.fn_ai_daily_financial_summary(30)');
    const stockAgg = await pool.query('SELECT * FROM public.fn_ai_daily_stock_flow(30)');
    const menuAgg = await pool.query('SELECT * FROM public.fn_ai_daily_menu_sales(30)');
    const stockStatusAgg = await pool.query('SELECT * FROM public.fn_ai_stock_status()');
    assert.ok(Array.isArray(finAgg.rows));
    assert.ok(Array.isArray(stockAgg.rows));
    assert.ok(Array.isArray(menuAgg.rows));
    assert.ok(Array.isArray(stockStatusAgg.rows));

    // Verifikasi AUD-43: createIngredient menginvalidasi Smart Cache prediksi secara atomik
    const cacheRow = await pool.query(
      `INSERT INTO ai_recommendations_history (user_id, request_type, input_payload, status, is_valid)
       VALUES ($1, 'prediction', '{}'::jsonb, 'succeeded', true)
       RETURNING id`,
      [ownerId],
    );

    const createdIng = await request(app)
      .post('/api/v1/ingredients')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        name: `Bahan PR30 ${crypto.randomUUID().slice(0, 6)}`,
        category: 'Bumbu',
        base_unit: 'kg',
        shelf_life_days: 14,
        min_stock_threshold: 0.5,
      });
    assert.equal(createdIng.status, 201);

    const { rows: cacheAfter } = await pool.query(
      'SELECT is_valid, invalidated_at FROM ai_recommendations_history WHERE id = $1',
      [cacheRow.rows[0].id],
    );
    assert.equal(cacheAfter[0].is_valid, false);
    assert.ok(cacheAfter[0].invalidated_at);
  });

  it('verifies clean seed menu image_url contains only valid local .webp paths or null (P2C-NEW-FE-01)', async () => {
    const validLocalWebp = new Set([
      '/menu/chicken-single.webp',
      '/menu/chicken-double.webp',
      '/menu/iced-tea.webp',
    ]);

    const seededNames = DS_MENUS.map((menu) => menu.name);
    const { rows: seededMenus } = await pool.query(
      'SELECT name, image_url FROM public.menus WHERE name = ANY($1::text[]) ORDER BY name ASC',
      [seededNames],
    );
    assert.equal(seededMenus.length, 20);

    let webpCount = 0;
    let nullCount = 0;
    for (const row of seededMenus) {
      if (row.image_url === null) {
        nullCount += 1;
      } else {
        assert.ok(
          validLocalWebp.has(row.image_url),
          `Seeded menu "${row.name}" memakai path lokal rusak: ${row.image_url}`,
        );
        webpCount += 1;
      }
    }

    assert.equal(webpCount, 7);
    assert.equal(nullCount, 13);
  });

  it('ingests guidebook chunks using explicit extensions.vector cast even when search_path is public only (CHAT-14)', async () => {
    const client = await pool.connect();
    const testKey = `chat14_search_path_${crypto.randomUUID().slice(0, 8)}`;
    const mockChunk = {
      source_key: testKey,
      feature_area: 'panduan',
      title: 'Uji Search Path Public',
      content: 'Verifikasi cast eksplisit extensions.vector tanpa ketergantungan search_path.',
    };
    const mockVector = new Array(768).fill(0.01);
    let embedCalls = 0;

    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL search_path = public');

      const { rows: [spRow] } = await client.query('SHOW search_path');
      assert.equal(spRow.search_path, 'public');

      const txPool = { query: (...args) => client.query(...args) };
      const first = await ingestGuidebook({
        pool: txPool,
        chunks: [mockChunk],
        embedFn: async () => {
          embedCalls += 1;
          return mockVector;
        },
      });
      assert.equal(first.total, 1);
      assert.equal(first.insertedOrUpdated, 1);
      assert.equal(first.skippedUnchanged, 0);
      assert.equal(embedCalls, 1);

      const { rows: [saved] } = await client.query(
        'SELECT source_key, extensions.vector_dims(embedding) AS dims FROM public.pgvector WHERE source_key = $1',
        [testKey],
      );
      assert.equal(saved.source_key, testKey);
      assert.equal(saved.dims, 768);

      const second = await ingestGuidebook({
        pool: txPool,
        chunks: [mockChunk],
        embedFn: async () => {
          embedCalls += 1;
          return mockVector;
        },
      });
      assert.equal(second.insertedOrUpdated, 0);
      assert.equal(second.skippedUnchanged, 1);
      assert.equal(embedCalls, 1);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  });
});
