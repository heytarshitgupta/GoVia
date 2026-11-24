import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import env from '../../config/env.js';
import { query, withTransaction } from '../../config/db.js';
import { redis, isRedisReady } from '../../config/redis.js';
import { OFFER_STATUS, RIDE_STATUS } from '../../config/constants.js';
import { cacheAside, cacheDelete } from '../../utils/cache.js';
import { ApiError } from '../../utils/errors.js';
import { createBooking } from '../rides/ride.service.js';
import { acceptOffer } from '../matching/offer.service.js';

const LAB_CACHE_KEY = 'cache:lab:summary';
const LAB_CACHE_TTL_SECONDS = 60;
const LAB_PREFIX = 'lab-';

async function createLabAccount(client, { role, suffix, name }) {
  const email = `${LAB_PREFIX}${role.toLowerCase()}.${suffix}@govia.demo`;
  const passwordHash = await bcrypt.hash(`Lab-${suffix}-Pass1`, 4);
  const user = await client.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING user_id`,
    [name, email, passwordHash, role],
  );
  return Number(user.rows[0].user_id);
}

async function createLabDriver(client, suffix) {
  const driverId = await createLabAccount(client, { role: 'DRIVER', suffix, name: `Lab Driver ${suffix}` });
  await client.query('INSERT INTO driver_profiles (driver_id, is_online) VALUES ($1, TRUE)', [driverId]);
  await client.query(
    `INSERT INTO vehicles (driver_id, registration_no, model) VALUES ($1, $2, $3)`,
    [driverId, `LAB${suffix.slice(0, 6).toUpperCase()}`, 'Demo Sedan'],
  );
  return driverId;
}

async function insertLabRide(client, { riderId, suffix, label, pickup, destination }) {
  const ride = await client.query(
    `INSERT INTO rides (
       rider_id, pickup_name, pickup_lat, pickup_lng,
       destination_name, destination_lat, destination_lng,
       estimated_distance_km, estimated_duration_minutes, estimated_fare,
       status, request_key, request_fingerprint
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 8.4, 21, 182.80, 'REQUESTED', $8, $9)
     RETURNING ride_id`,
    [
      riderId,
      pickup.name, pickup.latitude, pickup.longitude,
      destination.name, destination.latitude, destination.longitude,
      `${LAB_PREFIX}${label}-${suffix}`,
      crypto.createHash('sha256').update(`${label}-${suffix}`).digest('hex'),
    ],
  );
  return Number(ride.rows[0].ride_id);
}

async function cleanupLabUsers(userIds, rideIds) {
  if (rideIds.length > 0) {
    await query('DELETE FROM rides WHERE ride_id = ANY($1::bigint[])', [rideIds]);
  }
  if (userIds.length > 0) {
    await query('DELETE FROM users WHERE user_id = ANY($1::bigint[])', [userIds]);
  }
}

/** Demo 1: real cache-aside read with a dedicated, invalidatable key. */
export async function runCacheDemo({ refresh = false } = {}) {
  const key = LAB_CACHE_KEY;
  const result = await cacheAside({
    key,
    ttlSeconds: LAB_CACHE_TTL_SECONDS,
    forceRefresh: refresh,
    loader: async () => {
      const started = Date.now();
      const rows = await query(`
        SELECT
          (SELECT count(*)::int FROM rides) AS ride_count,
          (SELECT count(*)::int FROM rides WHERE status = 'COMPLETED') AS completed_rides,
          (SELECT COALESCE(sum(amount), 0)::numeric(12,2) FROM payments WHERE status = 'SUCCESS') AS simulated_revenue
      `);
      return {
        ...rows.rows[0],
        simulated_revenue: Number(rows.rows[0].simulated_revenue),
        source: 'PostgreSQL aggregate',
        dbDurationMs: Date.now() - started,
        cachedAt: new Date().toISOString(),
      };
    },
  });

  let ttl = null;
  if (isRedisReady()) {
    try {
      ttl = await redis.ttl(key);
    } catch {
      ttl = null;
    }
  }

  return {
    key,
    hit: result.hit,
    durationMs: result.durationMs,
    ttlSeconds: ttl,
    redisAvailable: isRedisReady(),
    value: result.data,
    explanation: result.hit
      ? 'The value was served from Redis without querying PostgreSQL.'
      : 'The value was loaded from PostgreSQL and written to Redis for the TTL window.',
  };
}

export async function invalidateCacheDemo() {
  await cacheDelete(LAB_CACHE_KEY);
  return { key: LAB_CACHE_KEY, invalidated: true };
}

/** Demo 2: two concurrent acceptances for the same driver, real transactions. */
export async function runRaceDemo() {
  const suffix = crypto.randomUUID().slice(0, 8);
  const userIds = [];
  const rideIds = [];
  let driverId;

  try {
    const fixture = await withTransaction(async (client) => {
      const riderA = await createLabAccount(client, { role: 'RIDER', suffix: `a${suffix}`, name: 'Lab Rider A' });
      const riderB = await createLabAccount(client, { role: 'RIDER', suffix: `b${suffix}`, name: 'Lab Rider B' });
      const driver = await createLabDriver(client, suffix);
      userIds.push(riderA, riderB, driver);

      const rideA = await insertLabRide(client, {
        riderId: riderA, suffix, label: 'A',
        pickup: { name: 'Chitkara University', latitude: 30.5157, longitude: 76.6592 },
        destination: { name: 'Rajpura', latitude: 30.4777, longitude: 76.5938 },
      });
      const rideB = await insertLabRide(client, {
        riderId: riderB, suffix, label: 'B',
        pickup: { name: 'Chandigarh Sector 17', latitude: 30.7401, longitude: 76.7826 },
        destination: { name: 'Mohali Phase 7', latitude: 30.7206, longitude: 76.7029 },
      });
      rideIds.push(rideA, rideB);

      const expiresAt = new Date(Date.now() + 60_000);
      const offers = await client.query(
        `INSERT INTO ride_offers (ride_id, driver_id, status, expires_at)
         VALUES ($1, $3, 'PENDING', $4), ($2, $3, 'PENDING', $4)
         RETURNING offer_id, ride_id`,
        [rideA, rideB, driver, expiresAt],
      );

      return { driver, offers: offers.rows };
    });

    driverId = fixture.driver;
    if (isRedisReady()) {
      await redis.set(
        `driver:location:${driverId}`,
        JSON.stringify({ latitude: 30.7206, longitude: 76.7029, timestamp: new Date().toISOString() }),
        { EX: 60 },
      );
    }

    const attempt = async (offer) => {
      try {
        const ride = await acceptOffer(Number(offer.offer_id), { userId: driverId, role: 'DRIVER' });
        return { offerId: Number(offer.offer_id), rideId: Number(offer.ride_id), outcome: 'SUCCESS', httpStatus: 200, rideStatus: ride.status };
      } catch (error) {
        return {
          offerId: Number(offer.offer_id),
          rideId: Number(offer.ride_id),
          outcome: 'CONFLICT',
          httpStatus: error instanceof ApiError ? error.status : 500,
          code: error instanceof ApiError ? error.code : 'INTERNAL_ERROR',
          message: error.message,
        };
      }
    };

    const results = await Promise.all([attempt(fixture.offers[0]), attempt(fixture.offers[1])]);

    const active = await query(
      `SELECT ride_id, status, driver_id FROM rides
        WHERE driver_id = $1 AND status IN ('ASSIGNED','ARRIVED','IN_PROGRESS')`,
      [driverId],
    );
    const finalRides = await query(
      'SELECT ride_id, status, driver_id FROM rides WHERE ride_id = ANY($1::bigint[]) ORDER BY ride_id',
      [rideIds],
    );

    return {
      driverId,
      attempts: results,
      successfulAssignments: results.filter((r) => r.outcome === 'SUCCESS').length,
      conflicts: results.filter((r) => r.outcome === 'CONFLICT').length,
      driverActiveRides: active.rowCount,
      finalRides: finalRides.rows.map((row) => ({
        rideId: Number(row.ride_id), status: row.status, driverId: row.driver_id ? Number(row.driver_id) : null,
      })),
      explanation: 'Both requests used the real acceptOffer transaction. The driver row lock and uq_driver_active_ride constraint allow exactly one assignment.',
    };
  } finally {
    await cleanupLabUsers(userIds, rideIds).catch(() => {});
    if (driverId && isRedisReady()) await redis.del(`driver:location:${driverId}`).catch(() => {});
  }
}

/** Demo 3: same Idempotency-Key submitted twice through the real booking service. */
export async function runIdempotencyDemo() {
  const suffix = crypto.randomUUID().slice(0, 8);
  const userIds = [];
  const rideIds = [];
  try {
    const riderId = await withTransaction((client) => createLabAccount(client, {
      role: 'RIDER', suffix: `idem${suffix}`, name: 'Lab Idempotency Rider',
    }));
    userIds.push(riderId);

    const payload = {
      pickupName: 'Chitkara University',
      pickupLat: 30.5157,
      pickupLng: 76.6592,
      destinationName: 'Elante Mall',
      destinationLat: 30.7054,
      destinationLng: 76.8010,
    };
    const key = `lab-idem-${suffix}-001`;
    const actor = { user_id: riderId, role: 'RIDER' };

    const first = await createBooking(payload, actor, key);
    const second = await createBooking(payload, actor, key);

    const stored = await query(
      'SELECT ride_id, request_key FROM rides WHERE rider_id = $1 ORDER BY ride_id',
      [riderId],
    );
    rideIds.push(...stored.rows.map((row) => Number(row.ride_id)));

    return {
      idempotencyKey: key,
      first: { rideId: first.ride.rideId, replayed: first.replayed, status: first.ride.status, fare: first.ride.estimatedFare },
      second: { rideId: second.ride.rideId, replayed: second.replayed, status: second.ride.status, fare: second.ride.estimatedFare },
      sameRideReturned: first.ride.rideId === second.ride.rideId,
      databaseRowsCreated: stored.rowCount,
      storedRides: stored.rows.map((row) => ({ rideId: Number(row.ride_id), requestKey: row.request_key })),
      explanation: 'The unique index uq_rider_request_key plus the replay lookup guarantee one ride per (rider, key).',
    };
  } finally {
    await cleanupLabUsers(userIds, rideIds).catch(() => {});
  }
}

/** Demo 4: controlled failure inside a transaction proves rollback. */
export async function runRollbackDemo(adminUserId) {
  const before = await query('SELECT count(*)::int AS total FROM rides');
  const beforeCount = before.rows[0].total;
  let caughtMessage = null;

  try {
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO rides (
           rider_id, pickup_name, pickup_lat, pickup_lng,
           destination_name, destination_lat, destination_lng,
           estimated_distance_km, estimated_duration_minutes, estimated_fare,
           status, request_key, request_fingerprint
         ) VALUES ($1, 'Rollback demo pickup', 30.5157, 76.6592,
                   'Rollback demo destination', 30.7401, 76.7826,
                   8.40, 21, 182.80, 'REQUESTED', $2, $3)`,
        [adminUserId, `lab-rollback-${crypto.randomUUID()}`, crypto.createHash('sha256').update('rollback').digest('hex')],
      );
      throw new Error('Intentional demonstration failure to trigger ROLLBACK');
    });
  } catch (error) {
    caughtMessage = error.message;
  }

  const after = await query('SELECT count(*)::int AS total FROM rides');
  const afterCount = after.rows[0].total;

  return {
    transactionStarted: true,
    insertedRowInsideTransaction: true,
    failureInjected: caughtMessage,
    rolledBack: afterCount === beforeCount,
    rideCountBefore: beforeCount,
    rideCountAfter: afterCount,
    explanation: 'The INSERT ran inside BEGIN…COMMIT, then an error triggered ROLLBACK. The row count is unchanged, proving no partial record remains.',
  };
}

export async function getLabStatus() {
  return {
    demoMode: env.demoMode,
    cacheTtlSeconds: LAB_CACHE_TTL_SECONDS,
    offerTimeoutSeconds: env.offerTimeoutSeconds,
    matchingTimeoutSeconds: env.matchingTimeoutSeconds,
    operationalDatabase: env.nodeEnv === 'test' ? 'govia_test_db' : 'configured DATABASE_URL',
    note: 'Lab fixtures use isolated @govia.demo accounts and are deleted after each run.',
  };
}
