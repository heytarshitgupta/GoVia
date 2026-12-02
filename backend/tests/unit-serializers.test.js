import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { serializeRide, serializeRideEvent } from '../src/modules/rides/ride.serializer.js';
import { serializeOffer } from '../src/modules/matching/offer.repository.js';

const rideRow = {
  ride_id: 12,
  rider_id: 20,
  driver_id: 22,
  rider_name: 'Aarav Mehta',
  driver_name: 'Rohan Verma',
  registration_no: 'CH01AB1234',
  vehicle_model: 'Maruti Suzuki Dzire',
  pickup_name: 'Chitkara University',
  pickup_lat: '30.515700',
  pickup_lng: '76.659200',
  destination_name: 'Elante Mall',
  destination_lat: '30.705400',
  destination_lng: '76.801000',
  estimated_distance_km: '25.08',
  estimated_duration_minutes: '63',
  estimated_fare: '466.98',
  status: 'COMPLETED',
  cancellation_reason: null,
  cancelled_by: null,
  cancelled_at: null,
  payment_status: 'SUCCESS',
  payment_method: 'UPI',
  payment_amount: '466.98',
  created_at: '2026-12-04T08:00:00.000Z',
  updated_at: '2026-12-04T09:00:00.000Z',
  started_at: '2026-12-04T08:10:00.000Z',
  completed_at: '2026-12-04T09:00:00.000Z',
};

describe('Ride serializer', () => {
  test('returns null for a missing row', () => {
    assert.equal(serializeRide(null), null);
    assert.equal(serializeRide(undefined), null);
  });

  test('maps snake_case rows and coerces numeric strings', () => {
    const serialized = serializeRide(rideRow);
    assert.equal(serialized.rideId, 12);
    assert.equal(serialized.riderId, 20);
    assert.equal(serialized.driverId, 22);
    assert.deepEqual(serialized.rider, { riderId: 20, name: 'Aarav Mehta' });
    assert.deepEqual(serialized.driver, {
      driverId: 22,
      name: 'Rohan Verma',
      vehicle: { registrationNo: 'CH01AB1234', model: 'Maruti Suzuki Dzire' },
    });
    assert.deepEqual(serialized.pickup, { name: 'Chitkara University', latitude: 30.5157, longitude: 76.6592 });
    assert.equal(serialized.distanceKm, 25.08);
    assert.equal(serialized.estimatedFare, 466.98);
    assert.equal(serialized.cancellation, null);
    assert.deepEqual(serialized.payment, { status: 'SUCCESS', method: 'UPI', amount: 466.98 });
    assert.equal(serialized.timestamps.completedAt, '2026-12-04T09:00:00.000Z');
  });

  test('represents an unassigned, cancelled ride without inventing values', () => {
    const serialized = serializeRide({
      ...rideRow,
      driver_id: null,
      driver_name: null,
      registration_no: null,
      vehicle_model: null,
      status: 'CANCELLED',
      cancellation_reason: 'Changed my mind',
      cancelled_by: '20',
      cancelled_at: '2026-12-04T08:20:00.000Z',
      payment_status: null,
      payment_method: null,
      payment_amount: null,
      completed_at: null,
      started_at: null,
    });

    assert.equal(serialized.driverId, null);
    assert.equal(serialized.driver, null);
    assert.equal(serialized.payment, null);
    assert.deepEqual(serialized.cancellation, {
      reason: 'Changed my mind', by: 20, at: '2026-12-04T08:20:00.000Z',
    });
    assert.equal(serialized.timestamps.startedAt, null);
    assert.equal(serialized.timestamps.completedAt, null);
    assert.equal(serialized.timestamps.cancelledAt, '2026-12-04T08:20:00.000Z');
  });

  test('serializes audit events', () => {
    assert.deepEqual(
      serializeRideEvent({
        event_id: '3', ride_id: '12', status: 'ARRIVED', actor_id: '22', note: 'Driver arrived', created_at: '2026-12-04T08:10:00.000Z',
      }),
      {
        eventId: 3,
        rideId: 12,
        status: 'ARRIVED',
        actorId: 22,
        note: 'Driver arrived',
        createdAt: '2026-12-04T08:10:00.000Z',
      },
    );
    assert.equal(serializeRideEvent({ event_id: 1, ride_id: 2, status: 'REQUESTED', actor_id: null, note: null, created_at: 'x' }).actorId, null);
  });
});

describe('Offer serializer', () => {
  const offerRow = {
    offer_id: 7,
    ride_id: 12,
    driver_id: 22,
    status: 'PENDING',
    created_at: '2026-12-04T08:00:00.000Z',
    expires_at: new Date(Date.now() + 12_000).toISOString(),
    rider_name: 'Aarav Mehta',
    pickup_name: 'Chitkara University',
    pickup_lat: '30.515700',
    pickup_lng: '76.659200',
    destination_name: 'Elante Mall',
    destination_lat: '30.705400',
    destination_lng: '76.801000',
    estimated_distance_km: '25.08',
    estimated_duration_minutes: '63',
    estimated_fare: '466.98',
    ride_status: 'REQUESTED',
  };

  test('returns null for a missing row', () => {
    assert.equal(serializeOffer(null), null);
  });

  test('includes ride summary and a bounded countdown', () => {
    const serialized = serializeOffer(offerRow);
    assert.equal(serialized.offerId, 7);
    assert.equal(serialized.ride.estimatedFare, 466.98);
    assert.equal(serialized.ride.pickup.latitude, 30.5157);
    assert.ok(serialized.secondsRemaining >= 11 && serialized.secondsRemaining <= 12);
  });

  test('clamps an already-expired offer to zero seconds', () => {
    const expired = serializeOffer({ ...offerRow, expires_at: new Date(Date.now() - 5_000).toISOString() });
    assert.equal(expired.secondsRemaining, 0);
  });
});
