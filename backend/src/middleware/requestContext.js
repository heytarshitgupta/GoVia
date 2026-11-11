import crypto from 'node:crypto';
import { recordRequest } from '../utils/metrics.js';
import { logger } from '../utils/logger.js';

const SAFE_ROUTE_PATTERN = /^\/[a-zA-Z0-9/:_-]*$/;

/** Attaches a request id, measures duration and emits one structured log line. */
export function requestContext(req, res, next) {
  const requestId = req.headers['x-request-id'] || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  const startedAt = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const route = req.route ? `${req.baseUrl}${req.route.path}` : req.baseUrl || req.path;
    const safeRoute = SAFE_ROUTE_PATTERN.test(route) ? route : 'unmatched';
    recordRequest({ method: req.method, route: safeRoute, status: res.statusCode, durationMs });

    logger.info('http_request', {
      requestId,
      method: req.method,
      route: safeRoute,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    });
  });

  next();
}
