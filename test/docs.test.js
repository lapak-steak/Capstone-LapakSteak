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

  it('CHAT-19 / INT-09: documents all chatbot endpoints, schemas, and SSE streaming contract in OpenAPI', async () => {
    const res = await request(app).get('/api/v1/openapi.yaml');

    assert.equal(res.status, 200);
    assert.ok(res.text.includes('/api/v1/ai/chat/sessions:'));
    assert.ok(res.text.includes('/api/v1/ai/chat/sessions/{session_id}/messages:'));
    assert.ok(res.text.includes('/api/v1/ai/chat/sessions/{session_id}:'));
    assert.ok(res.text.includes('/api/v1/ai/chat:'));
    assert.ok(res.text.includes('text/event-stream:'));
    assert.ok(res.text.includes('event: session'));
    assert.ok(res.text.includes('event: token'));
    assert.ok(res.text.includes('event: verification'));
    assert.ok(res.text.includes('event: done'));
    assert.ok(res.text.includes('ChatSession:'));
    assert.ok(res.text.includes('ChatMessage:'));
    assert.ok(res.text.includes('ChatRequest:'));
    assert.ok(res.text.includes('6 pesan/menit'));
    assert.ok(res.text.includes('5 global'));
  });
});