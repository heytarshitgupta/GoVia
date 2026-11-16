import { cacheAside } from '../../utils/cache.js';
import { findVehicleForDriver } from './vehicle.repository.js';

const VEHICLE_TTL_SECONDS = 120;

/** Safe vehicle details are cached per driver; no private data is exposed. */
export async function getVehicleForDriverCached(driverId) {
  return cacheAside({
    key: `cache:driver-vehicle:${driverId}`,
    ttlSeconds: VEHICLE_TTL_SECONDS,
    loader: async () => findVehicleForDriver(driverId),
  });
}

export function serializeVehicle(row) {
  if (!row) return null;
  return {
    vehicleId: Number(row.vehicle_id),
    registrationNo: row.registration_no,
    model: row.model,
  };
}
