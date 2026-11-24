const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../src/app');

describe('API documentation endpoints (Scalar & OpenAPI)', () => {
  const app = createApp({
    checkDb: async () => ({ status: 'up' }),
  });

  it('GET /api/v1/openapi.yaml returns OpenAPI 3.0.3 YAML specification', async () => {
    const res = await request(app).get('/api/v1/openapi.yaml');

    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /yaml/);
    assert.match(res.text, /openapi:\s*3\.0\.3/);
    assert.match(res.text, /\/api\/v1\/ai\/xai-recap:/);
    assert.match(res.text, /\/api\/v1\/menus\/\{id\}\/availability:/);
  });

  it('GET /api/v1/docs serves interactive Scalar API Reference HTML', async () => {
    const res = await request(app).get('/api/v1/docs').redirects(1);

    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.text, /scalar/i);
  });
});