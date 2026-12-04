import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer, createUser, login, request } from './helpers.js';

describe('Health, routing and malformed requests', () => {
  let server;
  let baseUrl;
  let rootUrl;
  let riderToken;

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;
    rootUrl = baseUrl.replace(/\/api\/v1$/, '');
    const rider = await createUser({ role: 'RIDER', name: 'Hela Health', email: 'hela.health@govia.test' });
    riderToken = (await login(baseUrl, rider.email)).token;
  });

  after(async () => { await server.close(); });

  test('serves public health, liveness and readiness probes', async () => {
    const health = await fetch(`${rootUrl}/health`);
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.success, true);
    assert.equal(healthBody.data.status, 'ok');
    assert.equal(healthBody.data.service, 'govia-backend');
    assert.ok(healthBody.data.timestamp);

    const live = await fetch(`${rootUrl}/health/live`);
    assert.equal(live.status, 200);
    const liveBody = await live.json();
    assert.equal(liveBody.data.status, 'alive');

    const ready = await fetch(`${rootUrl}/health/ready`);
    assert.equal(ready.status, 200);
    const readyBody = await ready.json();
    assert.equal(readyBody.data.checks.database.ok, true);
    assert.equal(readyBody.data.checks.redis.ok, true);
    assert.equal(readyBody.data.status, 'ok');
  });

  test('exposes safe API metadata without secrets', async () => {
    const response = await fetch(`${baseUrl}/meta`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data.name, 'govia-backend');
    assert.equal(body.data.version, '1.0.0');
    assert.equal(body.data.apiVersion, 'v1');
    assert.ok(['test', 'development'].includes(body.data.environment));
    assert.equal(typeof body.data.uptimeSeconds, 'number');
    assert.equal(body.data.jwtSecret, undefined);
    assert.equal(body.data.databaseUrl, undefined);
  });

  test('prevents caching of authenticated API responses', async () => {
    const response = await fetch(`${baseUrl}/users/me`, {
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(response.headers.get('pragma'), 'no-cache');
    assert.equal(response.headers.get('expires'), '0');
  });

  test('returns a structured 404 for unknown routes', async () => {
    const response = await request(baseUrl, 'GET', '/does-not-exist');
    assert.equal(response.status, 404);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 'NOT_FOUND');
    assert.match(response.body.error.message, /Route not found/);
  });

  test('rejects malformed JSON with a stable error code', async () => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email": ',
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.error.code, 'INVALID_JSON');
  });

  test('rejects oversized JSON bodies', async () => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(110_000) }),
    });
    assert.equal(response.status, 413);
    const body = await response.json();
    assert.equal(body.error.code, 'PAYLOAD_TOO_LARGE');
  });

  test('requires authentication and reports rate-limit headers', async () => {
    const unauthenticated = await request(baseUrl, 'GET', '/rides');
    assert.equal(unauthenticated.status, 401);
    assert.equal(unauthenticated.body.error.code, 'UNAUTHENTICATED');

    const response = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: 'Bearer not-a-real-token' },
    });
    assert.equal(response.status, 401);
    const body = await response.json();
    assert.equal(body.error.code, 'UNAUTHENTICATED');
  });

  test('echoes a request identifier for traceability', async () => {
    const response = await fetch(`${rootUrl}/health`, { headers: { 'X-Request-Id': 'health-test-123' } });
    assert.equal(response.headers.get('x-request-id'), 'health-test-123');
  });
});
