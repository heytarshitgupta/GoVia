import { redis, isRedisReady } from '../config/redis.js';
import { recordCacheHit, recordCacheMiss } from './metrics.js';
import { logger } from './logger.js';

const safe = async (operation, fallback = null) => {
  if (!isRedisReady()) return fallback;
  try {
    return await operation();
  } catch (error) {
    logger.warn('redis_operation_failed', { message: error.message });
    return fallback;
  }
};

export async function cacheGetJson(key) {
  const value = await safe(() => redis.get(key));
  return value ? JSON.parse(value) : null;
}

export async function cacheSetJson(key, value, ttlSeconds) {
  await safe(() => redis.set(key, JSON.stringify(value), { EX: ttlSeconds }));
}

export async function cacheDelete(...keys) {
  if (keys.length === 0) return;
  await safe(() => redis.del(keys));
}

/**
 * Cache-aside helper. Returns both the data and whether it was a hit so the
 * caller (and the System Design Lab) can report real cache behaviour.
 */
export async function cacheAside({ key, ttlSeconds, loader, cacheable = true, forceRefresh = false }) {
  const started = Date.now();
  if (cacheable && !forceRefresh && isRedisReady()) {
    const cached = await cacheGetJson(key);
    if (cached !== null) {
      recordCacheHit();
      return { data: cached, hit: true, durationMs: Date.now() - started };
    }
  }

  const data = await loader();
  if (cacheable) {
    recordCacheMiss();
    if (isRedisReady()) await cacheSetJson(key, data, ttlSeconds);
  } else {
    recordCacheMiss();
  }
  return { data, hit: false, durationMs: Date.now() - started };
}

/**
 * Cache-aside for a single demonstration key used by the lab. The loader is
 * passed in so the lab can recount a real database aggregate.
 */
export async function getCachedValue(key) {
  if (!isRedisReady()) return { value: null, hit: false };
  const value = await cacheGetJson(key);
  return { value, hit: value !== null };
}

/** Redis-backed fixed-window counter with an in-memory fallback. */
const memoryCounters = new Map();
export async function incrementCounter(key, windowSeconds) {
  if (isRedisReady()) {
    try {
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, windowSeconds);
      return count;
    } catch (error) {
      logger.warn('rate_limit_redis_failed', { message: error.message });
    }
  }
  const now = Date.now();
  const entry = memoryCounters.get(key);
  if (!entry || entry.expiresAt <= now) {
    memoryCounters.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
    return 1;
  }
  entry.count += 1;
  return entry.count;
}
