import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const required = ['DATABASE_URL', 'JWT_SECRET'];

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: toInt(process.env.PORT, 8000),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5174',
  logLevel: process.env.LOG_LEVEL || 'info',
  demoMode: (process.env.DEMO_MODE || 'true') === 'true',

  databaseUrl: process.env.DATABASE_URL,
  testDatabaseUrl: process.env.TEST_DATABASE_URL,
  pgPoolMax: toInt(process.env.PG_POOL_MAX, 10),

  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',

  jwtSecret: process.env.JWT_SECRET,
  jwtExpiry: process.env.JWT_EXPIRY || '8h',
  bcryptRounds: toInt(process.env.BCRYPT_ROUNDS, 10),

  paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET || '',

  offerTimeoutSeconds: toInt(process.env.OFFER_TIMEOUT_SECONDS, 15),
  matchingTimeoutSeconds: toInt(process.env.MATCHING_TIMEOUT_SECONDS, 60),
  locationTtlSeconds: toInt(process.env.LOCATION_TTL_SECONDS, 30),
  locationFreshnessSeconds: toInt(process.env.LOCATION_FRESHNESS_SECONDS, 15),
  locationUpdateIntervalSeconds: toInt(process.env.LOCATION_UPDATE_INTERVAL_SECONDS, 5),

  fare: {
    base: toNumber(process.env.FARE_BASE, 40),
    perKm: toNumber(process.env.FARE_PER_KM, 12),
    perMinute: toNumber(process.env.FARE_PER_MINUTE, 2),
    averageSpeedKmh: toNumber(process.env.AVERAGE_SPEED_KMH, 24),
  },
};

const missing = required.filter((key) => !process.env[key]);
if (missing.length > 0) {
  const message = `Missing required environment variables: ${missing.join(', ')}. Copy backend/.env.example to backend/.env and configure it.`;
  if (env.nodeEnv === 'test') {
    throw new Error(message);
  }
  console.error(`[config] ${message}`);
  process.exit(1);
}

export default env;
