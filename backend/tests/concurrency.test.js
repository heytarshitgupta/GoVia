import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createTestServer, createUser, login, request, bookRide, waitForOffer, setDriverLocation,
} from './helpers.js';

describe('Concurrent offer acceptance', () => {
  let server;
  let baseUrl;
  let driverToken;

  before(async () => {
    server = await createTestServer();
    baseUrl = server.baseUrl;

    const driver = await createUser({ role: 'DRIVER', name: 'Race Driver', email: 'race.driver@govia.test', isOnline: true });
    await setDriverLocation(driver.userId);
    driverToken = (await login(baseUrl, driver.email)).token;
  });

  after(async () => { await server.close(); });

  test('assigns two competing rides to exactly one driver once', async () => {
    const firstRider = await createUser({ role: 'RIDER', name: 'First Rider', email: 'first@govia.test' });
    const secondRider = await createUser({ role: 'RIDER', name: 'Second Rider', email: 'second@govia.test' });
    const firstToken = (await login(baseUrl, firstRider.email)).token;
    const secondToken = (await login(baseUrl, secondRider.email)).token;

    const [firstBooking, secondBooking] = await Promise.all([
      bookRide(baseUrl, firstToken),
      bookRide(baseUrl, secondToken),
    ]);
    assert.equal(firstBooking.status, 201);
    assert.equal(secondBooking.status, 201);

    const firstRideId = firstBooking.body.data.ride.rideId;
    const secondRideId = secondBooking.body.data.ride.rideId;

    const [firstOffer, secondOffer] = await Promise.all([
      waitForOffer(baseUrl, driverToken, firstRideId),
      waitForOffer(baseUrl, driverToken, secondRideId),
    ]);
    assert.notEqual(firstOffer.offerId, secondOffer.offerId);

    const [firstResult, secondResult] = await Promise.all([
      request(baseUrl, 'POST', `/offers/${firstOffer.offerId}/accept`, { token: driverToken }),
      request(baseUrl, 'POST', `/offers/${secondOffer.offerId}/accept`, { token: driverToken }),
    ]);

    const statuses = [firstResult.status, secondResult.status].sort();
    assert.deepEqual(statuses, [200, 409], 'exactly one concurrent accept must win');

    const loser = firstResult.status === 409 ? firstResult : secondResult;
    assert.equal(loser.body.error.code, 'DRIVER_UNAVAILABLE');

    const rides = await Promise.all([
      request(baseUrl, 'GET', `/rides/${firstRideId}`, { token: firstToken }),
      request(baseUrl, 'GET', `/rides/${secondRideId}`, { token: secondToken }),
    ]);
    const assigned = rides.filter((ride) => ride.body.data.ride.status === 'ASSIGNED');
    const requested = rides.filter((ride) => ride.body.data.ride.status === 'REQUESTED');
    assert.equal(assigned.length, 1);
    assert.equal(requested.length, 1);

    const { query } = await import('../src/config/db.js');
    const assignments = await query(
      "SELECT count(*)::int AS total FROM rides WHERE status IN ('ASSIGNED','ARRIVED','IN_PROGRESS')",
    );
    assert.equal(assignments.rows[0].total, 1);

    // Release the unassigned ride so it cannot leak into the next scenario.
    const loserRideId = rides[0].body.data.ride.status === 'REQUESTED' ? firstRideId : secondRideId;
    const loserToken = rides[0].body.data.ride.status === 'REQUESTED' ? firstToken : secondToken;
    await request(baseUrl, 'POST', `/rides/${loserRideId}/cancel`, { token: loserToken, body: {} });
  });

  test('does not let a driver accept an offer addressed to another driver', async () => {
    const nearest = await createUser({ role: 'DRIVER', name: 'Nearest Driver', email: 'nearest@govia.test', isOnline: true });
    await setDriverLocation(nearest.userId, 30.5157, 76.6592);
    const nearestToken = (await login(baseUrl, nearest.email)).token;

    const intruder = await createUser({ role: 'DRIVER', name: 'Intruder Driver', email: 'intruder@govia.test', isOnline: true });
    await setDriverLocation(intruder.userId, 30.4777, 76.5938);
    const intruderToken = (await login(baseUrl, intruder.email)).token;

    const rider = await createUser({ role: 'RIDER', name: 'Offer Rider', email: 'offer.rider@govia.test' });
    const riderToken = (await login(baseUrl, rider.email)).token;

    const booking = await bookRide(baseUrl, riderToken);
    const rideId = booking.body.data.ride.rideId;
    const offer = await waitForOffer(baseUrl, nearestToken, rideId);
    assert.equal(offer.driverId, nearest.userId);

    const stolen = await request(baseUrl, 'POST', `/offers/${offer.offerId}/accept`, { token: intruderToken });
    assert.equal(stolen.status, 403);
    assert.equal(stolen.body.error.code, 'FORBIDDEN');

    const rides = await request(baseUrl, 'GET', `/rides/${rideId}`, { token: riderToken });
    assert.equal(rides.body.data.ride.status, 'REQUESTED');
  });
});
