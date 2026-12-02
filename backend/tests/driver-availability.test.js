import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createTestServer, createUser, login, request, bookRide, waitForOffer, setDriverLocation,
} from './helpers.js';

describe('Driver availability and offers', () => {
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
    rider = await createUser({ role: 'RIDER', name: 'Ava Rider', email: 'ava.driver-tests@govia.test' });
    driver = await createUser({ role: 'DRIVER', name: 'Dev Driver', email: 'dev.driver-tests@govia.test', isOnline: false });
    await setDriverLocation(driver.userId);
    riderToken = (await login(baseUrl, rider.email)).token;
    driverToken = (await login(baseUrl, driver.email)).token;
  });

  after(async () => { await server.close(); });

  test('returns the driver profile with vehicle, stats and availability', async () => {
    const profile = await request(baseUrl, 'GET', '/drivers/me', auth(driverToken));
    assert.equal(profile.status, 200);
    assert.equal(profile.body.data.driverId, driver.userId);
    assert.equal(profile.body.data.isOnline, false);
    assert.equal(profile.body.data.email, driver.email);
    assert.ok(profile.body.data.vehicle.registrationNo.startsWith('TEST'));
    assert.equal(profile.body.data.stats.completedRides, 0);
    assert.equal(profile.body.data.stats.totalEarnings, 0);
  });

  test('toggles availability, validates the flag and rejects rider access', async () => {
    const invalid = await request(baseUrl, 'PATCH', '/drivers/me/availability', {
      token: driverToken, body: { isOnline: 'yes' },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, 'INVALID_REQUEST');

    const online = await request(baseUrl, 'PATCH', '/drivers/me/availability', {
      token: driverToken, body: { isOnline: true },
    });
    assert.equal(online.status, 200);
    assert.equal(online.body.data.isOnline, true);

    const riderForbidden = await request(baseUrl, 'PATCH', '/drivers/me/availability', {
      token: riderToken, body: { isOnline: true },
    });
    assert.equal(riderForbidden.status, 403);
  });

  test('tracks location with a bounded TTL and reports it on the active ride', async () => {
    const response = await request(baseUrl, 'POST', '/drivers/me/location', {
      token: driverToken, body: { latitude: 30.7206, longitude: 76.7029 },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.location.latitude, 30.7206);
    assert.ok(response.body.data.location.ttlSeconds > 0);
    assert.ok(response.body.data.location.ttlSeconds <= 30);

    const invalid = await request(baseUrl, 'POST', '/drivers/me/location', {
      token: driverToken, body: { latitude: 120, longitude: 76.7 },
    });
    assert.equal(invalid.status, 400);

    const fenix = await request(baseUrl, 'GET', '/drivers/me/earnings', auth(driverToken));
    assert.equal(fenix.status, 200);
    assert.equal(fenix.body.data.totalRides, 0);
    assert.deepEqual(fenix.body.data.recentCompletedRides, []);
  });

  test('refuses to go offline during an active ride and allows it afterwards', async () => {
    const booking = await bookRide(baseUrl, riderToken);
    assert.equal(booking.status, 201);
    const rideId = booking.body.data.ride.rideId;

    const offer = await waitForOffer(baseUrl, driverToken, rideId);
    const accepted = await request(baseUrl, 'POST', `/offers/${offer.offerId}/accept`, auth(driverToken));
    assert.equal(accepted.status, 200);

    const blocked = await request(baseUrl, 'PATCH', '/drivers/me/availability', {
      token: driverToken, body: { isOnline: false },
    });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'DRIVER_HAS_ACTIVE_RIDE');

    for (const status of ['ARRIVED', 'IN_PROGRESS', 'COMPLETED']) {
      const transition = await request(baseUrl, 'PATCH', `/rides/${rideId}/status`, {
        token: driverToken, body: { status },
      });
      assert.equal(transition.status, 200);
    }

    const offline = await request(baseUrl, 'PATCH', '/drivers/me/availability', {
      token: driverToken, body: { isOnline: false },
    });
    assert.equal(offline.status, 200);
    assert.equal(offline.body.data.isOnline, false);

    const earnings = await request(baseUrl, 'GET', '/drivers/me/earnings', auth(driverToken));
    assert.equal(earnings.body.data.completedRides, 1);
    assert.equal(earnings.body.data.recentCompletedRides.length, 1);
  });

  test('rejects an offer once and refuses a second rejection', async () => {
    await request(baseUrl, 'PATCH', '/drivers/me/availability', {
      token: driverToken, body: { isOnline: true },
    });
    await setDriverLocation(driver.userId);

    const booking = await bookRide(baseUrl, riderToken);
    assert.equal(booking.status, 201);
    const rideId = booking.body.data.ride.rideId;
    const offer = await waitForOffer(baseUrl, driverToken, rideId);

    const rejected = await request(baseUrl, 'POST', `/offers/${offer.offerId}/reject`, auth(driverToken));
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.data.status, 'REJECTED');

    const again = await request(baseUrl, 'POST', `/offers/${offer.offerId}/reject`, auth(driverToken));
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'OFFER_NOT_PENDING');

    await request(baseUrl, 'POST', `/rides/${rideId}/cancel`, { token: riderToken, body: { reason: 'test cleanup' } });
  });
});
