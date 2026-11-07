import { badRequest } from './errors.js';

export function parsePagination(query, { defaultLimit = 10, maxLimit = 100 } = {}) {
  const page = Number.parseInt(query.page ?? '1', 10);
  const limit = Number.parseInt(query.limit ?? String(defaultLimit), 10);

  if (!Number.isInteger(page) || page < 1) {
    throw badRequest('page must be a positive integer');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    throw badRequest(`limit must be between 1 and ${maxLimit}`);
  }

  return { page, limit, offset: (page - 1) * limit };
}

export function paginationMeta(total, page, limit) {
  return {
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
