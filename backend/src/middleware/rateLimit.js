import { incrementCounter } from '../utils/cache.js';
import { recordRateLimitRejection } from '../utils/metrics.js';
import { tooManyRequests } from '../utils/errors.js';

/**
 * Redis-backed fixed-window rate limiter. Falls back to an in-memory counter
 * when Redis is unavailable, so the API degrades but does not fail open.
 */
export function rateLimit({ windowSeconds, max, keyPrefix, keyFrom = (req) => req.user?.user_id || req.ip }) {
  return async (req, res, next) => {
    try {
      const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
      const key = `rate:${keyPrefix}:${keyFrom(req)}:${bucket}`;
      const count = await incrementCounter(key, windowSeconds);

      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - count)));

      if (count > max) {
        recordRateLimitRejection();
        res.setHeader('Retry-After', String(windowSeconds));
        return next(tooManyRequests('Too many requests. Please wait a moment and try again.'));
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
