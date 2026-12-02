import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer, createUser, login, request } from './helpers.js';
import { query } from '../src/config/db.js';

const rideInsert = `
  INSERT INTO rides (
    rider_id, driver_id, pickup_name, pickup_lat, pickup_lng,
    destination_name, destination_lat, destination_lng,
    estimated_distance_km, estimated_duration_minutes, estimated_fare,
    status, request_key, request_fingerprint, cancelled_by, completed_at, cancelled_at
  ) VALUES ($1, $2, 'Chitkara University', 30.5157, 76.6592,
    'Elante Mall', 30.7054, 76.8010, 25.08, 63, 466.98,
    $3, $4, $5, $6, $7, $8)
  RETURNING ride_id
`;

async function insertRide({ riderId, driverId = null, status, key, cancelledBy = null }) {
  const completedAt = status === 'COMPLETED' ? new Date().toISOString() : null;
  const cancelledAt = status === 'CANCELLED' ? new Date().toISOString() : null;
  const result = await query(rideInsert, [
    riderId, driverId, status, key, `fingerprint-${key}`, cancelledBy, completedAt, cancelledAt,
  ]);
  return Number(result.rows[0].ride_id);
}

describe('Ride history filters and pagination', () => {
  let server;
  let baseUrl;
  let rider;
  let driver;
  let riderToken;
  let driverToken;

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;
    rider = await createUser({ role: 'RIDER', name: 'Hana History', email: 'hana.history@govia.test' });
    driver = await createUser({ role: 'DRIVER', name: 'Hari History', email: 'hari.history@govia.test', isOnline: false });
    riderToken = (await login(baseUrl, rider.email)).token;
    driverToken = (await login(baseUrl, driver.email)).token;

    await insertRide({ riderId: rider.userId, status: 'COMPLETED', key: 'history-completed-1' });
    await insertRide({ riderId: rider.userId, status: 'COMPLETED', key: 'history-completed-2' });
    await insertRide({ riderId: rider.userId, status: 'COMPLETED', key: 'history-completed-3' });
    await insertRide({ riderId: rider.userId, status: 'CANCELLED', key: 'history-cancelled-1', cancelledBy: rider.userId });
    await insertRide({ riderId: rider.userId, status: 'REQUESTED', key: 'history-requested-1' });
    await insertRide({
      riderId: rider.userId, driverId: driver.userId, status: 'COMPLETED', key: 'history-driver-completed-1',
    });
  });

  after(async () => { await server.close(); });

  test('paginates rider history with metadata', async () => {
    const first = await request(baseUrl, 'GET', '/rides?page=1&limit=2', { token: riderToken });
    assert.equal(first.status, 200);
    assert.equal(first.body.data.rides.length, 2);
    assert.deepEqual(first.body.data.pagination, { total: 6, page: 1, limit: 2, totalPages: 3 });

    const last = await request(baseUrl, 'GET', '/rides?page=3&limit=2', { token: riderToken });
    assert.equal(last.status, 200);
    assert.equal(last.body.data.rides.length, 2);
    assert.equal(last.body.data.pagination.page, 3);

    const beyond = await request(baseUrl, 'GET', '/rides?page=9&limit=2', { token: riderToken });
    assert.equal(beyond.status, 200);
    assert.deepEqual(beyond.body.data.rides, []);
  });

  test('filters rider history by status', async () => {
    const completed = await request(baseUrl, 'GET', '/rides?status=COMPLETED&limit=50', { token: riderToken });
    assert.equal(completed.status, 200);
    assert.equal(completed.body.data.rides.length, 4);
    assert.ok(completed.body.data.rides.every((ride) => ride.status === 'COMPLETED'));

    const cancelled = await request(baseUrl, 'GET', '/rides?status=CANCELLED', { token: riderToken });
    assert.equal(cancelled.body.data.rides.length, 1);
    assert.equal(cancelled.body.data.rides[0].status, 'CANCELLED');
    assert.equal(cancelled.body.data.rides[0].cancellation.by, rider.userId);
  });

  test('rejects invalid pagination and status filters', async () => {
    const badPage = await request(baseUrl, 'GET', '/rides?page=0', { token: riderToken });
    assert.equal(badPage.status, 400);
    assert.match(badPage.body.error.message, /page/i);

    const badLimit = await request(baseUrl, 'GET', '/rides?limit=101', { token: riderToken });
    assert.equal(badLimit.status, 400);
    assert.match(badLimit.body.error.message, /limit/i);

    const badStatus = await request(baseUrl, 'GET', '/rides?status=FLYING', { token: riderToken });
    assert.equal(badStatus.status, 400);
    assert.match(badStatus.body.error.message, /status/i);
  });

  test('scopes driver history to the assigned rides', async () => {
    const history = await request(baseUrl, 'GET', '/rides?status=COMPLETED', { token: driverToken });
    assert.equal(history.status, 200);
    assert.equal(history.body.data.pagination.total, 1);
    assert.equal(history.body.data.rides[0].driverId, driver.userId);

    const all = await request(baseUrl, 'GET', '/rides', { token: driverToken });
    assert.equal(all.body.data.pagination.total, 1);
  });
});
