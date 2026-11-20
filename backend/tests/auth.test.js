import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createTestServer, createUser, request, login, TEST_PASSWORD,
} from './helpers.js';

describe('Authentication and authorization', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;
  });

  after(async () => { await server.close(); });

  test('registers a rider and returns a usable JWT', async () => {
    const registration = await request(baseUrl, 'POST', '/auth/register', {
      body: {
        name: 'Asha Rider',
        email: 'asha@govia.test',
        password: TEST_PASSWORD,
        confirmPassword: TEST_PASSWORD,
        role: 'RIDER',
      },
    });
    assert.equal(registration.status, 201);
    assert.equal(registration.body.success, true);
    assert.equal(registration.body.data.user.role, 'RIDER');
    assert.ok(registration.body.data.token);

    const me = await request(baseUrl, 'GET', '/auth/me', { token: registration.body.data.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, 'asha@govia.test');
  });

  test('rejects duplicate email registration', async () => {
    const duplicate = await request(baseUrl, 'POST', '/auth/register', {
      body: {
        name: 'Asha Again',
        email: 'asha@govia.test',
        password: TEST_PASSWORD,
        confirmPassword: TEST_PASSWORD,
        role: 'RIDER',
      },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'EMAIL_TAKEN');
  });

  test('never allows public registration as ADMIN', async () => {
    const escalation = await request(baseUrl, 'POST', '/auth/register', {
      body: {
        name: 'Self Appointed Admin',
        email: 'admin.attempt@govia.test',
        password: TEST_PASSWORD,
        confirmPassword: TEST_PASSWORD,
        role: 'ADMIN',
      },
    });
    assert.equal(escalation.status, 400);
    assert.equal(escalation.body.error.code, 'INVALID_REQUEST');
  });

  test('enforces password strength and matching confirmation', async () => {
    const weak = await request(baseUrl, 'POST', '/auth/register', {
      body: {
        name: 'Weak Password',
        email: 'weak@govia.test',
        password: 'short',
        confirmPassword: 'short',
        role: 'RIDER',
      },
    });
    assert.equal(weak.status, 400);

    const mismatch = await request(baseUrl, 'POST', '/auth/register', {
      body: {
        name: 'Mismatch',
        email: 'mismatch@govia.test',
        password: TEST_PASSWORD,
        confirmPassword: 'DifferentPass123',
        role: 'RIDER',
      },
    });
    assert.equal(mismatch.status, 400);
  });

  test('registers a driver with a vehicle profile', async () => {
    const registration = await request(baseUrl, 'POST', '/auth/register', {
      body: {
        name: 'Dev Driver',
        email: 'dev.driver@govia.test',
        password: TEST_PASSWORD,
        confirmPassword: TEST_PASSWORD,
        role: 'DRIVER',
        vehicleModel: 'Test Hatchback',
        vehicleRegistration: 'TESTDRV1',
      },
    });
    assert.equal(registration.status, 201);
    assert.equal(registration.body.data.user.role, 'DRIVER');
    assert.equal(registration.body.data.user.vehicle.registration_no, 'TESTDRV1');
    assert.equal(registration.body.data.user.is_online, false);
  });

  test('logs in, rejects bad credentials and unknown accounts identically', async () => {
    const success = await login(baseUrl, 'asha@govia.test');
    assert.equal(success.status, 200);
    assert.ok(success.token);

    const wrongPassword = await request(baseUrl, 'POST', '/auth/login', {
      body: { email: 'asha@govia.test', password: 'WrongPass123' },
    });
    assert.equal(wrongPassword.status, 401);

    const unknown = await request(baseUrl, 'POST', '/auth/login', {
      body: { email: 'nobody@govia.test', password: TEST_PASSWORD },
    });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.error.message, wrongPassword.body.error.message);
  });

  test('rejects requests without a token and with a tampered token', async () => {
    const missing = await request(baseUrl, 'GET', '/auth/me');
    assert.equal(missing.status, 401);

    const rider = await login(baseUrl, 'asha@govia.test');
    const tampered = await request(baseUrl, 'GET', '/auth/me', { token: `${rider.token}x` });
    assert.equal(tampered.status, 401);
  });

  test('enforces role-based access control', async () => {
    const rider = await login(baseUrl, 'asha@govia.test');
    const adminOnly = await request(baseUrl, 'GET', '/admin/dashboard', { token: rider.token });
    assert.equal(adminOnly.status, 403);

    await createUser({ role: 'ADMIN', name: 'Ops Admin', email: 'ops@govia.test' });
    const admin = await login(baseUrl, 'ops@govia.test');
    const dashboard = await request(baseUrl, 'GET', '/admin/dashboard', { token: admin.token });
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.body.success, true);
  });

  test('does not trust a stale token after the account is deleted', async () => {
    await createUser({ role: 'RIDER', name: 'Temporary', email: 'temporary@govia.test' });
    const session = await login(baseUrl, 'temporary@govia.test');
    assert.ok(session.token);

    const { query } = await import('../src/config/db.js');
    await query("DELETE FROM users WHERE email = 'temporary@govia.test'");

    const afterDelete = await request(baseUrl, 'GET', '/auth/me', { token: session.token });
    assert.equal(afterDelete.status, 401);
    assert.match(afterDelete.body.error.message, /no longer exists/i);
  });
});
