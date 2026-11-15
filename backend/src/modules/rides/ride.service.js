import crypto from 'node:crypto';
import { withTransaction } from '../../config/db.js';
import {
  RIDE_STATUS, RIDE_TRANSITIONS, ROLES, SOCKET_EVENTS, ACTIVE_RIDE_STATUSES,
} from '../../config/constants.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';
import { cacheDelete } from '../../utils/cache.js';
import { emitToRide, emitToUser } from '../../sockets/io.js';
import { validateQuoteInput, buildQuote } from '../fares/fare.service.js';
import { Validator } from '../../utils/validate.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { recordBookingConflict } from '../../utils/metrics.js';
import {
  insertRide, insertRideEvent, findRideById, findRideByRequestKey,
  findActiveRideForRider, findActiveRideForDriver, countRiderRides, listRiderRides,
  countDriverRides, listDriverRides, lockRide, updateRideLifecycle, cancelRide,
  listRideEvents,
} from './ride.repository.js';
import { serializeRide, serializeRideEvent } from './ride.serializer.js';
import { wakeMatchingWorker } from '../matching/matching.service.js';

export const ADMIN_DASHBOARD_CACHE_KEY = 'cache:admin:dashboard';

function validateIdempotencyKey(headerValue) {
  const key = typeof headerValue === 'string' ? headerValue.trim() : '';
  if (!key) {
    throw badRequest('The Idempotency-Key header is required for ride booking');
  }
  if (key.length < 8 || key.length > 100 || !/^[A-Za-z0-9:_-]+$/.test(key)) {
    throw badRequest('Idempotency-Key must be 8-100 characters using letters, numbers, colon, dash or underscore');
  }
  return key;
}

function fingerprintBooking({ pickup, destination }) {
  const canonical = JSON.stringify([
    pickup.name, Number(pickup.latitude).toFixed(6), Number(pickup.longitude).toFixed(6),
    destination.name, Number(destination.latitude).toFixed(6), Number(destination.longitude).toFixed(6),
  ]);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export async function createBooking(body, rider, idempotencyKeyHeader) {
  const requestKey = validateIdempotencyKey(idempotencyKeyHeader);
  const { pickup, destination } = validateQuoteInput(body);
  const fingerprint = fingerprintBooking({ pickup, destination });

  const existing = await findRideByRequestKey(rider.user_id, requestKey);
  if (existing) {
    if (existing.request_fingerprint !== fingerprint) {
      throw conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different booking payload');
    }
    return { ride: serializeRide(existing), replayed: true };
  }

  const quote = buildQuote({ pickup, destination });

  let rideId;
  try {
    rideId = await withTransaction(async (client) => {
      const id = await insertRide(client, {
        riderId: rider.user_id,
        pickup,
        destination,
        distanceKm: quote.distanceKm,
        durationMinutes: quote.durationMinutes,
        estimatedFare: quote.fare.total,
        requestKey,
        fingerprint,
      });
      await insertRideEvent(client, {
        rideId: id,
        status: RIDE_STATUS.REQUESTED,
        actorId: rider.user_id,
        note: 'Ride requested',
      });
      return id;
    });
  } catch (error) {
    if (error.code === '23505' && String(error.constraint).includes('uq_rider_request_key')) {
      // A concurrent duplicate with the same key won the insert race.
      const winner = await findRideByRequestKey(rider.user_id, requestKey);
      if (winner && winner.request_fingerprint === fingerprint) {
        return { ride: serializeRide(winner), replayed: true };
      }
      throw conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different booking payload');
    }
    if (error.code === '23505' && String(error.constraint).includes('uq_rider_active_ride')) {
      recordBookingConflict();
      throw conflict('ACTIVE_RIDE_EXISTS', 'You already have an active ride. Complete or cancel it before booking another.');
    }
    throw error;
  }

  await cacheDelete(ADMIN_DASHBOARD_CACHE_KEY);
  wakeMatchingWorker();
  const ride = await findRideById(rideId);
  return { ride: serializeRide(ride), replayed: false };
}

export async function getRideForActor(rideId, actor) {
  const id = Number(rideId);
  if (!Number.isInteger(id) || id < 1) throw badRequest('Invalid ride id');
  const row = await findRideById(id);
  if (!row) throw notFound('Ride not found');

  const isRider = Number(row.rider_id) === Number(actor.user_id);
  const isDriver = row.driver_id && Number(row.driver_id) === Number(actor.user_id);
  if (actor.role !== ROLES.ADMIN && !isRider && !isDriver) {
    throw notFound('Ride not found');
  }

  const events = await listRideEvents(id);
  return { ride: serializeRide(row), events: events.map(serializeRideEvent) };
}

export async function getActiveRide(actor) {
  if (actor.role === ROLES.RIDER) {
    const row = await findActiveRideForRider(actor.user_id);
    return row ? serializeRide(row) : null;
  }
  const row = await findActiveRideForDriver(actor.user_id);
  return row ? serializeRide(row) : null;
}

function parseStatusFilter(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!Object.values(RIDE_STATUS).includes(value)) {
    throw badRequest(`status must be one of: ${Object.values(RIDE_STATUS).join(', ')}`);
  }
  return value;
}

export async function listMyRides(actor, queryParams) {
  const { page, limit, offset } = parsePagination(queryParams);
  const status = parseStatusFilter(queryParams.status);
  if (actor.role === ROLES.RIDER) {
    const [rows, total] = await Promise.all([
      listRiderRides(actor.user_id, { limit, offset, status }),
      countRiderRides(actor.user_id, status),
    ]);
    return { rides: rows.map(serializeRide), pagination: paginationMeta(total, page, limit) };
  }
  if (actor.role === ROLES.DRIVER) {
    const [rows, total] = await Promise.all([
      listDriverRides(actor.user_id, { limit, offset, status }),
      countDriverRides(actor.user_id, status),
    ]);
    return { rides: rows.map(serializeRide), pagination: paginationMeta(total, page, limit) };
  }
  throw forbidden('Use the admin ride management endpoint');
}

export async function cancelRideAsRider(rideId, rider, reason) {
  const v = new Validator();
  const safeReason = v.string(reason, 'reason', { max: 300, required: false }) || 'Cancelled by rider';
  v.throwIfInvalid();

  const id = Number(rideId);
  if (!Number.isInteger(id)) throw badRequest('Invalid ride id');

  const result = await withTransaction(async (client) => {
    const ride = await lockRide(client, id);
    if (!ride) throw notFound('Ride not found');
    if (Number(ride.rider_id) !== Number(rider.user_id)) throw notFound('Ride not found');
    if (![RIDE_STATUS.REQUESTED, RIDE_STATUS.ASSIGNED, RIDE_STATUS.ARRIVED].includes(ride.status)) {
      throw conflict('INVALID_TRANSITION', `A ride in ${ride.status} state cannot be cancelled`);
    }

    await cancelRide(client, id, { reason: safeReason, cancelledBy: rider.user_id });
    return { riderId: ride.rider_id, driverId: ride.driver_id, previousStatus: ride.status };
  });

  await cacheDelete(ADMIN_DASHBOARD_CACHE_KEY);
  const fullRide = await findRideById(id);
  const payload = { rideId: id, status: RIDE_STATUS.CANCELLED, ride: serializeRide(fullRide) };
  emitToUser(result.riderId, SOCKET_EVENTS.RIDE_UPDATE, payload);
  if (result.driverId) emitToUser(result.driverId, SOCKET_EVENTS.RIDE_UPDATE, payload);
  emitToRide(id, SOCKET_EVENTS.RIDE_UPDATE, payload);

  return serializeRide(fullRide);
}

const DRIVER_ACTION_TARGETS = [RIDE_STATUS.ARRIVED, RIDE_STATUS.IN_PROGRESS, RIDE_STATUS.COMPLETED];

export async function transitionRideStatus(rideId, driver, targetStatus) {
  const id = Number(rideId);
  if (!Number.isInteger(id)) throw badRequest('Invalid ride id');
  if (!DRIVER_ACTION_TARGETS.includes(targetStatus)) {
    throw badRequest(`Drivers may transition a ride to: ${DRIVER_ACTION_TARGETS.join(', ')}`);
  }

  const result = await withTransaction(async (client) => {
    const ride = await lockRide(client, id);
    if (!ride) throw notFound('Ride not found');
    if (!ride.driver_id || Number(ride.driver_id) !== Number(driver.user_id)) {
      throw forbidden('Only the assigned driver can update this ride');
    }

    const allowed = RIDE_TRANSITIONS[ride.status] || [];
    if (!allowed.includes(targetStatus)) {
      throw conflict('INVALID_TRANSITION', `Cannot change ride from ${ride.status} to ${targetStatus}`);
    }

    const now = new Date();
    await updateRideLifecycle(client, id, {
      status: targetStatus,
      startedAt: targetStatus === RIDE_STATUS.IN_PROGRESS ? now : null,
      completedAt: targetStatus === RIDE_STATUS.COMPLETED ? now : null,
      actorId: driver.user_id,
      note: `Driver marked ride ${targetStatus}`,
    });

    return { riderId: ride.rider_id, driverId: ride.driver_id };
  });

  await cacheDelete(ADMIN_DASHBOARD_CACHE_KEY);
  const fullRide = await findRideById(id);
  const payload = { rideId: id, status: targetStatus, ride: serializeRide(fullRide) };
  emitToUser(result.riderId, SOCKET_EVENTS.RIDE_UPDATE, payload);
  emitToUser(result.driverId, SOCKET_EVENTS.RIDE_UPDATE, payload);
  emitToRide(id, SOCKET_EVENTS.RIDE_UPDATE, payload);

  return serializeRide(fullRide);
}

export { ACTIVE_RIDE_STATUSES };
