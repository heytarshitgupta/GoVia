import { createClient } from 'redis';
import env from './env.js';

let lastErrorLogAt = 0;

export const redis = createClient({
  url: env.redisUrl,
  socket: {
    reconnectStrategy: (retries) => Math.min(2000, 200 + retries * 200),
  },
});

redis.on('error', (error) => {
  const now = Date.now();
  if (now - lastErrorLogAt > 5000) {
    lastErrorLogAt = now;
    console.error(JSON.stringify({ level: 'error', event: 'redis_error', message: error.message }));
  }
});

redis.on('ready', () => {
  console.log(JSON.stringify({ level: 'info', event: 'redis_ready' }));
});

export async function connectRedis() {
  if (redis.isOpen) return;
  try {
    await redis.connect();
  } catch (error) {
    // The backend degrades gracefully when Redis is unavailable.
    console.error(JSON.stringify({ level: 'warn', event: 'redis_unavailable', message: error.message }));
  }
}

export const isRedisReady = () => redis.isReady;

export async function checkRedis() {
  if (!redis.isReady) return { ok: false, latencyMs: null };
  const started = Date.now();
  try {
    await redis.ping();
    return { ok: true, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: null };
  }
}

export async function closeRedis() {
  if (redis.isOpen) {
    await redis.quit().catch(() => {});
  }
}
