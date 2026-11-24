import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { pool, withTransaction } from '../src/config/db.js';
import env from '../src/config/env.js';

const DEMO_PASSWORD = 'Govia@123';

const demoUsers = [
  { name: 'GoVia Admin', email: 'admin@govia.demo', role: 'ADMIN' },
  { name: 'Aarav Mehta', email: 'rider1@govia.demo', role: 'RIDER' },
  { name: 'Simran Kaur', email: 'rider2@govia.demo', role: 'RIDER' },
  { name: 'Rohan Verma', email: 'driver1@govia.demo', role: 'DRIVER', vehicle: { registrationNo: 'CH01AB1234', model: 'Maruti Suzuki Dzire' } },
  { name: 'Neha Sharma', email: 'driver2@govia.demo', role: 'DRIVER', vehicle: { registrationNo: 'PB65CD5678', model: 'Hyundai Aura' } },
  { name: 'Karan Singh', email: 'driver3@govia.demo', role: 'DRIVER', vehicle: { registrationNo: 'CH01EF9012', model: 'Tata Tigor' } },
];

const history = [
  {
    rider: 'rider1@govia.demo', driver: 'driver1@govia.demo', key: 'seed-r1-completed-1', status: 'COMPLETED',
    pickup: ['Chitkara University', 30.5157, 76.6592], destination: ['Elante Mall', 30.7054, 76.8010],
    fare: 466.98, distance: 25.08, duration: 63, payment: 'SUCCESS', daysAgo: 5,
  },
  {
    rider: 'rider1@govia.demo', driver: 'driver1@govia.demo', key: 'seed-r1-completed-2', status: 'COMPLETED',
    pickup: ['Chandigarh Railway Station', 30.7022, 76.8215], destination: ['Chandigarh Sector 17', 30.7401, 76.7826],
    fare: 135.42, distance: 5.62, duration: 14, payment: 'SUCCESS', daysAgo: 3,
  },
  {
    rider: 'rider1@govia.demo', driver: 'driver2@govia.demo', key: 'seed-r1-completed-3', status: 'COMPLETED',
    pickup: ['Mohali Phase 7', 30.7206, 76.7029], destination: ['Chandigarh Airport', 30.6735, 76.7885],
    fare: 204.64, distance: 9.72, duration: 24, payment: 'SUCCESS', daysAgo: 1,
  },
  {
    rider: 'rider2@govia.demo', driver: 'driver2@govia.demo', key: 'seed-r2-completed-1', status: 'COMPLETED',
    pickup: ['Rajpura', 30.4777, 76.5938], destination: ['Chitkara University', 30.5157, 76.6592],
    fare: 168.74, distance: 7.56, duration: 19, payment: 'SUCCESS', daysAgo: 2,
  },
  {
    rider: 'rider2@govia.demo', driver: 'driver3@govia.demo', key: 'seed-r2-cancelled-1', status: 'CANCELLED',
    pickup: ['Elante Mall', 30.7054, 76.8010], destination: ['Chandigarh Airport', 30.6735, 76.7885],
    fare: 102.95, distance: 3.75, duration: 9, payment: null, daysAgo: 4, cancelReason: 'Cancelled by rider',
  },
  {
    rider: 'rider1@govia.demo', driver: null, key: 'seed-r1-cancelled-1', status: 'CANCELLED',
    pickup: ['Chandigarh Sector 17', 30.7401, 76.7826], destination: ['Rajpura', 30.4777, 76.5938],
    fare: 623.82, distance: 34.32, duration: 86, payment: null, daysAgo: 6,
    cancelReason: 'NO_DRIVER_AVAILABLE: no driver accepted the ride before the matching deadline',
  },
];

async function ensureUser(client, user, passwordHash) {
  const existing = await client.query('SELECT user_id, role FROM users WHERE lower(email) = lower($1)', [user.email]);
  if (existing.rowCount > 0) return Number(existing.rows[0].user_id);

  const inserted = await client.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING user_id`,
    [user.name, user.email, passwordHash, user.role],
  );
  return Number(inserted.rows[0].user_id);
}

async function ensureDriver(client, userId, vehicle) {
  await client.query(
    'INSERT INTO driver_profiles (driver_id) VALUES ($1) ON CONFLICT (driver_id) DO NOTHING',
    [userId],
  );
  if (vehicle) {
    await client.query(
      `INSERT INTO vehicles (driver_id, registration_no, model)
       VALUES ($1, $2, $3)
       ON CONFLICT (driver_id) DO NOTHING`,
      [userId, vehicle.registrationNo, vehicle.model],
    );
  }
}

async function ensureHistoryRide(client, ride, ids) {
  const exists = await client.query('SELECT 1 FROM rides WHERE rider_id = $1 AND request_key = $2', [ids.rider, ride.key]);
  if (exists.rowCount > 0) return null;

  const fingerprint = crypto.createHash('sha256').update(ride.key).digest('hex');
  const status = ride.status;
  const result = await client.query(
    `INSERT INTO rides (
       rider_id, driver_id, pickup_name, pickup_lat, pickup_lng,
       destination_name, destination_lat, destination_lng,
       estimated_distance_km, estimated_duration_minutes, estimated_fare,
       status, request_key, request_fingerprint,
       created_at, started_at, completed_at, cancelled_at, cancellation_reason
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::text, $13, $14,
               now() - ($15::int || ' days')::interval,
               CASE WHEN $12::text = 'COMPLETED' THEN now() - ($15::int || ' days')::interval + interval '5 minutes' END,
               CASE WHEN $12::text = 'COMPLETED' THEN now() - ($15::int || ' days')::interval + interval '25 minutes' END,
               CASE WHEN $12::text = 'CANCELLED' THEN now() - ($15::int || ' days')::interval + interval '2 minutes' END,
               $16)
     RETURNING ride_id`,
    [
      ids.rider, ids.driver,
      ride.pickup[0], ride.pickup[1], ride.pickup[2],
      ride.destination[0], ride.destination[1], ride.destination[2],
      ride.distance, ride.duration, ride.fare,
      status, ride.key, fingerprint, ride.daysAgo, ride.cancelReason || null,
    ],
  );
  const rideId = Number(result.rows[0].ride_id);

  await client.query(
    `INSERT INTO ride_events (ride_id, status, actor_id, note, created_at)
     VALUES ($1, 'REQUESTED', $2, 'Seeded demonstration ride', now() - ($3::int || ' days')::interval)`,
    [rideId, ids.rider, ride.daysAgo],
  );
  if (status === 'COMPLETED') {
    await client.query(
      `INSERT INTO ride_events (ride_id, status, actor_id, note, created_at)
       VALUES ($1, 'COMPLETED', $2, 'Seeded demonstration ride completed', now() - ($3::int || ' days')::interval + interval '25 minutes')`,
      [rideId, ids.driver, ride.daysAgo],
    );
  }

  if (ride.payment) {
    await client.query(
      `INSERT INTO payments (ride_id, amount, status, method, provider_ref, attempt_count, created_at, updated_at)
       VALUES ($1, $2, $3, 'UPI', $4, 1,
               now() - ($5::int || ' days')::interval + interval '30 minutes',
               now() - ($5::int || ' days')::interval + interval '31 minutes')`,
      [rideId, ride.fare, ride.payment, `SIM-SEED-${ride.key.toUpperCase()}`, ride.daysAgo],
    );
  }

  return rideId;
}

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.bcryptRounds);
  const createdRides = [];

  await withTransaction(async (client) => {
    const idsByEmail = new Map();
    for (const user of demoUsers) {
      const id = await ensureUser(client, user, passwordHash);
      idsByEmail.set(user.email, id);
      if (user.role === 'DRIVER') await ensureDriver(client, id, user.vehicle);
    }

    for (const ride of history) {
      const rideId = await ensureHistoryRide(client, ride, {
        rider: idsByEmail.get(ride.rider),
        driver: ride.driver ? idsByEmail.get(ride.driver) : null,
      });
      if (rideId) createdRides.push(rideId);
    }

    // Seed drivers start offline so the demonstration can show going online.
    await client.query(
      `UPDATE driver_profiles SET is_online = FALSE
        WHERE driver_id = ANY($1::bigint[])`,
      [[...idsByEmail.entries()].filter(([email]) => email.startsWith('driver')).map(([, id]) => id)],
    );
  });

  console.log('[seed] GoVia demonstration data is ready');
  console.log(`[seed] new historical rides inserted: ${createdRides.length}`);
  console.log('[seed] local demo accounts (password for all: ' + DEMO_PASSWORD + ')');
  for (const user of demoUsers) console.log(`[seed]   ${user.role.padEnd(6)} ${user.email}`);
  console.log('[seed] seeded records are demonstration data, not real customer activity.');
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error(`[seed] failed: ${error.message}`);
    await pool.end();
    process.exitCode = 1;
  });
