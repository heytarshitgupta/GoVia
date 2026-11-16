import { Validator } from '../../utils/validate.js';
import { asyncHandler, notFound } from '../../utils/errors.js';
import { getDriverProfile, setDriverAvailability, getDriverEarnings } from './driver.service.js';
import { getPendingOffersForDriver } from '../matching/offer.service.js';
import { updateDriverLocation } from '../locations/location.service.js';

export const me = asyncHandler(async (req, res) => {
  const profile = await getDriverProfile(req.user.user_id);
  if (!profile) throw notFound('Driver profile not found');
  res.json({ success: true, data: profile, message: 'Driver profile' });
});

export const updateAvailability = asyncHandler(async (req, res) => {
  const v = new Validator();
  v.custom(typeof req.body?.isOnline === 'boolean', 'isOnline', 'isOnline must be true or false');
  v.throwIfInvalid();
  const result = await setDriverAvailability(req.user.user_id, req.body.isOnline);
  res.json({ success: true, data: result, message: result.isOnline ? 'You are online' : 'You are offline' });
});

export const sendLocation = asyncHandler(async (req, res) => {
  const v = new Validator();
  const coords = v.coordinates(req.body?.latitude, req.body?.longitude, 'location');
  v.throwIfInvalid();
  const location = await updateDriverLocation(req.user.user_id, {
    latitude: coords.latitude,
    longitude: coords.longitude,
  });
  res.json({ success: true, data: { location }, message: 'Location updated' });
});

export const offers = asyncHandler(async (req, res) => {
  const pending = await getPendingOffersForDriver(req.user.user_id);
  res.json({ success: true, data: { offers: pending }, message: 'Pending ride offers' });
});

export const earnings = asyncHandler(async (req, res) => {
  const result = await getDriverEarnings(req.user.user_id);
  res.json({ success: true, data: result, message: 'Driver earnings' });
});
