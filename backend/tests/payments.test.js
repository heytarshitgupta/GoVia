import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createTestServer, createUser, login, request, bookRide, waitForOffer, setDriverLocation,
} from './helpers.js';
import { signCallback } from '../src/modules/payments/payment.service.js';

describe('Simulated payments and webhook idempotency', () => {
  let server;
  let baseUrl;
  let riderToken;
  let driverToken;
  let driverId;
  let rideId;
  let amount;

  async function advanceToCompleted() {
    const offer = await waitForOffer(baseUrl, driverToken, rideId);
    await request(baseUrl, 'POST', `/offers/${offer.offerId}/accept`, { token: driverToken });
    for (const status of ['ARRIVED', 'IN_PROGRESS', 'COMPLETED']) {
      const result = await request(baseUrl, 'PATCH', `/rides/${rideId}/status`, { token: driverToken, body: { status } });
      assert.equal(result.status, 200);
    }
  }

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;

    const rider = await createUser({ role: 'RIDER', name: 'Payal Rider', email: 'payal@govia.test' });
    const driver = await createUser({ role: 'DRIVER', name: 'Prakash Driver', email: 'prakash@govia.test', isOnline: true });
    driverId = driver.userId;
    await setDriverLocation(driver.userId);
    riderToken = (await login(baseUrl, rider.email)).token;
    driverToken = (await login(baseUrl, driver.email)).token;

    const booking = await bookRide(baseUrl, riderToken);
    rideId = booking.body.data.ride.rideId;
    amount = booking.body.data.ride.estimatedFare;
  });

  after(async () => { await server.close(); });

  test('rejects payment before the ride is completed', async () => {
    const early = await request(baseUrl, 'POST', `/rides/${rideId}/payment`, {
      token: riderToken, body: { method: 'UPI' },
    });
    assert.equal(early.status, 409);
    assert.equal(early.body.error.code, 'RIDE_NOT_COMPLETED');

    await advanceToCompleted();
  });

  test('signs a callback and marks the payment successful once', async () => {
    const initiated = await request(baseUrl, 'POST', `/rides/${rideId}/payment`, {
      token: riderToken, body: { method: 'UPI' },
    });
    assert.equal(initiated.status, 201);
    const simulation = initiated.body.data.simulatedProvider;
    assert.equal(simulation.callback.body.amount, amount);
    assert.equal(simulation.callback.body.outcome, 'SUCCESS');

    const payload = simulation.callback.body;
    assert.equal(simulation.callback.signature, signCallback(payload));

    const webhook = await request(baseUrl, 'POST', '/payments/webhook', {
      body: payload,
      headers: { 'x-govia-signature': simulation.callback.signature },
    });
    assert.equal(webhook.status, 200);
    assert.equal(webhook.body.data.payment.status, 'SUCCESS');
    assert.equal(webhook.body.data.applied, true);
    assert.equal(webhook.body.data.duplicate, false);

    const duplicate = await request(baseUrl, 'POST', '/payments/webhook', {
      body: payload,
      headers: { 'x-govia-signature': simulation.callback.signature },
    });
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.data.duplicate, true);
    assert.equal(duplicate.body.data.applied, false);

    const stored = await request(baseUrl, 'GET', `/rides/${rideId}/payment`, { token: riderToken });
    assert.equal(stored.body.data.payment.status, 'SUCCESS');
    assert.equal(stored.body.data.payment.amount, amount);
    assert.ok(stored.body.data.payment.providerRef);

    const paidAgain = await request(baseUrl, 'POST', `/rides/${rideId}/payment`, {
      token: riderToken, body: { method: 'UPI' },
    });
    assert.equal(paidAgain.status, 409);
    assert.equal(paidAgain.body.error.code, 'PAYMENT_ALREADY_SUCCESS');
  });

  test('rejects forged signatures, altered amounts and malformed payloads', async () => {
    await request(baseUrl, 'PATCH', '/drivers/me/availability', { token: driverToken, body: { isOnline: false } });
    const rider = await createUser({ role: 'RIDER', name: 'Forgery Rider', email: 'forgery@govia.test' });
    const driver = await createUser({ role: 'DRIVER', name: 'Forgery Driver', email: 'forgery.driver@govia.test', isOnline: true });
    await setDriverLocation(driver.userId);
    const riderTokenTwo = (await login(baseUrl, rider.email)).token;
    const driverTokenTwo = (await login(baseUrl, driver.email)).token;

    const booking = await bookRide(baseUrl, riderTokenTwo);
    const secondRideId = booking.body.data.ride.rideId;
    const offer = await waitForOffer(baseUrl, driverTokenTwo, secondRideId);
    await request(baseUrl, 'POST', `/offers/${offer.offerId}/accept`, { token: driverTokenTwo });
    for (const status of ['ARRIVED', 'IN_PROGRESS', 'COMPLETED']) {
      await request(baseUrl, 'PATCH', `/rides/${secondRideId}/status`, { token: driverTokenTwo, body: { status } });
    }

    const initiated = await request(baseUrl, 'POST', `/rides/${secondRideId}/payment`, {
      token: riderTokenTwo, body: { method: 'CARD', simulateFailure: true },
    });
    assert.equal(initiated.status, 201);
    const payload = initiated.body.data.simulatedProvider.callback.body;
    assert.equal(payload.outcome, 'FAILED');

    const forged = await request(baseUrl, 'POST', '/payments/webhook', {
      body: payload,
      headers: { 'x-govia-signature': 'deadbeef' },
    });
    assert.equal(forged.status, 403);
    assert.equal(forged.body.error.code, 'FORBIDDEN');

    const altered = { ...payload, amount: Number(payload.amount) + 100 };
    const alteredResult = await request(baseUrl, 'POST', '/payments/webhook', {
      body: altered,
      headers: { 'x-govia-signature': signCallback(altered) },
    });
    assert.equal(alteredResult.status, 400);
    assert.match(alteredResult.body.error.message, /amount/i);

    const malformed = await request(baseUrl, 'POST', '/payments/webhook', {
      body: { nonsense: true },
      headers: { 'x-govia-signature': 'abc' },
    });
    assert.equal(malformed.status, 403);
  });

  test('records a simulated failure, then allows a successful retry', async () => {
    const previousDriver = await login(baseUrl, 'forgery.driver@govia.test');
    await request(baseUrl, 'PATCH', '/drivers/me/availability', { token: previousDriver.token, body: { isOnline: false } });

    const rider = await createUser({ role: 'RIDER', name: 'Retry Rider', email: 'retry@govia.test' });
    const driver = await createUser({ role: 'DRIVER', name: 'Retry Driver', email: 'retry.driver@govia.test', isOnline: true });
    await setDriverLocation(driver.userId);
    const riderTokenTwo = (await login(baseUrl, rider.email)).token;
    const driverTokenTwo = (await login(baseUrl, driver.email)).token;

    const booking = await bookRide(baseUrl, riderTokenTwo);
    const retryRideId = booking.body.data.ride.rideId;
    const offer = await waitForOffer(baseUrl, driverTokenTwo, retryRideId);
    await request(baseUrl, 'POST', `/offers/${offer.offerId}/accept`, { token: driverTokenTwo });
    for (const status of ['ARRIVED', 'IN_PROGRESS', 'COMPLETED']) {
      await request(baseUrl, 'PATCH', `/rides/${retryRideId}/status`, { token: driverTokenTwo, body: { status } });
    }

    const failing = await request(baseUrl, 'POST', `/rides/${retryRideId}/payment`, {
      token: riderTokenTwo, body: { method: 'UPI', simulateFailure: true },
    });
    const failingPayload = failing.body.data.simulatedProvider.callback.body;
    const failedWebhook = await request(baseUrl, 'POST', '/payments/webhook', {
      body: failingPayload,
      headers: { 'x-govia-signature': signCallback(failingPayload) },
    });
    assert.equal(failedWebhook.body.data.payment.status, 'FAILED');

    const retry = await request(baseUrl, 'POST', `/rides/${retryRideId}/payment`, {
      token: riderTokenTwo, body: { method: 'UPI' },
    });
    assert.equal(retry.status, 201);
    assert.equal(retry.body.data.payment.status, 'PENDING');

    const successPayload = retry.body.data.simulatedProvider.callback.body;
    const success = await request(baseUrl, 'POST', '/payments/webhook', {
      body: successPayload,
      headers: { 'x-govia-signature': signCallback(successPayload) },
    });
    assert.equal(success.body.data.payment.status, 'SUCCESS');

    const stored = await request(baseUrl, 'GET', `/rides/${retryRideId}/payment`, { token: riderTokenTwo });
    assert.equal(stored.body.data.payment.status, 'SUCCESS');
    assert.equal(stored.body.data.payment.attemptCount, 2);
  });
});
