import { once } from 'node:events';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import { query, closePool } from '../src/config/db.js';
import { connectRedis, closeRedis, redis } from '../src/config/redis.js';
import { runMigrations } from '../src/config/migrate.js';

export const TEST_PASSWORD = 'TestPass123';

export async function resetDatabase() {
  await runMigrations({ silent: true });
  await query(`
    TRUNCATE payment_events, payments, ride_events, ride_offers, rides, vehicles, driver_profiles, users
    RESTART IDENTITY CASCADE
  `);
  await clearRateLimitKeys();
}

async function clearRateLimitKeys() {
  if (!redis.isReady) return;
  const keys = await redis.keys('rate:*');
  if (keys.length > 0) await redis.del(keys);
}

export async function createUser({
  role = 'RIDER',
  name = 'Test User',
  email = `user.${Date.now()}.${Math.random().toString(16).slice(2)}@govia.test`,
  password = TEST_PASSWORD,
  isOnline = role === 'DRIVER',
  vehicle = role === 'DRIVER',
} = {}) {
  const passwordHash = await bcrypt.hash(password, 4);
  const inserted = await query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING user_id, name, email, role`,
    [name, email, passwordHash, role],
  );
  const user = inserted.rows[0];
  if (role === 'DRIVER') {
    await query('INSERT INTO driver_profiles (driver_id, is_online) VALUES ($1, $2)', [user.user_id, isOnline]);
    if (vehicle) {
      await query(
        `INSERT INTO vehicles (driver_id, registration_no, model)
         VALUES ($1, $2, 'Test Sedan')`,
        [user.user_id, `TEST${String(user.user_id).padStart(4, '0')}`],
      );
    }
  }
  return {
    userId: Number(user.user_id),
    name: user.name,
    email: user.email,
    role: user.role,
    password,
  };
}

export async function createTestServer() {
  await connectRedis();
  await resetDatabase();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  return {
    baseUrl,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await closeRedis().catch(() => {});
      await closePool().catch(() => {});
    },
  };
}

export async function request(baseUrl, method, path, { token, body, headers = {} } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, body: json };
}

export async function login(baseUrl, email, password = TEST_PASSWORD) {
  const result = await request(baseUrl, 'POST', '/auth/login', { body: { email, password } });
  return { ...result, token: result.body?.data?.token };
}

export async function setDriverLocation(driverId, latitude = 30.7206, longitude = 76.7029) {
  await redis.set(
    `driver:location:${driverId}`,
    JSON.stringify({ latitude, longitude, timestamp: new Date().toISOString() }),
    { EX: 30 },
  );
}

export async function clearDriverLocation(driverId) {
  if (redis.isReady) await redis.del(`driver:location:${driverId}`);
}

export async function waitFor(fn, { timeoutMs = 5000, intervalMs = 50, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

export async function waitForOffer(baseUrl, driverToken, rideId) {
  return waitFor(async () => {
    const response = await request(baseUrl, 'GET', '/drivers/me/offers', { token: driverToken });
    const offers = response.body?.data?.offers || [];
    return offers.find((offer) => offer.rideId === rideId) || null;
  }, { label: `offer for ride ${rideId}` });
}

export async function bookRide(baseUrl, token, { idempotencyKey, trip = TRIP } = {}) {
  return request(baseUrl, 'POST', '/rides', {
    token,
    body: trip,
    headers: { 'Idempotency-Key': idempotencyKey || `test-${Date.now()}-${Math.random().toString(16).slice(2)}` },
  });
}

export const TRIP = {
  pickupName: 'Chitkara University',
  pickupLat: 30.5157,
  pickupLng: 76.6592,
  destinationName: 'Elante Mall',
  destinationLat: 30.7054,
  destinationLng: 76.8010,
};
