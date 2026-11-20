import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import env from '../src/config/env.js';
import {
  createTestServer, createUser, login, request, TRIP,
} from './helpers.js';

function haversineKm(a, b) {
  const toRad = (value) => (value * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(h));
}

describe('Fare quotes', () => {
  let server;
  let token;

  before(async () => {
    server = await createTestServer();
    await createUser({ role: 'RIDER', name: 'Quote Rider', email: 'quote@govia.test' });
    token = (await login(server.baseUrl, 'quote@govia.test')).token;
  });

  after(async () => { await server.close(); });

  test('calculates the fare on the server from distance and time', async () => {
    const quote = await request(server.baseUrl, 'POST', '/quotes', { token, body: TRIP });
    assert.equal(quote.status, 200);

    const data = quote.body.data;
    const expectedDistance = haversineKm(
      { latitude: TRIP.pickupLat, longitude: TRIP.pickupLng },
      { latitude: TRIP.destinationLat, longitude: TRIP.destinationLng },
    );
    const expectedDuration = Math.max(1, Math.round((expectedDistance / env.fare.averageSpeedKmh) * 60));
    const expectedTotal = Math.round((
      env.fare.base
      + expectedDistance * env.fare.perKm
      + expectedDuration * env.fare.perMinute
    ) * 100) / 100;

    assert.ok(Math.abs(data.distanceKm - expectedDistance) < 0.02);
    assert.equal(data.durationMinutes, expectedDuration);
    assert.equal(data.fare.baseFare, env.fare.base);
    assert.ok(Math.abs(data.fare.total - expectedTotal) < 0.05);
    assert.equal(
      Math.round((data.fare.baseFare + data.fare.distanceCharge + data.fare.timeCharge) * 100) / 100,
      data.fare.total,
    );
    assert.equal(data.routeType, 'STRAIGHT_LINE_APPROXIMATION');
  });

  test('rejects malformed coordinates and unauthenticated callers', async () => {
    const bad = await request(server.baseUrl, 'POST', '/quotes', {
      token,
      body: { ...TRIP, pickupLat: 200 },
    });
    assert.equal(bad.status, 400);

    const anonymous = await request(server.baseUrl, 'POST', '/quotes', { body: TRIP });
    assert.equal(anonymous.status, 401);
  });
});
