import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, badRequest, unauthorized, forbidden, notFound, conflict, tooManyRequests, serviceUnavailable, asyncHandler } from '../src/utils/errors.js';

describe('API error helpers', () => {
  test('construct status, code, message and details', () => {
    const error = new ApiError(409, 'INVALID_TRANSITION', 'Cannot cancel now', [{ field: 'status' }]);
    assert.ok(error instanceof Error);
    assert.equal(error.name, 'ApiError');
    assert.equal(error.status, 409);
    assert.equal(error.code, 'INVALID_TRANSITION');
    assert.equal(error.message, 'Cannot cancel now');
    assert.deepEqual(error.details, [{ field: 'status' }]);
  });

  test('exposes the documented status and code pairs', () => {
    assert.deepEqual([badRequest('bad').status, badRequest('bad').code], [400, 'INVALID_REQUEST']);
    assert.deepEqual([unauthorized().status, unauthorized().code], [401, 'UNAUTHENTICATED']);
    assert.deepEqual([forbidden().status, forbidden().code], [403, 'FORBIDDEN']);
    assert.deepEqual([notFound().status, notFound().code], [404, 'NOT_FOUND']);
    assert.deepEqual([conflict('ACTIVE_RIDE_EXISTS', 'busy').status, conflict('ACTIVE_RIDE_EXISTS', 'busy').code], [409, 'ACTIVE_RIDE_EXISTS']);
    assert.deepEqual([tooManyRequests().status, tooManyRequests().code], [429, 'RATE_LIMITED']);
    assert.deepEqual([serviceUnavailable().status, serviceUnavailable().code], [503, 'SERVICE_UNAVAILABLE']);
  });

  test('keeps caller-supplied messages and defaults the rest', () => {
    assert.equal(unauthorized('Token expired').message, 'Token expired');
    assert.equal(conflict('DRIVER_OFFLINE', 'Driver is offline').message, 'Driver is offline');
    assert.equal(badRequest('Invalid', [{ field: 'email' }]).details.length, 1);
  });

  test('asyncHandler forwards resolved values and rejected promises', async () => {
    const okHandler = asyncHandler(async (req, res) => {
      res.sent = req.value;
    });
    const res = {};
    let forwarded;
    okHandler({ value: 42 }, res, (error) => { forwarded = error; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(res.sent, 42);
    assert.equal(forwarded, undefined);

    const failure = new Error('boom');
    const failing = asyncHandler(async () => { throw failure; });
    let nextError;
    failing({}, {}, (error) => { nextError = error; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(nextError, failure);
  });
});
