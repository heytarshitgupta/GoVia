import { asyncHandler } from '../../utils/errors.js';
import {
  createBooking, getRideForActor, getActiveRide, listMyRides,
  cancelRideAsRider, transitionRideStatus,
} from './ride.service.js';

export const bookRide = asyncHandler(async (req, res) => {
  const { ride, replayed } = await createBooking(req.body, req.user, req.headers['idempotency-key']);
  res.status(replayed ? 200 : 201).json({
    success: true,
    data: { ride, replayed },
    message: replayed ? 'Existing booking returned (idempotent replay)' : 'Ride requested',
  });
});

export const listRides = asyncHandler(async (req, res) => {
  const result = await listMyRides(req.user, req.query);
  res.json({ success: true, data: result, message: 'Ride history' });
});

export const getActive = asyncHandler(async (req, res) => {
  const ride = await getActiveRide(req.user);
  res.json({ success: true, data: { ride }, message: ride ? 'Active ride' : 'No active ride' });
});

export const getRide = asyncHandler(async (req, res) => {
  const result = await getRideForActor(req.params.id, req.user);
  res.json({ success: true, data: result, message: 'Ride details' });
});

export const cancelRide = asyncHandler(async (req, res) => {
  const ride = await cancelRideAsRider(req.params.id, req.user, req.body?.reason);
  res.json({ success: true, data: { ride }, message: 'Ride cancelled' });
});

export const updateStatus = asyncHandler(async (req, res) => {
  const ride = await transitionRideStatus(req.params.id, req.user, req.body?.status);
  res.json({ success: true, data: { ride }, message: `Ride marked ${ride.status}` });
});
