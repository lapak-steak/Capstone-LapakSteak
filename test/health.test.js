process.env.LOG_LEVEL = 'silent';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../src/app');

describe('Infrastructure & Health Endpoints', () => {
  it('GET /health returns 200 OK and generates X-Request-Id', async () => {
    const app = createApp();
    const res = await request(app).get('/health');

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.status, 'success');
    assert.equal(res.body.data.status, 'ok');
    assert.ok(res.headers['x-request-id']);
  });

  it('preserves valid X-Request-Id and replaces invalid X-Request-Id', async () => {
    const app = createApp();

    const validRes = await request(app)
      .get('/health')
      .set('X-Request-Id', 'req-12345678');
    assert.equal(validRes.headers['x-request-id'], 'req-12345678');

    const invalidRes = await request(app)
      .get('/health')
      .set('X-Request-Id', 'bad!@#id');
    assert.notEqual(invalidRes.headers['x-request-id'], 'bad!@#id');
    assert.ok(invalidRes.headers['x-request-id'].length >= 8);
  });

  it('GET /ready returns 200 ok when DB and AI are up', async () => {
    const app = createApp({
      checkDb: async () => ({ status: 'up' }),
      checkAi: async () => ({ status: 'up' }),
    });

    const res = await request(app).get('/ready');

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.status, 'success');
    assert.equal(res.body.data.status, 'ok');
    assert.equal(res.body.data.checks.database, 'up');
    assert.equal(res.body.data.checks.ai, 'up');
  });

  it('GET /ready returns 200 degraded when DB is up and AI is down', async () => {
    const app = createApp({
      checkDb: async () => ({ status: 'up' }),
      checkAi: async () => ({ status: 'down' }),
    });

    const res = await request(app).get('/ready');

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.status, 'success');
    assert.equal(res.body.data.status, 'degraded');
  });

  it('GET /ready returns 503 when DB is down', async () => {
    const app = createApp({
      checkDb: async () => ({ status: 'down', reason: 'offline' }),
      checkAi: async () => ({ status: 'up' }),
    });

    const res = await request(app).get('/ready');

    assert.equal(res.statusCode, 503);
    assert.equal(res.body.status, 'fail');
    assert.equal(res.body.code, 'SERVICE_UNAVAILABLE');
  });

  it('returns 404 JSend fail for unknown routes', async () => {
    const app = createApp();
    const res = await request(app).get('/route-yang-tidak-ada');

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.status, 'fail');
    assert.equal(res.body.code, 'NOT_FOUND');
  });

  it('allows configured CORS origin and blocks unknown origin', async () => {
    const app = createApp();

    const allowed = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:5173');
    assert.equal(allowed.statusCode, 200);
    assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:5173');

    const blocked = await request(app)
      .get('/health')
      .set('Origin', 'https://evil.example');
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.body.status, 'fail');
    assert.equal(blocked.body.code, 'CORS_NOT_ALLOWED');
  });
});