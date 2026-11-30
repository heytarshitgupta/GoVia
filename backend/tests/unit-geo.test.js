import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  haversineDistanceKm, isValidCoordinate, round, estimateTrip,
} from '../src/utils/geo.js';

describe('Geo utilities', () => {
  const chitkara = { latitude: 30.5157, longitude: 76.6592 };
  const elante = { latitude: 30.7054, longitude: 76.8010 };

  test('computes a symmetric great-circle distance', () => {
    const forward = haversineDistanceKm(chitkara, elante);
    const backward = haversineDistanceKm(elante, chitkara);
    assert.ok(forward > 25 && forward < 25.5, `expected ~25.1 km, got ${forward}`);
    assert.ok(Math.abs(forward - backward) < 1e-9);
    assert.equal(haversineDistanceKm(chitkara, chitkara), 0);
  });

  test('validates coordinate ranges', () => {
    assert.equal(isValidCoordinate(30.5, 76.6), true);
    assert.equal(isValidCoordinate(-90, -180), true);
    assert.equal(isValidCoordinate(90.1, 76), false);
    assert.equal(isValidCoordinate(30, 180.1), false);
    assert.equal(isValidCoordinate(Number.NaN, 76), false);
    assert.equal(isValidCoordinate('30', 76), false);
  });

  test('rounds without negative zero or float drift', () => {
    assert.equal(round(1.005), 1.01);
    assert.equal(round(1.004), 1);
    assert.equal(round(-0.001), 0);
    assert.equal(round(12.3456, 3), 12.346);
  });

  test('estimates duration at the configured average speed', () => {
    assert.deepEqual(estimateTrip(0, 24), { distanceKm: 0, durationMinutes: 0 });
    assert.deepEqual(estimateTrip(1, 24), { distanceKm: 1, durationMinutes: 3 });
    assert.deepEqual(estimateTrip(24, 24), { distanceKm: 24, durationMinutes: 60 });
    assert.deepEqual(estimateTrip(0.1, 24), { distanceKm: 0.1, durationMinutes: 1 });
  });
});
