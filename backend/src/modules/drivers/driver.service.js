import { query, withTransaction } from '../../config/db.js';
import { ACTIVE_RIDE_STATUSES, SOCKET_EVENTS } from '../../config/constants.js';
import { conflict } from '../../utils/errors.js';
import { emitToUser } from '../../sockets/io.js';
import { findActiveRideForDriver, listDriverRides } from '../rides/ride.repository.js';
import { serializeRide } from '../rides/ride.serializer.js';
import { findVehicleForDriver } from '../vehicles/vehicle.repository.js';
import { expirePendingOffersForDriver } from '../matching/offer.repository.js';
import { wakeMatchingWorker } from '../matching/matching.service.js';

export async function getDriverProfile(driverId) {
  const result = await query(
    `SELECT u.user_id, u.name, u.email, u.created_at, dp.is_online
       FROM users u JOIN driver_profiles dp ON dp.driver_id = u.user_id
      WHERE u.user_id = $1`,
    [driverId],
  );
  if (result.rowCount === 0) {
    return null;
  }
  const row = result.rows[0];
  const [vehicle, stats, activeRide] = await Promise.all([
    findVehicleForDriver(driverId),
    getDriverEarnings(driverId),
    findActiveRideForDriver(driverId),
  ]);

  return {
    driverId: Number(row.user_id),
    name: row.name,
    email: row.email,
    isOnline: row.is_online,
    memberSince: row.created_at,
    vehicle: vehicle
      ? { vehicleId: Number(vehicle.vehicle_id), registrationNo: vehicle.registration_no, model: vehicle.model }
      : null,
    stats: {
      completedRides: stats.completedRides,
      cancelledRides: stats.cancelledRides,
      totalRides: stats.totalRides,
      totalEarnings: stats.totalEarnings,
      todayEarnings: stats.todayEarnings,
    },
    activeRide: activeRide ? serializeRide(activeRide) : null,
  };
}

export async function setDriverAvailability(driverId, isOnline) {
  const updated = await withTransaction(async (client) => {
    const locked = await client.query(
      'SELECT driver_id, is_online FROM driver_profiles WHERE driver_id = $1 FOR UPDATE',
      [driverId],
    );
    if (locked.rowCount === 0) throw conflict('DRIVER_PROFILE_MISSING', 'Driver profile not found');

    if (!isOnline) {
      const active = await client.query(
        `SELECT ride_id FROM rides
          WHERE driver_id = $1 AND status = ANY($2::text[]) LIMIT 1`,
        [driverId, [ACTIVE_RIDE_STATUSES[1], ACTIVE_RIDE_STATUSES[2], ACTIVE_RIDE_STATUSES[3]]],
      );
      if (active.rowCount > 0) {
        throw conflict('DRIVER_HAS_ACTIVE_RIDE', 'Complete or cancel the active ride before going offline');
      }
    }

    await client.query(
      'UPDATE driver_profiles SET is_online = $2, updated_at = now() WHERE driver_id = $1',
      [driverId, isOnline],
    );
    return isOnline;
  });

  if (!updated) {
    await expirePendingOffersForDriver(driverId);
  } else {
    wakeMatchingWorker();
  }

  emitToUser(driverId, 'availability_changed', { isOnline: updated });
  return { isOnline: updated };
}

export async function getDriverEarnings(driverId) {
  const aggregate = await query(
    `SELECT
       count(*)::int AS total_rides,
       count(*) FILTER (WHERE r.status = 'COMPLETED')::int AS completed_rides,
       count(*) FILTER (WHERE r.status = 'CANCELLED')::int AS cancelled_rides,
       COALESCE(sum(p.amount) FILTER (WHERE p.status = 'SUCCESS'), 0)::numeric(12,2) AS total_earnings,
       COALESCE(sum(p.amount) FILTER (
         WHERE p.status = 'SUCCESS' AND r.completed_at >= date_trunc('day', now())
       ), 0)::numeric(12,2) AS today_earnings
     FROM rides r
     LEFT JOIN payments p ON p.ride_id = r.ride_id
    WHERE r.driver_id = $1`,
    [driverId],
  );
  const row = aggregate.rows[0];
  const recent = await listDriverRides(driverId, { limit: 8, offset: 0, status: 'COMPLETED' });

  return {
    totalRides: row.total_rides,
    completedRides: row.completed_rides,
    cancelledRides: row.cancelled_rides,
    totalEarnings: Number(row.total_earnings),
    todayEarnings: Number(row.today_earnings),
    recentCompletedRides: recent.map(serializeRide),
    note: 'Earnings are calculated from simulated payments marked SUCCESS in PostgreSQL.',
  };
}

export { SOCKET_EVENTS };
