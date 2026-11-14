import env from '../../config/env.js';
import { cacheAside } from '../../utils/cache.js';
import { haversineDistanceKm, estimateTrip, round } from '../../utils/geo.js';
import { badRequest } from '../../utils/errors.js';
import { Validator } from '../../utils/validate.js';

export const FARE_CONFIG_CACHE_KEY = 'cache:fare-config';
const FARE_CONFIG_TTL_SECONDS = 300;

/**
 * Fare configuration is read from the environment and cached with the
 * cache-aside pattern. The same object is returned to quotes so the rider can
 * see exactly how the amount was calculated.
 */
export function getFareConfig() {
  return {
    currency: 'INR',
    baseFare: env.fare.base,
    perKm: env.fare.perKm,
    perMinute: env.fare.perMinute,
    averageSpeedKmh: env.fare.averageSpeedKmh,
    formula: 'base + (distanceKm × perKm) + (durationMinutes × perMinute)',
    estimateDisclaimer: 'Demonstration estimate using straight-line distance and an assumed average speed; not a live road route or traffic ETA.',
  };
}

export async function getCachedFareConfig() {
  return cacheAside({
    key: FARE_CONFIG_CACHE_KEY,
    ttlSeconds: FARE_CONFIG_TTL_SECONDS,
    loader: async () => getFareConfig(),
    cacheable: true,
  });
}

export function calculateFare({ distanceKm, durationMinutes }) {
  const config = getFareConfig();
  const distanceCharge = round(distanceKm * config.perKm);
  const timeCharge = round(durationMinutes * config.perMinute);
  const total = round(config.baseFare + distanceCharge + timeCharge);
  return {
    baseFare: config.baseFare,
    distanceCharge,
    timeCharge,
    total,
    currency: config.currency,
  };
}

export function buildQuote({ pickup, destination }) {
  const straightLineKm = haversineDistanceKm(
    { latitude: pickup.latitude, longitude: pickup.longitude },
    { latitude: destination.latitude, longitude: destination.longitude },
  );
  if (straightLineKm < 0.1) {
    throw badRequest('Pickup and destination are too close to estimate a trip');
  }

  const trip = estimateTrip(straightLineKm, env.fare.averageSpeedKmh);
  const fare = calculateFare({ distanceKm: trip.distanceKm, durationMinutes: trip.durationMinutes });
  return {
    distanceKm: trip.distanceKm,
    durationMinutes: trip.durationMinutes,
    fare,
    routeType: 'STRAIGHT_LINE_APPROXIMATION',
  };
}

export function validateQuoteInput(body) {
  const v = new Validator();
  const pickup = v.coordinates(body.pickupLat ?? body.pickup?.latitude, body.pickupLng ?? body.pickup?.longitude, 'pickup');
  const destination = v.coordinates(
    body.destinationLat ?? body.destination?.latitude,
    body.destinationLng ?? body.destination?.longitude,
    'destination',
  );
  const pickupName = v.string(body.pickupName ?? body.pickup?.name, 'pickupName', { max: 160 });
  const destinationName = v.string(body.destinationName ?? body.destination?.name, 'destinationName', { max: 160 });
  v.throwIfInvalid();

  if (pickup.latitude === destination.latitude && pickup.longitude === destination.longitude) {
    throw badRequest('Pickup and destination must be different');
  }

  return { pickup: { ...pickup, name: pickupName }, destination: { ...destination, name: destinationName } };
}

export const __fareConfigTtl = FARE_CONFIG_TTL_SECONDS;
