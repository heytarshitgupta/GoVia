import env from '../../config/env.js';
import { query } from '../../config/db.js';
import { redis, isRedisReady } from '../../config/redis.js';
import { haversineDistanceKm } from '../../utils/geo.js';
import { ACTIVE_RIDE_STATUSES } from '../../config/constants.js';

/**
 * Returns coarse, anonymous positions of online drivers with a fresh location.
 * Riders do not receive driver identity from this endpoint.
 */
export async function listNearbyDrivers({ latitude, longitude, radiusKm = 8 }) {
  if (!isRedisReady()) {
    return { drivers: [], redisAvailable: false, note: 'Live driver positions are temporarily unavailable.' };
  }

  const online = await query(
    `SELECT dp.driver_id
       FROM driver_profiles dp
      WHERE dp.is_online = TRUE
        AND NOT EXISTS (
          SELECT 1 FROM rides r
           WHERE r.driver_id = dp.driver_id AND r.status = ANY($1::text[])
        )
      LIMIT 100`,
    [ACTIVE_RIDE_STATUSES],
  );
  if (online.rowCount === 0) return { drivers: [], redisAvailable: true };

  const ids = online.rows.map((row) => Number(row.driver_id));
  const values = await redis.mGet(ids.map((id) => `driver:location:${id}`));
  const now = Date.now();

  const drivers = values
    .map((raw, index) => {
      if (!raw) return null;
      try {
        const location = JSON.parse(raw);
        const ageSeconds = (now - new Date(location.timestamp).getTime()) / 1000;
        if (ageSeconds > env.locationFreshnessSeconds) return null;
        const distanceKm = haversineDistanceKm(
          { latitude, longitude },
          { latitude: location.latitude, longitude: location.longitude },
        );
        if (distanceKm > radiusKm) return null;
        return {
          marker: `driver-${ids[index]}`,
          latitude: Math.round(location.latitude * 10000) / 10000,
          longitude: Math.round(location.longitude * 10000) / 10000,
          distanceKm: Math.round(distanceKm * 100) / 100,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 12);

  return { drivers, redisAvailable: true };
}
