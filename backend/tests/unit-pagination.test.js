import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePagination, paginationMeta } from '../src/utils/pagination.js';
import { ApiError } from '../src/utils/errors.js';

describe('Pagination utilities', () => {
  test('applies defaults and computes the offset', () => {
    assert.deepEqual(parsePagination({}), { page: 1, limit: 10, offset: 0 });
    assert.deepEqual(parsePagination({ page: '3', limit: '25' }), { page: 3, limit: 25, offset: 50 });
    assert.deepEqual(parsePagination({}, { defaultLimit: 20, maxLimit: 50 }), { page: 1, limit: 20, offset: 0 });
  });

  test('rejects invalid page and limit values', () => {
    for (const query of [{ page: '0' }, { page: '-1' }, { page: 'abc' }, { limit: '0' }, { limit: '101' }]) {
      assert.throws(
        () => parsePagination(query),
        (error) => error instanceof ApiError && error.status === 400,
        `expected 400 for ${JSON.stringify(query)}`,
      );
    }
  });

  test('builds pagination metadata with a minimum of one page', () => {
    assert.deepEqual(paginationMeta(0, 1, 10), { total: 0, page: 1, limit: 10, totalPages: 1 });
    assert.deepEqual(paginationMeta(11, 2, 10), { total: 11, page: 2, limit: 10, totalPages: 2 });
    assert.deepEqual(paginationMeta(100, 1, 25), { total: 100, page: 1, limit: 25, totalPages: 4 });
  });
});
