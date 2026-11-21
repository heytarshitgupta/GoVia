import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import env from '../src/config/env.js';
import { redis } from '../src/config/redis.js';
import { cacheAside, cacheDelete } from '../src/utils/cache.js';
import {
  createTestServer, createUser, login, request, setDriverLocation, clearDriverLocation,
} from './helpers.js';

describe('Redis cache, TTL and freshness', () => {
  let server;
  let baseUrl;
  let driverId;
  let driverToken;
  let riderToken;

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;

    const driver = await createUser({ role: 'DRIVER', name: 'Cache Driver', email: 'cache.driver@govia.test', isOnline: true });
    driverId = driver.userId;
    const rider = await createUser({ role: 'RIDER', name: 'Cache Rider', email: 'cache.rider@govia.test' });
    driverToken = (await login(baseUrl, driver.email)).token;
    riderToken = (await login(baseUrl, rider.email)).token;
  });

  after(async () => { await server.close(); });

  test('stores live driver locations with a bounded TTL', async () => {
    const update = await request(baseUrl, 'POST', '/drivers/me/location', {
      token: driverToken,
      body: { latitude: 30.5157, longitude: 76.6592 },
    });
    assert.equal(update.status, 200);
    assert.equal(update.body.data.location.ttlSeconds, env.locationTtlSeconds);
    assert.equal(update.body.data.location.source, 'SIMULATED');

    const ttl = await redis.ttl(`driver:location:${driverId}`);
    assert.ok(ttl > 0, 'location key must expire');
    assert.ok(ttl <= env.locationTtlSeconds, 'TTL must never exceed the configured maximum');

    const nearby = await request(baseUrl, 'GET', '/nearby-drivers?lat=30.5157&lng=76.6592&radiusKm=3', {
      token: riderToken,
    });
    assert.equal(nearby.status, 200);
    assert.equal(nearby.body.data.drivers.length, 1);
    assert.equal(nearby.body.data.drivers[0].distanceKm, 0);
    assert.equal(nearby.body.data.drivers[0].driverId, undefined, 'anonymous markers only');

    await clearDriverLocation(driverId);
    const empty = await request(baseUrl, 'GET', '/nearby-drivers?lat=30.5157&lng=76.6592&radiusKm=3', {
      token: riderToken,
    });
    assert.equal(empty.body.data.drivers.length, 0);
  });

  test('excludes stale locations from the anonymous map and from matching', async () => {
    const staleTimestamp = new Date(Date.now() - (env.locationFreshnessSeconds + 10) * 1000).toISOString();
    await redis.set(
      `driver:location:${driverId}`,
      JSON.stringify({ latitude: 30.5157, longitude: 76.6592, timestamp: staleTimestamp }),
      { EX: env.locationTtlSeconds },
    );

    const nearby = await request(baseUrl, 'GET', '/nearby-drivers?lat=30.5157&lng=76.6592&radiusKm=3', {
      token: riderToken,
    });
    assert.equal(nearby.body.data.drivers.length, 0);

    const rider = await createUser({ role: 'RIDER', name: 'Stale Rider', email: 'stale.rider@govia.test' });
    const token = (await login(baseUrl, rider.email)).token;
    const booking = await request(baseUrl, 'POST', '/rides', {
      token,
      body: {
        pickupName: 'Chitkara University', pickupLat: 30.5157, pickupLng: 76.6592,
        destinationName: 'Elante Mall', destinationLat: 30.7054, destinationLng: 76.8010,
      },
      headers: { 'Idempotency-Key': 'stale-location-test' },
    });
    assert.equal(booking.status, 201);

    await new Promise((resolve) => setTimeout(resolve, 400));
    const offers = await request(baseUrl, 'GET', '/drivers/me/offers', { token: driverToken });
    assert.equal(offers.body.data.offers.length, 0, 'a stale location must not produce an offer');

    await clearDriverLocation(driverId);
    await request(baseUrl, 'POST', `/rides/${booking.body.data.ride.rideId}/cancel`, { token, body: {} });
  });

  test('serves fare config through cache-aside and reports hits and misses', async () => {
    const rider = await createUser({ role: 'RIDER', name: 'Config Rider', email: 'config.rider@govia.test' });
    const token = (await login(baseUrl, rider.email)).token;
    const trip = {
      pickupName: 'Chitkara University', pickupLat: 30.5157, pickupLng: 76.6592,
      destinationName: 'Elante Mall', destinationLat: 30.7054, destinationLng: 76.8010,
    };

    await cacheDelete('cache:fare-config');
    const first = await request(baseUrl, 'POST', '/quotes', { token, body: trip });
    assert.equal(first.status, 200);
    assert.equal(first.body.data.fareConfigCache.hit, false);

    const second = await request(baseUrl, 'POST', '/quotes', { token, body: trip });
    assert.equal(second.body.data.fareConfigCache.hit, true);
    assert.deepEqual(second.body.data.config, first.body.data.config);
  });

  test('cache-aside returns stored JSON and reports a real hit', async () => {
    const key = 'test:cache-aside:fixture';
    await cacheDelete(key);
    let loads = 0;
    const loader = async () => { loads += 1; return { value: 42 }; };

    const miss = await cacheAside({ key, ttlSeconds: 20, loader });
    assert.equal(miss.hit, false);
    assert.equal(loads, 1);

    const hit = await cacheAside({ key, ttlSeconds: 20, loader });
    assert.equal(hit.hit, true);
    assert.deepEqual(hit.data, { value: 42 });
    assert.equal(loads, 1);

    await cacheDelete(key);
    const refreshed = await cacheAside({ key, ttlSeconds: 20, loader, forceRefresh: true });
    assert.equal(refreshed.hit, false);
    assert.equal(loads, 2);
    await cacheDelete(key);
  });

  test('nearby drivers are hidden from unauthenticated callers and non-riders', async () => {
    await setDriverLocation(driverId);
    const anonymous = await request(baseUrl, 'GET', '/nearby-drivers?lat=30.5157&lng=76.6592');
    assert.equal(anonymous.status, 401);

    const asDriver = await request(baseUrl, 'GET', '/nearby-drivers?lat=30.5157&lng=76.6592', { token: driverToken });
    assert.equal(asDriver.status, 403);
    await clearDriverLocation(driverId);
  });
});
