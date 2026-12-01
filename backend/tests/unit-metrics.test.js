import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  percentile, metricsSnapshot, recordRequest, recordCacheHit, recordCacheMiss,
  recordMatchingAttempt, recordMatchingAssignment, recordBookingConflict,
  recordSocketEvent, setSocketConnections, recordRateLimitRejection,
} from '../src/utils/metrics.js';

describe('Operational metrics', () => {
  test('percentile returns null for no samples and clamps the high tail', () => {
    assert.equal(percentile([], 95), null);
    assert.equal(percentile([10], 50), 10);
    assert.equal(percentile([10], 99), 10);
    assert.equal(percentile([1, 2, 3, 4, 5], 50), 3);
    assert.equal(percentile([1, 2, 3, 4, 5], 100), 5);
  });

  test('records requests, failures and latency samples', () => {
    recordRequest({ method: 'GET', route: '/health', status: 200, durationMs: 4 });
    recordRequest({ method: 'POST', route: '/rides', status: 201, durationMs: 12 });
    recordRequest({ method: 'GET', route: '/rides/:id', status: 404, durationMs: 8 });
    recordRequest({ method: 'GET', route: '/admin', status: 500, durationMs: 20 });

    const snapshot = metricsSnapshot();
    assert.equal(snapshot.requests.total, 4);
    assert.deepEqual(snapshot.requests.statusCounts, { 200: 1, 201: 1, 404: 1, 500: 1 });
    assert.equal(snapshot.requests.failed, 2);
    assert.equal(snapshot.requests.errorRatePercent, 50);
    assert.equal(snapshot.latency.samples, 4);
    assert.equal(snapshot.latency.averageMs, 11);
    assert.ok(snapshot.latency.p95Ms >= 12);
    assert.ok(snapshot.uptimeSeconds >= 0);
  });

  test('aggregates cache, matching, socket and rate-limit counters', () => {
    recordCacheHit();
    recordCacheHit();
    recordCacheMiss();
    recordMatchingAttempt(30);
    recordMatchingAttempt(50);
    recordMatchingAssignment();
    recordBookingConflict();
    recordSocketEvent();
    recordSocketEvent();
    setSocketConnections(3);
    recordRateLimitRejection();

    const snapshot = metricsSnapshot();
    assert.deepEqual(snapshot.cache, { hits: 2, misses: 1, hitRatioPercent: 66.67 });
    assert.deepEqual(snapshot.matching, { attempts: 2, assignments: 1, averageDurationMs: 40 });
    assert.equal(snapshot.bookingConflicts, 1);
    assert.deepEqual(snapshot.sockets, { activeConnections: 3, eventsEmitted: 2 });
    assert.equal(snapshot.rateLimitRejections, 1);
  });
});
