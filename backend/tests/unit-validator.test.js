import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Validator, normaliseRegistration } from '../src/utils/validate.js';
import { ApiError } from '../src/utils/errors.js';

describe('Request validator', () => {
  test('normalises email addresses and rejects malformed ones', () => {
    const v = new Validator();
    assert.equal(v.email('  Rider@Example.COM '), 'rider@example.com');
    assert.equal(v.email('not-an-email'), null);
    assert.equal(v.errors.length, 1);
    assert.equal(v.errors[0].field, 'email');
  });

  test('enforces password length and character mix', () => {
    const valid = new Validator();
    assert.equal(valid.password('Secret123'), 'Secret123');

    const invalid = new Validator();
    assert.equal(invalid.password('short'), 'short');
    assert.equal(invalid.password('alllettersonly'), 'alllettersonly');
    assert.equal(invalid.errors.length, 3);
  });

  test('trims strings and enforces min and max', () => {
    const v = new Validator();
    assert.equal(v.string('  Ada  ', 'name', { min: 2, max: 10 }), 'Ada');
    v.string('A', 'name', { min: 2, max: 10 });
    v.string('This name is far too long', 'name', { min: 2, max: 10 });
    assert.equal(v.errors.length, 2);
  });

  test('validates numbers, ranges and coordinates', () => {
    const v = new Validator();
    assert.equal(v.number('12.5', 'radius', { min: 1, max: 25 }), 12.5);
    assert.equal(v.number('0', 'radius', { min: 1, max: 25 }), null);
    assert.equal(v.number('abc', 'radius'), null);

    const coords = v.coordinates(200, 76, 'pickup');
    assert.equal(coords.latitude, null);
    assert.equal(coords.longitude, 76);
    assert.ok(v.errors.some((error) => error.field === 'pickup_lat'));
  });

  test('rejects the null island coordinate pair', () => {
    const v = new Validator();
    v.coordinates(0, 0, 'destination');
    assert.equal(v.errors.length, 1);
    assert.match(v.errors[0].message, /not a valid trip endpoint/);
  });

  test('validates enums and throws one structured 400', () => {
    const v = new Validator();
    assert.equal(v.enum('RIDER', 'role', ['RIDER', 'DRIVER']), 'RIDER');
    v.enum('ADMIN', 'role', ['RIDER', 'DRIVER']);
    assert.throws(
      () => v.throwIfInvalid(),
      (error) => error instanceof ApiError
        && error.status === 400
        && error.code === 'INVALID_REQUEST'
        && Array.isArray(error.details)
        && error.details[0].field === 'role',
    );
  });

  test('normalises vehicle registration numbers', () => {
    assert.equal(normaliseRegistration(' ch 01 ab 1234 '), 'CH01AB1234');
  });
});
