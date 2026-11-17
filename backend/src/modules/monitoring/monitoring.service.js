import env from '../../config/env.js';
import { checkDatabase } from '../../config/db.js';
import { checkRedis, isRedisReady } from '../../config/redis.js';
import { metricsSnapshot } from '../../utils/metrics.js';

export async function getHealthSummary() {
  const [database, redis] = await Promise.all([checkDatabase().catch(() => ({ ok: false, latencyMs: null })), checkRedis()]);
  return {
    status: database.ok ? (redis.ok ? 'ok' : 'degraded') : 'unavailable',
    service: 'govia-backend',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    checks: {
      database: { ok: database.ok, latencyMs: database.latencyMs },
      redis: { ok: redis.ok, latencyMs: redis.latencyMs },
    },
  };
}

export async function getDetailedMonitoring() {
  const health = await getHealthSummary();
  const metrics = metricsSnapshot();
  return {
    health,
    metrics,
    process: {
      nodeVersion: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      memoryUsedMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      environment: env.nodeEnv,
    },
    configuration: {
      pgPoolMax: env.pgPoolMax,
      offerTimeoutSeconds: env.offerTimeoutSeconds,
      matchingTimeoutSeconds: env.matchingTimeoutSeconds,
      locationTtlSeconds: env.locationTtlSeconds,
      locationFreshnessSeconds: env.locationFreshnessSeconds,
      cacheAsides: ['fare configuration', 'driver vehicle profile', 'admin dashboard summary'],
      redisAvailable: isRedisReady(),
    },
    targets: {
      monthlyBookingAvailability: '99.9% (design target, not measured in this prototype)',
      p95ApiLatencyMs: 500,
      matchingSecondsWhenConditionsPermit: 10,
      note: 'Targets come from the design report. Live values above are actual measurements for this process.',
    },
    demoMode: env.demoMode,
  };
}
