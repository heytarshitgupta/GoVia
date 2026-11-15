import env from '../../config/env.js';
import { query, withTransaction } from '../../config/db.js';
import { redis, isRedisReady } from '../../config/redis.js';
import { ACTIVE_RIDE_STATUSES, BOOKING_CANCELLED_NO_DRIVER, RIDE_STATUS, SOCKET_EVENTS } from '../../config/constants.js';
import { haversineDistanceKm } from '../../utils/geo.js';
import { logger } from '../../utils/logger.js';
import { recordMatchingAttempt } from '../../utils/metrics.js';
import { emitToUser } from '../../sockets/io.js';
import { findRideById, cancelRide } from '../rides/ride.repository.js';
import { serializeRide } from '../rides/ride.serializer.js';
import {
  createOffer, findPendingOfferForRide, expireStaleOffers, findOfferById, serializeOffer,
} from './offer.repository.js';

const ACTIVE = ACTIVE_RIDE_STATUSES;
let workerTimer = null;
let tickInProgress = false;

const locationKey = (driverId) => `driver:location:${driverId}`;

async function readDriverLocations(driverIds) {
  if (!isRedisReady() || driverIds.length === 0) return new Map();
  try {
    const values = await redis.mGet(driverIds.map(locationKey));
    const map = new Map();
    values.forEach((raw, index) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        const ageSeconds = (Date.now() - new Date(parsed.timestamp).getTime()) / 1000;
        if (ageSeconds <= env.locationFreshnessSeconds) {
          map.set(driverIds[index], { ...parsed, ageSeconds });
        }
      } catch {
        // Ignore malformed cache entries; never fabricate a location.
      }
    });
    return map;
  } catch (error) {
    logger.warn('location_cache_read_failed', { message: error.message });
    return new Map();
  }
}

/**
 * Online drivers with a fresh Redis location, no active ride, and no existing
 * offer for this ride, ranked by straight-line distance to the pickup.
 */
export async function findEligibleDrivers(rideId, pickup) {
  const result = await query(
    `SELECT dp.driver_id, u.name, v.registration_no, v.model
       FROM driver_profiles dp
       JOIN users u ON u.user_id = dp.driver_id
       LEFT JOIN vehicles v ON v.driver_id = dp.driver_id
      WHERE dp.is_online = TRUE
        AND NOT EXISTS (
          SELECT 1 FROM rides r
           WHERE r.driver_id = dp.driver_id AND r.status = ANY($2::text[])
        )
        AND NOT EXISTS (
          SELECT 1 FROM ride_offers o
           WHERE o.ride_id = $1 AND o.driver_id = dp.driver_id
        )`,
    [rideId, ACTIVE],
  );

  const locations = await readDriverLocations(result.rows.map((row) => Number(row.driver_id)));
  return result.rows
    .filter((row) => locations.has(Number(row.driver_id)))
    .map((row) => {
      const location = locations.get(Number(row.driver_id));
      return {
        driverId: Number(row.driver_id),
        name: row.name,
        vehicle: row.registration_no ? { registrationNo: row.registration_no, model: row.model } : null,
        location: { latitude: location.latitude, longitude: location.longitude },
        distanceKm: Math.round(haversineDistanceKm(
          { latitude: pickup.latitude, longitude: pickup.longitude },
          { latitude: location.latitude, longitude: location.longitude },
        ) * 100) / 100,
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

async function offerRideToNearestDriver(ride) {
  const started = Date.now();
  const claimed = await withTransaction(async (client) => {
    const lock = await client.query('SELECT pg_try_advisory_xact_lock($1, $2) AS locked', [7, Number(ride.ride_id)]);
    if (!lock.rows[0].locked) return null;

    const current = await client.query(
      `SELECT * FROM rides WHERE ride_id = $1 AND status = 'REQUESTED'`,
      [ride.ride_id],
    );
    if (current.rowCount === 0) return null;

    const pending = await client.query(
      `SELECT 1 FROM ride_offers WHERE ride_id = $1 AND status = 'PENDING' AND expires_at > now() LIMIT 1`,
      [ride.ride_id],
    );
    if (pending.rowCount > 0) return null;

    const candidates = await findEligibleDrivers(ride.ride_id, {
      latitude: Number(ride.pickup_lat),
      longitude: Number(ride.pickup_lng),
    });
    if (candidates.length === 0) return { offered: false };

    const nearest = candidates[0];
    const expiresAt = new Date(Date.now() + env.offerTimeoutSeconds * 1000);
    const offer = await createOffer(client, {
      rideId: ride.ride_id,
      driverId: nearest.driverId,
      expiresAt,
    });
    if (!offer) return { offered: false };

    recordMatchingAttempt(Date.now() - started);
    return { offered: true, offer, candidate: nearest };
  });

  if (claimed?.offered) {
    const fullOffer = await findOfferById(claimed.offer.offer_id);
    emitToUser(claimed.candidate.driverId, SOCKET_EVENTS.RIDE_OFFER, serializeOffer(fullOffer));
    logger.info('ride_offer_created', { rideId: Number(ride.ride_id), driverId: claimed.candidate.driverId });
  }
  return claimed;
}

async function cancelUnmatchedRide(ride) {
  await withTransaction(async (client) => {
    const lock = await client.query('SELECT pg_try_advisory_xact_lock($1, $2) AS locked', [7, Number(ride.ride_id)]);
    if (!lock.rows[0].locked) return;
    const current = await client.query(
      `SELECT ride_id FROM rides WHERE ride_id = $1 AND status = 'REQUESTED' FOR UPDATE`,
      [ride.ride_id],
    );
    if (current.rowCount === 0) return;
    await cancelRide(client, ride.ride_id, {
      reason: `${BOOKING_CANCELLED_NO_DRIVER}: no driver accepted the ride before the matching deadline`,
      cancelledBy: null,
    });
  });

  const fullRide = await findRideById(ride.ride_id);
  const payload = { rideId: Number(ride.ride_id), status: RIDE_STATUS.CANCELLED, ride: serializeRide(fullRide) };
  emitToUser(ride.rider_id, SOCKET_EVENTS.RIDE_UPDATE, payload);
  logger.info('ride_cancelled_no_driver', { rideId: Number(ride.ride_id) });
}

/** One matching pass: expire offers, advance existing requests, close stale ones. */
export async function runMatchingTick() {
  if (tickInProgress) return;
  tickInProgress = true;
  try {
    const expired = await expireStaleOffers();
    for (const offer of expired) {
      emitToUser(offer.driver_id, SOCKET_EVENTS.OFFER_EXPIRED, {
        offerId: Number(offer.offer_id),
        rideId: Number(offer.ride_id),
        reason: 'OFFER_TIMEOUT',
      });
    }

    if (!isRedisReady()) {
      // Without Redis there are no trustworthy live locations, so matching is
      // temporarily paused rather than guessing.
      return;
    }

    const result = await query(
      `SELECT r.* FROM rides r
        WHERE r.status = 'REQUESTED'
          AND r.created_at > now() - ($1::int * interval '1 second')
        ORDER BY r.created_at ASC
        LIMIT 20`,
      [env.matchingTimeoutSeconds],
    );

    for (const ride of result.rows) {
      const pending = await findPendingOfferForRide(ride.ride_id);
      if (pending) continue;
      const ageSeconds = (Date.now() - new Date(ride.created_at).getTime()) / 1000;
      if (ageSeconds >= env.matchingTimeoutSeconds) {
        await cancelUnmatchedRide(ride);
        continue;
      }
      await offerRideToNearestDriver(ride);
    }

    // Cancel requests that are past the deadline but still have no pending offer.
    const expiredRides = await query(
      `SELECT r.* FROM rides r
        WHERE r.status = 'REQUESTED'
          AND r.created_at <= now() - ($1::int * interval '1 second')
          AND NOT EXISTS (
            SELECT 1 FROM ride_offers o
             WHERE o.ride_id = r.ride_id AND o.status = 'PENDING'
          )
        LIMIT 20`,
      [env.matchingTimeoutSeconds],
    );
    for (const ride of expiredRides.rows) await cancelUnmatchedRide(ride);
  } catch (error) {
    logger.error('matching_tick_failed', { message: error.message });
  } finally {
    tickInProgress = false;
  }
}

let wakeScheduled = false;
/** Nudge the worker immediately after a booking or rejection. */
export function wakeMatchingWorker() {
  if (wakeScheduled) return;
  wakeScheduled = true;
  setTimeout(() => {
    wakeScheduled = false;
    runMatchingTick();
  }, 50);
}

export function startMatchingWorker() {
  if (workerTimer) return;
  workerTimer = setInterval(runMatchingTick, 1000);
  if (typeof workerTimer.unref === 'function') workerTimer.unref();
  logger.info('matching_worker_started', { offerTimeoutSeconds: env.offerTimeoutSeconds });
}

export function stopMatchingWorker() {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = null;
}
