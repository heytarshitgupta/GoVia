import env from '../../config/env.js';
import { query } from '../../config/db.js';
import { redis, isRedisReady } from '../../config/redis.js';
import { SOCKET_EVENTS } from '../../config/constants.js';
import { notFound, serviceUnavailable } from '../../utils/errors.js';
import { emitToRide, emitToUser } from '../../sockets/io.js';
import { logger } from '../../utils/logger.js';

const locationKey = (driverId) => `driver:location:${driverId}`;

async function findActiveRideForDriver(driverId) {
  const result = await query(
    `SELECT ride_id, rider_id, driver_id, status FROM rides
      WHERE driver_id = $1 AND status IN ('ASSIGNED', 'ARRIVED', 'IN_PROGRESS')
      ORDER BY created_at DESC LIMIT 1`,
    [driverId],
  );
  return result.rows[0] || null;
}

/**
 * Writes the latest simulated driver position to Redis with a short TTL and
 * forwards it only to participants of the driver's active ride.
 */
export async function updateDriverLocation(driverId, { latitude, longitude }) {
  if (!isRedisReady()) {
    throw serviceUnavailable('Live location is temporarily unavailable because the location cache is offline');
  }

  const timestamp = new Date().toISOString();
  const payload = { latitude, longitude, timestamp, source: 'SIMULATED' };
  try {
    await redis.set(locationKey(driverId), JSON.stringify(payload), { EX: env.locationTtlSeconds });
  } catch (error) {
    logger.warn('location_write_failed', { message: error.message });
    throw serviceUnavailable('Could not store the location update');
  }

  const ride = await findActiveRideForDriver(driverId);
  if (ride) {
    const eventPayload = { rideId: Number(ride.ride_id), driverId: Number(driverId), ...payload };
    emitToUser(ride.rider_id, SOCKET_EVENTS.DRIVER_LOCATION, eventPayload);
    emitToUser(driverId, SOCKET_EVENTS.DRIVER_LOCATION, eventPayload);
    emitToRide(ride.ride_id, SOCKET_EVENTS.DRIVER_LOCATION, eventPayload);
  }

  return { ...payload, ttlSeconds: env.locationTtlSeconds, activeRideId: ride ? Number(ride.ride_id) : null };
}

export async function getDriverLocation(driverId) {
  if (!isRedisReady()) return null;
  const raw = await redis.get(locationKey(driverId));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function getRideDriverLocation(rideId, actor) {
  const result = await query('SELECT rider_id, driver_id FROM rides WHERE ride_id = $1', [Number(rideId)]);
  if (result.rowCount === 0) throw notFound('Ride not found');
  const ride = result.rows[0];
  const allowed = actor.role === 'ADMIN'
    || Number(ride.rider_id) === Number(actor.user_id)
    || (ride.driver_id && Number(ride.driver_id) === Number(actor.user_id));
  if (!allowed) throw notFound('Ride not found');
  if (!ride.driver_id) return null;
  return getDriverLocation(ride.driver_id);
}
