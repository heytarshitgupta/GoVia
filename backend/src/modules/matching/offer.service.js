import { withTransaction } from '../../config/db.js';
import { OFFER_STATUS, RIDE_STATUS, SOCKET_EVENTS } from '../../config/constants.js';
import { conflict, forbidden, notFound } from '../../utils/errors.js';
import { recordBookingConflict, recordMatchingAssignment } from '../../utils/metrics.js';
import { emitToRide, emitToUser } from '../../sockets/io.js';
import { findRideById, insertRideEvent, lockRide } from '../rides/ride.repository.js';
import { serializeRide } from '../rides/ride.serializer.js';
import {
  closeCompetingOffers, findOfferById, listPendingOffersForDriver, lockOffer, serializeOffer,
} from './offer.repository.js';
import { wakeMatchingWorker } from './matching.service.js';

/**
 * Transactional offer acceptance. This is the critical section that prevents
 * two riders from being assigned the same driver.
 *
 * Lock order (documented for the viva): ride -> driver_profiles -> users -> offer.
 * The driver row lock serialises competing accepts for the same driver.
 */
export async function acceptOffer(offerId, actor) {
  const offerPreview = await findOfferById(offerId);
  if (!offerPreview) throw notFound('Ride offer not found');
  if (Number(offerPreview.driver_id) !== Number(actor.userId)) {
    throw forbidden('This ride offer is addressed to a different driver');
  }

  let ride;
  try {
    ride = await withTransaction(async (client) => {
      const lockedRide = await lockRide(client, offerPreview.ride_id);
      if (!lockedRide) throw notFound('Ride not found');

      const driver = await client.query(
        'SELECT driver_id, is_online FROM driver_profiles WHERE driver_id = $1 FOR UPDATE',
        [offerPreview.driver_id],
      );
      if (driver.rowCount === 0) throw notFound('Driver profile not found');
      if (!driver.rows[0].is_online) throw conflict('DRIVER_OFFLINE', 'Go online before accepting rides');

      if (lockedRide.rider_id) {
        await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE', [lockedRide.rider_id]);
      }

      const offer = await lockOffer(client, offerId);
      if (!offer) throw notFound('Ride offer not found');
      if (offer.status !== OFFER_STATUS.PENDING) {
        throw conflict('OFFER_NOT_PENDING', `This offer is already ${offer.status.toLowerCase()}`);
      }
      if (new Date(offer.expires_at).getTime() <= Date.now()) {
        throw conflict('OFFER_EXPIRED', 'This ride offer has expired');
      }

      if (lockedRide.status !== RIDE_STATUS.REQUESTED || lockedRide.driver_id) {
        throw conflict('RIDE_ALREADY_ASSIGNED', 'This ride has already been assigned or closed');
      }

      const driverConflict = await client.query(
        `SELECT ride_id FROM rides
          WHERE driver_id = $1
            AND status = ANY($2::text[])
            AND ride_id <> $3
          LIMIT 1`,
        [offer.driver_id, [RIDE_STATUS.ASSIGNED, RIDE_STATUS.ARRIVED, RIDE_STATUS.IN_PROGRESS], lockedRide.ride_id],
      );
      if (driverConflict.rowCount > 0) {
        throw conflict('DRIVER_UNAVAILABLE', 'You are already assigned to another active ride');
      }

      const riderConflict = await client.query(
        `SELECT ride_id FROM rides
          WHERE rider_id = $1
            AND status = ANY($2::text[])
            AND ride_id <> $3
          LIMIT 1`,
        [lockedRide.rider_id, [RIDE_STATUS.REQUESTED, RIDE_STATUS.ASSIGNED, RIDE_STATUS.ARRIVED, RIDE_STATUS.IN_PROGRESS], lockedRide.ride_id],
      );
      if (riderConflict.rowCount > 0) {
        throw conflict('RIDER_BUSY', 'The rider already has another active ride');
      }

      await client.query(
        `UPDATE rides
            SET driver_id = $2, status = 'ASSIGNED', updated_at = now()
          WHERE ride_id = $1`,
        [lockedRide.ride_id, offer.driver_id],
      );
      await client.query(
        `UPDATE ride_offers SET status = 'ACCEPTED', responded_at = now() WHERE offer_id = $1`,
        [offerId],
      );
      await closeCompetingOffers(client, lockedRide.ride_id, offerId);
      await insertRideEvent(client, {
        rideId: lockedRide.ride_id,
        status: RIDE_STATUS.ASSIGNED,
        actorId: actor.userId,
        note: 'Driver accepted ride offer',
      });

      return { rideId: lockedRide.ride_id, riderId: lockedRide.rider_id, driverId: offer.driver_id };
    });
  } catch (error) {
    if (error.code === '23505' && String(error.constraint).includes('uq_driver_active_ride')) {
      recordBookingConflict();
      throw conflict('DRIVER_UNAVAILABLE', 'You are already assigned to another active ride');
    }
    if (error.code === '23505' && String(error.constraint).includes('uq_rider_active_ride')) {
      recordBookingConflict();
      throw conflict('RIDER_BUSY', 'The rider already has another active ride');
    }
    throw error;
  }

  recordMatchingAssignment();
  const fullRide = await findRideById(ride.rideId);
  const payload = { rideId: Number(ride.rideId), status: RIDE_STATUS.ASSIGNED, ride: serializeRide(fullRide) };
  emitToUser(ride.riderId, SOCKET_EVENTS.RIDE_UPDATE, payload);
  emitToUser(ride.driverId, SOCKET_EVENTS.RIDE_UPDATE, payload);
  emitToRide(ride.rideId, SOCKET_EVENTS.RIDE_UPDATE, payload);

  return serializeRide(fullRide);
}

export async function rejectOffer(offerId, actor) {
  const offerPreview = await findOfferById(offerId);
  if (!offerPreview) throw notFound('Ride offer not found');
  if (Number(offerPreview.driver_id) !== Number(actor.userId)) {
    throw forbidden('This ride offer is addressed to a different driver');
  }

  await withTransaction(async (client) => {
    const offer = await lockOffer(client, offerId);
    if (!offer) throw notFound('Ride offer not found');
    if (offer.status !== OFFER_STATUS.PENDING) {
      throw conflict('OFFER_NOT_PENDING', `This offer is already ${offer.status.toLowerCase()}`);
    }
    await client.query(
      `UPDATE ride_offers SET status = 'REJECTED', responded_at = now() WHERE offer_id = $1`,
      [offerId],
    );
  });

  wakeMatchingWorker();
  return { offerId: Number(offerId), status: OFFER_STATUS.REJECTED };
}

export async function getPendingOffersForDriver(driverId) {
  const rows = await listPendingOffersForDriver(driverId);
  return rows.map(serializeOffer);
}
