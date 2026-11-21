import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createTestServer, createUser, login, request, bookRide, waitForOffer,
  setDriverLocation, TRIP,
} from './helpers.js';

describe('Ride booking and lifecycle', () => {
  let server;
  let baseUrl;
  let rider;
  let riderToken;
  let driver;
  let driverToken;

  const auth = (token) => ({ token });

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;

    rider = await createUser({ role: 'RIDER', name: 'Rita Rider', email: 'rita@govia.test' });
    driver = await createUser({ role: 'DRIVER', name: 'Dinesh Driver', email: 'dinesh@govia.test', isOnline: true });
    await setDriverLocation(driver.userId);
    riderToken = (await login(baseUrl, rider.email)).token;
    driverToken = (await login(baseUrl, driver.email)).token;
  });

  after(async () => { await server.close(); });

  test('books a ride from a server-side quote and replays idempotently', async () => {
    const key = 'booking-idempotent-001';
    const first = await bookRide(baseUrl, riderToken, { idempotencyKey: key });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.replayed, false);
    const ride = first.body.data.ride;
    assert.equal(ride.status, 'REQUESTED');
    assert.ok(ride.estimatedFare > 0);
    assert.equal(ride.riderId, rider.userId);

    const replay = await bookRide(baseUrl, riderToken, { idempotencyKey: key });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.replayed, true);
    assert.equal(replay.body.data.ride.rideId, ride.rideId);

    const differentPayload = await bookRide(baseUrl, riderToken, {
      idempotencyKey: key,
      trip: { ...TRIP, destinationName: 'Chandigarh Airport' },
    });
    assert.equal(differentPayload.status, 409);
    assert.equal(differentPayload.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
  });

  test('blocks a second active ride and requires an idempotency key', async () => {
    const duplicateActive = await bookRide(baseUrl, riderToken);
    assert.equal(duplicateActive.status, 409);
    assert.equal(duplicateActive.body.error.code, 'ACTIVE_RIDE_EXISTS');

    const missingKey = await request(baseUrl, 'POST', '/rides', { token: riderToken, body: TRIP });
    assert.equal(missingKey.status, 400);
    assert.match(missingKey.body.error.message, /Idempotency-Key/i);

    const riderCannotDrive = await request(baseUrl, 'PATCH', '/rides/1/status', {
      token: riderToken,
      body: { status: 'IN_PROGRESS' },
    });
    assert.equal(riderCannotDrive.status, 403);

    const active = await request(baseUrl, 'GET', '/rides/active', { token: riderToken });
    await request(baseUrl, 'POST', `/rides/${active.body.data.ride.rideId}/cancel`, {
      token: riderToken, body: { reason: 'cleanup for next scenario' },
    });
  });

  test('matches a nearby driver and enforces the state machine', async () => {
    const booking = await bookRide(baseUrl, riderToken);
    assert.equal(booking.status, 201);
    const rideId = booking.body.data.ride.rideId;

    const offer = await waitForOffer(baseUrl, driverToken, rideId);
    assert.equal(offer.status, 'PENDING');
    assert.equal(offer.ride.rideId, rideId);
    assert.ok(offer.secondsRemaining > 0);

    const accepted = await request(baseUrl, 'POST', `/offers/${offer.offerId}/accept`, auth(driverToken));
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.data.ride.status, 'ASSIGNED');
    assert.equal(accepted.body.data.ride.driverId, driver.userId);

    const secondAccept = await request(baseUrl, 'POST', `/offers/${offer.offerId}/accept`, auth(driverToken));
    assert.equal(secondAccept.status, 409);
    assert.equal(secondAccept.body.error.code, 'OFFER_NOT_PENDING');

    const skipAhead = await request(baseUrl, 'PATCH', `/rides/${rideId}/status`, {
      token: driverToken,
      body: { status: 'COMPLETED' },
    });
    assert.equal(skipAhead.status, 409);
    assert.equal(skipAhead.body.error.code, 'INVALID_TRANSITION');

    const arrived = await request(baseUrl, 'PATCH', `/rides/${rideId}/status`, {
      token: driverToken, body: { status: 'ARRIVED' },
    });
    assert.equal(arrived.status, 200);
    assert.equal(arrived.body.data.ride.status, 'ARRIVED');

    const started = await request(baseUrl, 'PATCH', `/rides/${rideId}/status`, {
      token: driverToken, body: { status: 'IN_PROGRESS' },
    });
    assert.equal(started.status, 200);
    assert.equal(started.body.data.ride.status, 'IN_PROGRESS');
    assert.ok(started.body.data.ride.timestamps.startedAt);

    const completed = await request(baseUrl, 'PATCH', `/rides/${rideId}/status`, {
      token: driverToken, body: { status: 'COMPLETED' },
    });
    assert.equal(completed.status, 200);
    assert.equal(completed.body.data.ride.status, 'COMPLETED');
    assert.ok(completed.body.data.ride.timestamps.completedAt);

    const events = await request(baseUrl, 'GET', `/rides/${rideId}/events`, auth(riderToken));
    assert.equal(events.status, 200);
    assert.deepEqual(
      events.body.data.events.map((event) => event.status),
      ['REQUESTED', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED'],
    );

    const paymentBeforeInit = await request(baseUrl, 'GET', `/rides/${rideId}/payment`, auth(riderToken));
    assert.equal(paymentBeforeInit.status, 200);
    assert.equal(paymentBeforeInit.body.data.payment, null);

    const driverEarnings = await request(baseUrl, 'GET', '/drivers/me/earnings', auth(driverToken));
    assert.equal(driverEarnings.status, 200);
    assert.equal(driverEarnings.body.data.completedRides, 1);
  });

  test('cancels before start and refuses cancellation afterwards', async () => {
    const otherRider = await createUser({ role: 'RIDER', name: 'Cara Canceller', email: 'cara@govia.test' });
    const token = (await login(baseUrl, otherRider.email)).token;

    const booking = await bookRide(baseUrl, token);
    const rideId = booking.body.data.ride.rideId;

    const cancelled = await request(baseUrl, 'POST', `/rides/${rideId}/cancel`, {
      token, body: { reason: 'Changed my mind' },
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.ride.status, 'CANCELLED');
    assert.equal(cancelled.body.data.ride.cancellation.reason, 'Changed my mind');

    const again = await request(baseUrl, 'POST', `/rides/${rideId}/cancel`, { token, body: {} });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'INVALID_TRANSITION');

    const nowFree = await bookRide(baseUrl, token);
    assert.equal(nowFree.status, 201);
    await request(baseUrl, 'POST', `/rides/${nowFree.body.data.ride.rideId}/cancel`, { token, body: {} });
  });

  test('hides rides from unrelated users and validates ids', async () => {
    const stranger = await createUser({ role: 'RIDER', name: 'Sam Stranger', email: 'sam@govia.test' });
    const strangerToken = (await login(baseUrl, stranger.email)).token;

    const booking = await bookRide(baseUrl, riderToken);
    assert.equal(booking.status, 201);
    const rideId = booking.body.data.ride.rideId;

    const hidden = await request(baseUrl, 'GET', `/rides/${rideId}`, auth(strangerToken));
    assert.equal(hidden.status, 404);

    const invalid = await request(baseUrl, 'GET', '/rides/not-a-number', auth(riderToken));
    assert.equal(invalid.status, 400);

    const active = await request(baseUrl, 'GET', '/rides/active', auth(riderToken));
    assert.equal(active.status, 200);
    assert.equal(active.body.data.ride.rideId, rideId);

    await request(baseUrl, 'POST', `/rides/${rideId}/cancel`, { token: riderToken, body: {} });
  });
});
