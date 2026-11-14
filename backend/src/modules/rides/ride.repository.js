import { query } from '../../config/db.js';

export const RIDE_SELECT = `
  SELECT r.*,
         ru.name AS rider_name,
         du.name AS driver_name,
         v.registration_no,
         v.model AS vehicle_model,
         p.status AS payment_status,
         p.method AS payment_method,
         p.amount AS payment_amount
    FROM rides r
    JOIN users ru ON ru.user_id = r.rider_id
    LEFT JOIN users du ON du.user_id = r.driver_id
    LEFT JOIN vehicles v ON v.driver_id = r.driver_id
    LEFT JOIN payments p ON p.ride_id = r.ride_id
`;

export async function findRideById(rideId, client = null) {
  const executor = client || { query };
  const result = await executor.query(`${RIDE_SELECT} WHERE r.ride_id = $1`, [rideId]);
  return result.rows[0] || null;
}

export async function lockRide(client, rideId) {
  const result = await client.query('SELECT * FROM rides WHERE ride_id = $1 FOR UPDATE', [rideId]);
  return result.rows[0] || null;
}

export async function findRideByRequestKey(riderId, requestKey) {
  const result = await query(`${RIDE_SELECT} WHERE r.rider_id = $1 AND r.request_key = $2`, [riderId, requestKey]);
  return result.rows[0] || null;
}

export async function findActiveRideForRider(riderId) {
  const result = await query(
    `${RIDE_SELECT} WHERE r.rider_id = $1
       AND r.status IN ('REQUESTED', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS')
     ORDER BY r.created_at DESC LIMIT 1`,
    [riderId],
  );
  return result.rows[0] || null;
}

export async function findActiveRideForDriver(driverId) {
  const result = await query(
    `${RIDE_SELECT} WHERE r.driver_id = $1
       AND r.status IN ('ASSIGNED', 'ARRIVED', 'IN_PROGRESS')
     ORDER BY r.created_at DESC LIMIT 1`,
    [driverId],
  );
  return result.rows[0] || null;
}

export async function insertRide(client, ride) {
  const result = await client.query(
    `INSERT INTO rides (
       rider_id, pickup_name, pickup_lat, pickup_lng,
       destination_name, destination_lat, destination_lng,
       estimated_distance_km, estimated_duration_minutes, estimated_fare,
       status, request_key, request_fingerprint
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'REQUESTED', $11, $12)
     RETURNING ride_id`,
    [
      ride.riderId,
      ride.pickup.name, ride.pickup.latitude, ride.pickup.longitude,
      ride.destination.name, ride.destination.latitude, ride.destination.longitude,
      ride.distanceKm, ride.durationMinutes, ride.estimatedFare,
      ride.requestKey, ride.fingerprint,
    ],
  );
  return result.rows[0].ride_id;
}

export async function insertRideEvent(client, { rideId, status, actorId = null, note = null }) {
  await client.query(
    'INSERT INTO ride_events (ride_id, status, actor_id, note) VALUES ($1, $2, $3, $4)',
    [rideId, status, actorId, note],
  );
}

export async function countRiderRides(riderId, status = null) {
  const result = status
    ? await query('SELECT count(*)::int AS total FROM rides WHERE rider_id = $1 AND status = $2', [riderId, status])
    : await query('SELECT count(*)::int AS total FROM rides WHERE rider_id = $1', [riderId]);
  return result.rows[0].total;
}

export async function listRiderRides(riderId, { limit, offset, status = null }) {
  const params = [riderId];
  let statusClause = '';
  if (status) {
    params.push(status);
    statusClause = `AND r.status = $${params.length}`;
  }
  params.push(limit, offset);
  const result = await query(
    `${RIDE_SELECT}
      WHERE r.rider_id = $1 ${statusClause}
      ORDER BY r.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return result.rows;
}

export async function countDriverRides(driverId, status = null) {
  const result = status
    ? await query('SELECT count(*)::int AS total FROM rides WHERE driver_id = $1 AND status = $2', [driverId, status])
    : await query('SELECT count(*)::int AS total FROM rides WHERE driver_id = $1', [driverId]);
  return result.rows[0].total;
}

export async function listDriverRides(driverId, { limit, offset, status = null }) {
  const params = [driverId];
  let statusClause = '';
  if (status) {
    params.push(status);
    statusClause = `AND r.status = $${params.length}`;
  }
  params.push(limit, offset);
  const result = await query(
    `${RIDE_SELECT}
      WHERE r.driver_id = $1 ${statusClause}
      ORDER BY r.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return result.rows;
}

export async function updateRideLifecycle(client, rideId, { status, startedAt = null, completedAt = null, note = null, actorId = null }) {
  await client.query(
    `UPDATE rides
        SET status = $2,
            started_at = COALESCE($3, started_at),
            completed_at = COALESCE($4, completed_at),
            updated_at = now()
      WHERE ride_id = $1`,
    [rideId, status, startedAt, completedAt],
  );
  await insertRideEvent(client, { rideId, status, actorId, note });
}

export async function cancelRide(client, rideId, { reason, cancelledBy }) {
  await client.query(
    `UPDATE rides
        SET status = 'CANCELLED',
            cancelled_at = now(),
            cancelled_by = $2,
            cancellation_reason = $3,
            updated_at = now()
      WHERE ride_id = $1`,
    [rideId, cancelledBy, reason],
  );
  await client.query(
    `UPDATE ride_offers SET status = 'EXPIRED', responded_at = now()
      WHERE ride_id = $1 AND status = 'PENDING'`,
    [rideId],
  );
  await insertRideEvent(client, { rideId, status: 'CANCELLED', actorId: cancelledBy, note: reason });
}

export async function listRideEvents(rideId) {
  const result = await query(
    'SELECT * FROM ride_events WHERE ride_id = $1 ORDER BY created_at ASC, event_id ASC',
    [rideId],
  );
  return result.rows;
}
