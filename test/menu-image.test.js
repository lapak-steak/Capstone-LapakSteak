process.env.LOG_LEVEL = 'silent';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-minimum-32-characters-long-123456';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-minimum-32-characters-long-123456';

const crypto = require('node:crypto');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../src/app');
const { createAuthenticate } = require('../src/middlewares/auth');
const { createIdempotencyMiddleware } = require('../src/middlewares/idempotency');
const { createMenuImageStorage } = require('../src/storage/menuImageStorage');
const { signAccessToken } = require('../src/utils/jwt');

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const STAFF_ID = '22222222-2222-4222-8222-222222222222';

const VALID_WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([20, 0, 0, 0]),
  Buffer.from('WEBP'),
  Buffer.from('VP8 0123456789'),
]);
const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const OVERSIZED_PNG = Buffer.alloc(512 * 1024 + 1024, 0);
VALID_PNG.copy(OVERSIZED_PNG, 0);
const PDF_BUFFER = Buffer.from('%PDF-1.4 fake menu pdf');

function createInMemoryIdempotencyStore() {
  const records = new Map();

  return {
    async claim({ userId, key, endpoint, requestHash }) {
      const compositeKey = `${userId}:${key}`;
      const existing = records.get(compositeKey);
      if (existing) {
        return { claimed: false, existing: { ...existing } };
      }

      records.set(compositeKey, {
        endpoint,
        request_hash: requestHash,
        status: 'processing',
        response_status: null,
        response_body: null,
      });
      return { claimed: true, existing: null };
    },
    async complete({ userId, key, responseStatus, responseBody }) {
      const existing = records.get(`${userId}:${key}`);
      if (existing) {
        existing.status = 'completed';
        existing.response_status = responseStatus;
        existing.response_body = responseBody;
      }
    },
    async release({ userId, key }) {
      const compositeKey = `${userId}:${key}`;
      const existing = records.get(compositeKey);
      if (existing && existing.status === 'processing') {
        records.delete(compositeKey);
      }
    },
  };
}

function createMenuImageTestContext({ storageConfig = {}, fetchImpl } = {}) {
  const users = [
    {
      id: OWNER_ID,
      username: 'yulia',
      full_name: 'Yulia Agustin',
      role: 'owner',
      is_active: true,
    },
    {
      id: STAFF_ID,
      username: 'budi',
      full_name: 'Budi Santoso',
      role: 'staff',
      is_active: true,
    },
  ];

  const uploadCalls = [];
  const defaultFetch = async (url, options) => {
    uploadCalls.push({ url, options });
    return { ok: true, status: 200 };
  };

  const menuImageStorage = createMenuImageStorage({
    supabaseUrl: 'https://demo.supabase.co',
    serviceRoleKey: 'sb_secret_unit_test_dummy_key',
    bucket: 'menu-images',
    fetchImpl: fetchImpl || defaultFetch,
    ...storageConfig,
  });

  const authenticateMiddleware = createAuthenticate({
    findUserById: async (id) => users.find((u) => u.id === id) || null,
  });
  const idempotencyMiddleware = createIdempotencyMiddleware({
    store: createInMemoryIdempotencyStore(),
  });

  const app = createApp({
    menuImageStorage,
    authenticateMiddleware,
    idempotencyMiddleware,
  });

  return {
    app,
    uploadCalls,
    ownerToken: signAccessToken(users[0]).token,
    staffToken: signAccessToken(users[1]).token,
  };
}

describe('Menu Image Upload Endpoint (Supabase Storage)', () => {
  it('LOGIN-02: blocks unauthenticated (401) and staff role (403 FORBIDDEN)', async () => {
    const { app, staffToken, uploadCalls } = createMenuImageTestContext();

    const unauthRes = await request(app).post('/api/v1/menus/upload-image');
    assert.equal(unauthRes.status, 401);

    const staffRes = await request(app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${staffToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .attach('menu_image', VALID_WEBP, { filename: 'steak.webp', contentType: 'image/webp' });
    assert.equal(staffRes.status, 403);
    assert.equal(staffRes.body.code, 'FORBIDDEN');
    assert.equal(uploadCalls.length, 0);
  });

  it('SEC-03: rejects missing file, PDF, spoofed magic bytes, > 512 KB, and missing Idempotency-Key', async () => {
    const { app, ownerToken, uploadCalls } = createMenuImageTestContext();

    const missingRes = await request(app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID());
    assert.equal(missingRes.status, 400);
    assert.equal(missingRes.body.code, 'VALIDATION_ERROR');

    const pdfRes = await request(app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .attach('menu_image', PDF_BUFFER, { filename: 'menu.pdf', contentType: 'application/pdf' });
    assert.equal(pdfRes.status, 400);
    assert.equal(pdfRes.body.code, 'UNSUPPORTED_MEDIA_TYPE');

    const spoofedRes = await request(app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .attach('menu_image', PDF_BUFFER, { filename: 'fake.webp', contentType: 'image/webp' });
    assert.equal(spoofedRes.status, 400);
    assert.equal(spoofedRes.body.code, 'UNSUPPORTED_MEDIA_TYPE');

    const oversizedRes = await request(app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .attach('menu_image', OVERSIZED_PNG, { filename: 'huge.png', contentType: 'image/png' });
    assert.equal(oversizedRes.status, 413);
    assert.equal(oversizedRes.body.code, 'PAYLOAD_TOO_LARGE');

    const noIdemRes = await request(app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('menu_image', VALID_WEBP, { filename: 'steak.webp', contentType: 'image/webp' });
    assert.equal(noIdemRes.status, 400);
    assert.equal(noIdemRes.body.code, 'INVALID_IDEMPOTENCY_KEY');

    assert.equal(uploadCalls.length, 0);
  });

  it('uploads valid WebP with 201 public URL, replays idempotently, and blocks payload mismatch (409)', async () => {
    const { app, ownerToken, uploadCalls } = createMenuImageTestContext();
    const idemKey = crypto.randomUUID();

    const firstRes = await request(app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', idemKey)
      .attach('menu_image', VALID_WEBP, { filename: 'menu-baru.webp', contentType: 'image/webp' });

    assert.equal(firstRes.status, 201);
    assert.equal(firstRes.body.status, 'success');
    assert.match(
      firstRes.body.data.image_url,
      /^https:\/\/demo\.supabase\.co\/storage\/v1\/object\/public\/menu-images\/[0-9a-f-]{36}\.webp$/,
    );
    assert.ok(firstRes.body.data.image_url.length <= 255);
    assert.equal(firstRes.body.data.mime_type, 'image/webp');
    assert.equal(firstRes.body.data.file_size_bytes, VALID_WEBP.length);
    assert.equal(uploadCalls.length, 1);
    assert.equal(uploadCalls[0].options.headers['Content-Type'], 'image/webp');
    assert.equal(uploadCalls[0].options.headers['x-upsert'], 'false');
    assert.equal(uploadCalls[0].options.headers.apikey, 'sb_secret_unit_test_dummy_key');

    const replayRes = await request(app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', idemKey)
      .attach('menu_image', VALID_WEBP, { filename: 'menu-baru.webp', contentType: 'image/webp' });

    assert.equal(replayRes.status, 201);
    assert.equal(replayRes.headers['idempotency-replayed'], 'true');
    assert.equal(replayRes.body.data.image_url, firstRes.body.data.image_url);
    assert.equal(uploadCalls.length, 1);

    const mismatchRes = await request(app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', idemKey)
      .attach('menu_image', VALID_PNG, { filename: 'berbeda.png', contentType: 'image/png' });

    assert.equal(mismatchRes.status, 409);
    assert.equal(mismatchRes.body.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');
    assert.equal(uploadCalls.length, 1);
  });

  it('returns 503 when storage is unconfigured and releases Idempotency-Key on 502 failure for clean retry', async () => {
    const unconfiguredCtx = createMenuImageTestContext({
      storageConfig: { supabaseUrl: '', serviceRoleKey: '' },
    });

    const unconfiguredRes = await request(unconfiguredCtx.app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${unconfiguredCtx.ownerToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .attach('menu_image', VALID_PNG, { filename: 'menu.png', contentType: 'image/png' });

    assert.equal(unconfiguredRes.status, 503);
    assert.equal(unconfiguredRes.body.status, 'error');
    assert.equal(unconfiguredRes.body.code, 'STORAGE_NOT_CONFIGURED');

    let attempts = 0;
    const flakyCtx = createMenuImageTestContext({
      fetchImpl: async () => {
        attempts += 1;
        if (attempts === 1) {
          return { ok: false, status: 500 };
        }
        return { ok: true, status: 200 };
      },
    });
    const retryKey = crypto.randomUUID();

    const failRes = await request(flakyCtx.app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${flakyCtx.ownerToken}`)
      .set('Idempotency-Key', retryKey)
      .attach('menu_image', VALID_PNG, { filename: 'menu.png', contentType: 'image/png' });
    assert.equal(failRes.status, 502);
    assert.equal(failRes.body.code, 'STORAGE_UPLOAD_FAILED');

    const retryRes = await request(flakyCtx.app)
      .post('/api/v1/menus/upload-image')
      .set('Authorization', `Bearer ${flakyCtx.ownerToken}`)
      .set('Idempotency-Key', retryKey)
      .attach('menu_image', VALID_PNG, { filename: 'menu.png', contentType: 'image/png' });
    assert.equal(retryRes.status, 201);
    assert.equal(attempts, 2);
  });

  it('menuImageStorage maps TimeoutError to 504 STORAGE_TIMEOUT without leaking secrets', async () => {
    const secret = 'sb_secret_super_sensitive_token_12345';
    const storage = createMenuImageStorage({
      supabaseUrl: 'https://demo.supabase.co',
      serviceRoleKey: secret,
      bucket: 'menu-images',
      fetchImpl: async () => {
        const timeoutErr = new Error('The operation was aborted due to timeout');
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      },
    });

    await assert.rejects(
      () => storage.uploadMenuImage({
        buffer: VALID_WEBP,
        mimeType: 'image/webp',
        objectPath: 'timeout-test.webp',
      }),
      (err) => {
        assert.equal(err.isStorageError, true);
        assert.equal(err.statusCode, 504);
        assert.equal(err.code, 'STORAGE_TIMEOUT');
        assert.ok(!String(err.message).includes(secret));
        return true;
      },
    );
  });
});
