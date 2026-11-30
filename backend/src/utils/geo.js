const EARTH_RADIUS_KM = 6371;
const toRadians = (degrees) => (degrees * Math.PI) / 180;

/** Great-circle distance between two coordinates in kilometres. */
export function haversineDistanceKm(a, b) {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export function isValidCoordinate(latitude, longitude) {
  return Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90
    && longitude >= -180 && longitude <= 180;
}

export function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  const result = Math.round((value + Number.EPSILON) * factor) / factor;
  // Normalise -0 so serialized money and distances never expose a negative zero.
  return result === 0 ? 0 : result;
}

/**
 * Demonstration estimate only: straight-line distance with a fixed average
 * speed assumption. It is not a real road route or live traffic ETA.
 */
export function estimateTrip(distanceKm, averageSpeedKmh) {
  const minutes = distanceKm === 0 ? 0 : Math.max(1, Math.round((distanceKm / averageSpeedKmh) * 60));
  return { distanceKm: round(distanceKm), durationMinutes: minutes };
}
