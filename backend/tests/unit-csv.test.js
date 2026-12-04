import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { csvEscape, toCsv, csvFilename } from '../src/utils/csv.js';

describe('CSV utilities', () => {
  test('escapes commas, quotes, newlines and nulls', () => {
    assert.equal(csvEscape('plain'), 'plain');
    assert.equal(csvEscape(null), '');
    assert.equal(csvEscape(undefined), '');
    assert.equal(csvEscape(42), '42');
    assert.equal(csvEscape('Sector 17, Chandigarh'), '"Sector 17, Chandigarh"');
    assert.equal(csvEscape('He said "go"'), '"He said ""go"""');
    assert.equal(csvEscape('line\nbreak'), '"line\nbreak"');
  });

  test('builds a header and rows in column order', () => {
    const csv = toCsv(
      [
        { key: 'rideId', label: 'Ride' },
        { key: 'rider' },
        { key: 'fare', value: (row) => row.fare.toFixed(2) },
      ],
      [
        { rideId: 1, rider: 'Ada, Lovelace', fare: 120 },
        { rideId: 2, rider: 'Grace', fare: 80.5 },
      ],
    );
    assert.equal(csv, 'Ride,rider,fare\n1,"Ada, Lovelace",120.00\n2,Grace,80.50\n');
  });

  test('supports empty exports and dated filenames', () => {
    assert.equal(toCsv([{ key: 'a' }], []), 'a\n');
    assert.equal(csvFilename('govia-rides', new Date('2026-12-04T10:00:00Z')), 'govia-rides-2026-12-04.csv');
  });
});
