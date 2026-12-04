import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { canAccessRide, sockets } from '../src/sockets/io.js';
import { query } from '../src/config/db.js';
import {
  createTestServer, createUser, login, bookRide,
} from './helpers.js';

describe('Socket ride-room authorization', () => {
  let server;
  let baseUrl;
  let owner;
  let stranger;
  let assignedDriver;
  let otherDriver;
  let admin;
  let rideId;

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;
    owner = await createUser({ role: 'RIDER', name: 'Ride Owner', email: 'owner.socket@govia.test' });
    stranger = await createUser({ role: 'RIDER', name: 'Other Rider', email: 'stranger.socket@govia.test' });
    assignedDriver = await createUser({ role: 'DRIVER', name: 'Assigned Driver', email: 'assigned.socket@govia.test' });
    otherDriver = await createUser({ role: 'DRIVER', name: 'Other Driver', email: 'other.socket@govia.test' });
    admin = await createUser({ role: 'ADMIN', name: 'Admin', email: 'admin.socket@govia.test' });

    const token = (await login(baseUrl, owner.email)).token;
    const booking = await bookRide(baseUrl, token);
    rideId = booking.body.data.ride.rideId;
    await query('UPDATE rides SET driver_id = $1, status = $2 WHERE ride_id = $3', [
      assignedDriver.userId, 'ASSIGNED', rideId,
    ]);
  });

  after(async () => { await server.close(); });

  test('allows the rider who owns the ride', async () => {
    assert.equal(await canAccessRide({ user_id: owner.userId, role: 'RIDER' }, rideId), true);
  });

  test('allows the driver assigned to the ride', async () => {
    assert.equal(await canAccessRide({ user_id: assignedDriver.userId, role: 'DRIVER' }, rideId), true);
  });

  test('rejects unrelated riders and drivers', async () => {
    assert.equal(await canAccessRide({ user_id: stranger.userId, role: 'RIDER' }, rideId), false);
    assert.equal(await canAccessRide({ user_id: otherDriver.userId, role: 'DRIVER' }, rideId), false);
  });

  test('allows administrators to observe any ride', async () => {
    assert.equal(await canAccessRide({ user_id: admin.userId, role: 'ADMIN' }, rideId), true);
  });

  test('rejects unknown ride ids for everyone except admins', async () => {
    assert.equal(await canAccessRide({ user_id: owner.userId, role: 'RIDER' }, 999999), false);
    assert.equal(await canAccessRide({ user_id: admin.userId, role: 'ADMIN' }, 999999), true);
  });

  test('uses consistent room names', () => {
    assert.equal(sockets.userRoom(42), 'user:42');
    assert.equal(sockets.rideRoom(7), 'ride:7');
  });
});
