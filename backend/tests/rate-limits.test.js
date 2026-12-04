import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer, createUser, login, request, bookRide } from './helpers.js';

describe('Rate limiting', () => {
  let server;
  let baseUrl;
  let rider;
  let riderToken;

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;
    rider = await createUser({ role: 'RIDER', name: 'Rana Ratelimit', email: 'rana.ratelimit@govia.test' });
    riderToken = (await login(baseUrl, rider.email)).token;
  });

  after(async () => { await server.close(); });

  test('limits repeated login failures per IP and email', async () => {
    const email = 'bruteforce@govia.test';
    let limited;
    for (let attempt = 1; attempt <= 11; attempt += 1) {
      const response = await request(baseUrl, 'POST', '/auth/login', {
        body: { email, password: 'wrong-password-1' },
      });
      if (response.status === 429) {
        limited = { attempt, response };
        break;
      }
      assert.equal(response.status, 401);
    }

    assert.ok(limited, 'expected the 11th login attempt to be rate limited');
    assert.equal(limited.attempt, 11);
    assert.equal(limited.response.body.error.code, 'RATE_LIMITED');
  });

  test('limits repeated booking attempts per rider', async () => {
    let limited;
    for (let attempt = 1; attempt <= 11; attempt += 1) {
      const response = await bookRide(baseUrl, riderToken, { idempotencyKey: `rate-limit-booking-${attempt}` });
      if (response.status === 429) {
        limited = { attempt, response };
        break;
      }
      assert.ok([201, 409].includes(response.status), `unexpected status ${response.status}`);
    }

    assert.ok(limited, 'expected the 11th booking attempt to be rate limited');
    assert.equal(limited.attempt, 11);
    assert.equal(limited.response.body.error.code, 'RATE_LIMITED');
  });

  test('exposes remaining quota headers on limited routes', async () => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'headers@govia.test', password: 'wrong-password-1' }),
    });
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('x-ratelimit-limit'), '10');
    assert.ok(Number(response.headers.get('x-ratelimit-remaining')) >= 0);
  });
});
