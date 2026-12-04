import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer, createUser, login, request } from './helpers.js';
import { query } from '../src/config/db.js';
import { cacheDelete } from '../src/utils/cache.js';
import { ADMIN_DASHBOARD_CACHE_KEY } from '../src/modules/admin/admin.service.js';

async function insertRide({ riderId, driverId = null, status, key, fare = 200 }) {
  const completedAt = status === 'COMPLETED' ? new Date().toISOString() : null;
  const cancelledAt = status === 'CANCELLED' ? new Date().toISOString() : null;
  const result = await query(
    `INSERT INTO rides (
       rider_id, driver_id, pickup_name, pickup_lat, pickup_lng,
       destination_name, destination_lat, destination_lng,
       estimated_distance_km, estimated_duration_minutes, estimated_fare,
       status, request_key, request_fingerprint, completed_at, cancelled_at
     ) VALUES ($1, $2, 'Chitkara University', 30.5157, 76.6592,
       'Elante Mall', 30.7054, 76.8010, 25.08, 63, $3,
       $4, $5, $6, $7, $8)
     RETURNING ride_id`,
    [riderId, driverId, fare, status, key, `fingerprint-${key}`, completedAt, cancelledAt],
  );
  return Number(result.rows[0].ride_id);
}

describe('Admin dashboard and tables', () => {
  let server;
  let baseUrl;
  let admin;
  let adminToken;
  let riderToken;
  let rider;
  let driver;
  let completedRideId;

  const auth = (token) => ({ token });

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;
    await cacheDelete(ADMIN_DASHBOARD_CACHE_KEY);

    admin = await createUser({ role: 'ADMIN', name: 'Ada Admin', email: 'ada.admin@govia.test' });
    rider = await createUser({ role: 'RIDER', name: 'Rita Adminview', email: 'rita.adminview@govia.test' });
    const secondRider = await createUser({ role: 'RIDER', name: 'Ravi Adminview', email: 'ravi.adminview@govia.test' });
    driver = await createUser({ role: 'DRIVER', name: 'Dara Adminview', email: 'dara.adminview@govia.test', isOnline: true });

    adminToken = (await login(baseUrl, admin.email)).token;
    riderToken = (await login(baseUrl, rider.email)).token;

    completedRideId = await insertRide({
      riderId: rider.userId, driverId: driver.userId, status: 'COMPLETED', key: 'admin-completed-1', fare: 400,
    });
    await insertRide({ riderId: rider.userId, status: 'COMPLETED', key: 'admin-completed-2', fare: 100 });
    await insertRide({ riderId: secondRider.userId, status: 'CANCELLED', key: 'admin-cancelled-1' });
    await insertRide({ riderId: secondRider.userId, status: 'REQUESTED', key: 'admin-requested-1' });

    await query(
      `INSERT INTO payments (ride_id, amount, status, method, provider_ref, attempt_count)
       VALUES ($1, 400, 'SUCCESS', 'UPI', 'admin-provider-ref-1', 1)`,
      [completedRideId],
    );
  });

  after(async () => {
    await cacheDelete(ADMIN_DASHBOARD_CACHE_KEY);
    await server.close();
  });

  test('rejects non-admin access to every admin surface', async () => {
    for (const path of ['/admin/dashboard', '/admin/users', '/admin/drivers', '/admin/rides', '/admin/payments', '/admin/monitoring']) {
      const response = await request(baseUrl, 'GET', path, auth(riderToken));
      assert.equal(response.status, 403, `expected 403 for ${path}`);
    }
  });

  test('returns an accurate dashboard and serves the second read from cache', async () => {
    const first = await request(baseUrl, 'GET', '/admin/dashboard', auth(adminToken));
    assert.equal(first.status, 200);
    const { counts } = first.body.data;
    assert.equal(counts.totalRiders, 2);
    assert.equal(counts.totalDrivers, 1);
    assert.equal(counts.onlineDrivers, 1);
    assert.equal(counts.completedRides, 2);
    assert.equal(counts.cancelledRides, 1);
    assert.equal(counts.activeRides, 1);
    assert.equal(counts.totalRides, 4);
    assert.equal(counts.successfulPayments, 1);
    assert.equal(counts.totalRevenue, 400);
    assert.equal(first.body.data.cache.hit, false);

    const second = await request(baseUrl, 'GET', '/admin/dashboard', auth(adminToken));
    assert.equal(second.status, 200);
    assert.equal(second.body.data.cache.hit, true);
    assert.equal(second.body.data.counts.totalRides, 4);
  });

  test('paginates and filters users by search and role', async () => {
    const all = await request(baseUrl, 'GET', '/admin/users?page=1&limit=2', auth(adminToken));
    assert.equal(all.status, 200);
    assert.equal(all.body.data.users.length, 2);
    assert.equal(all.body.data.pagination.total, 4);
    assert.equal(all.body.data.pagination.totalPages, 2);

    const searched = await request(baseUrl, 'GET', '/admin/users?search=rita', auth(adminToken));
    assert.equal(searched.body.data.users.length, 1);
    assert.equal(searched.body.data.users[0].email, 'rita.adminview@govia.test');

    const drivers = await request(baseUrl, 'GET', '/admin/users?role=DRIVER', auth(adminToken));
    assert.equal(drivers.body.data.users.length, 1);
    assert.equal(drivers.body.data.users[0].role, 'DRIVER');

    const invalidRole = await request(baseUrl, 'GET', '/admin/users?role=SUPERADMIN', auth(adminToken));
    assert.equal(invalidRole.status, 400);
  });

  test('lists drivers with availability and vehicle state', async () => {
    const response = await request(baseUrl, 'GET', '/admin/drivers?search=dara', auth(adminToken));
    assert.equal(response.status, 200);
    assert.equal(response.body.data.drivers.length, 1);
    const [driverRow] = response.body.data.drivers;
    assert.equal(driverRow.driverId, driver.userId);
    assert.equal(driverRow.isOnline, true);
    assert.equal(driverRow.completedRides, 1);
    assert.ok(driverRow.vehicle.registrationNo.startsWith('TEST'));
  });

  test('filters rides and payments by status', async () => {
    const completed = await request(baseUrl, 'GET', '/admin/rides?status=COMPLETED', auth(adminToken));
    assert.equal(completed.status, 200);
    assert.equal(completed.body.data.rides.length, 2);
    assert.ok(completed.body.data.rides.every((ride) => ride.status === 'COMPLETED'));

    const cancelled = await request(baseUrl, 'GET', '/admin/rides?status=CANCELLED', auth(adminToken));
    assert.equal(cancelled.body.data.rides.length, 1);

    const invalidStatus = await request(baseUrl, 'GET', '/admin/rides?status=LOST', auth(adminToken));
    assert.equal(invalidStatus.status, 400);

    const success = await request(baseUrl, 'GET', '/admin/payments?status=SUCCESS', auth(adminToken));
    assert.equal(success.status, 200);
    assert.equal(success.body.data.payments.length, 1);
    assert.equal(success.body.data.payments[0].amount, 400);
    assert.equal(success.body.data.payments[0].rideId, completedRideId);

    const pending = await request(baseUrl, 'GET', '/admin/payments?status=PENDING', auth(adminToken));
    assert.equal(pending.body.data.payments.length, 0);
  });

  test('exports filtered rides and payments as CSV', async () => {
    const ridesResponse = await fetch(`${baseUrl}/admin/rides/export.csv?status=COMPLETED`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(ridesResponse.status, 200);
    assert.match(ridesResponse.headers.get('content-type'), /text\/csv/);
    assert.match(ridesResponse.headers.get('content-disposition'), /attachment; filename="govia-rides-\d{4}-\d{2}-\d{2}\.csv"/);
    assert.equal(ridesResponse.headers.get('x-export-rows'), '2');
    const ridesCsv = await ridesResponse.text();
    assert.match(ridesCsv, /^Ride ID,Status,Rider,Driver,Pickup,Destination/);
    assert.match(ridesCsv, /COMPLETED/);
    assert.equal(ridesCsv.trim().split('\n').length, 3);

    const paymentsResponse = await fetch(`${baseUrl}/admin/payments/export.csv?status=SUCCESS`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(paymentsResponse.status, 200);
    assert.equal(paymentsResponse.headers.get('x-export-rows'), '1');
    const paymentsCsv = await paymentsResponse.text();
    assert.match(paymentsCsv, /^Payment ID,Ride ID,Status,Method,Amount/);
    assert.match(paymentsCsv, /admin-provider-ref-1/);

    const invalid = await request(baseUrl, 'GET', '/admin/rides/export.csv?status=LOST', auth(adminToken));
    assert.equal(invalid.status, 400);
    assert.match(invalid.body.error.message, /status/);
  });

  test('reports real monitoring metrics', async () => {
    const response = await request(baseUrl, 'GET', '/admin/monitoring', auth(adminToken));
    assert.equal(response.status, 200);
    const data = response.body.data;
    assert.equal(data.health.checks.database.ok, true);
    assert.ok(data.metrics.requests.total >= 6);
    assert.ok(data.metrics.requests.statusCounts[403] >= 6);
    assert.equal(typeof data.metrics.cache.hitRatioPercent, 'number');
    assert.equal(typeof data.metrics.matching.attempts, 'number');
    assert.equal(typeof data.metrics.sockets.activeConnections, 'number');
    assert.equal(typeof data.metrics.rateLimitRejections, 'number');
    assert.ok(data.process.memoryUsedMb >= 0);
    assert.ok(data.process.nodeVersion.startsWith('v'));
    assert.ok(data.configuration.offerTimeoutSeconds > 0);
    assert.ok(data.targets.note.includes('actual measurements'));
  });
});
