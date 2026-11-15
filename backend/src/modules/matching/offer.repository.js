import { query } from '../../config/db.js';

export const OFFER_SELECT = `
  SELECT o.*,
         r.status AS ride_status,
         r.rider_id,
         r.pickup_name, r.pickup_lat, r.pickup_lng,
         r.destination_name, r.destination_lat, r.destination_lng,
         r.estimated_distance_km, r.estimated_duration_minutes, r.estimated_fare,
         r.created_at AS ride_created_at,
         ru.name AS rider_name
    FROM ride_offers o
    JOIN rides r ON r.ride_id = o.ride_id
    JOIN users ru ON ru.user_id = r.rider_id
`;

export async function findOfferById(offerId, client = null) {
  const executor = client || { query };
  const result = await executor.query(`${OFFER_SELECT} WHERE o.offer_id = $1`, [offerId]);
  return result.rows[0] || null;
}

export async function lockOffer(client, offerId) {
  const result = await client.query('SELECT * FROM ride_offers WHERE offer_id = $1 FOR UPDATE', [offerId]);
  return result.rows[0] || null;
}

export async function createOffer(client, { rideId, driverId, expiresAt }) {
  const result = await client.query(
    `INSERT INTO ride_offers (ride_id, driver_id, status, expires_at)
     VALUES ($1, $2, 'PENDING', $3)
     ON CONFLICT (ride_id, driver_id) DO NOTHING
     RETURNING offer_id, ride_id, driver_id, status, expires_at, created_at`,
    [rideId, driverId, expiresAt],
  );
  return result.rows[0] || null;
}

export async function listPendingOffersForDriver(driverId) {
  const result = await query(
    `${OFFER_SELECT}
      WHERE o.driver_id = $1 AND o.status = 'PENDING' AND o.expires_at > now()
      ORDER BY o.created_at DESC`,
    [driverId],
  );
  return result.rows;
}

export async function findPendingOfferForRide(rideId) {
  const result = await query(
    `SELECT * FROM ride_offers WHERE ride_id = $1 AND status = 'PENDING' LIMIT 1`,
    [rideId],
  );
  return result.rows[0] || null;
}

export async function expireStaleOffers() {
  const result = await query(
    `UPDATE ride_offers
        SET status = 'EXPIRED', responded_at = now()
      WHERE status = 'PENDING' AND expires_at <= now()
      RETURNING offer_id, ride_id, driver_id, expires_at`,
  );
  return result.rows;
}

export async function closeCompetingOffers(client, rideId, acceptedOfferId) {
  await client.query(
    `UPDATE ride_offers
        SET status = 'EXPIRED', responded_at = now()
      WHERE ride_id = $1 AND offer_id <> $2 AND status = 'PENDING'`,
    [rideId, acceptedOfferId],
  );
}

export async function expirePendingOffersForDriver(driverId) {
  await query(
    `UPDATE ride_offers SET status = 'EXPIRED', responded_at = now()
      WHERE driver_id = $1 AND status = 'PENDING'`,
    [driverId],
  );
}

export async function expireOffersForRide(client, rideId) {
  await client.query(
    `UPDATE ride_offers SET status = 'EXPIRED', responded_at = now()
      WHERE ride_id = $1 AND status = 'PENDING'`,
    [rideId],
  );
}

export function serializeOffer(row) {
  if (!row) return null;
  return {
    offerId: Number(row.offer_id),
    rideId: Number(row.ride_id),
    driverId: Number(row.driver_id),
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    secondsRemaining: Math.max(0, Math.ceil((new Date(row.expires_at).getTime() - Date.now()) / 1000)),
    ride: {
      rideId: Number(row.ride_id),
      riderName: row.rider_name,
      pickup: { name: row.pickup_name, latitude: Number(row.pickup_lat), longitude: Number(row.pickup_lng) },
      destination: {
        name: row.destination_name,
        latitude: Number(row.destination_lat),
        longitude: Number(row.destination_lng),
      },
      distanceKm: Number(row.estimated_distance_km),
      durationMinutes: Number(row.estimated_duration_minutes),
      estimatedFare: Number(row.estimated_fare),
      status: row.ride_status,
    },
  };
}
