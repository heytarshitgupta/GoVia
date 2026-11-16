import { Router } from 'express';
import { authenticate, requireRider } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/errors.js';
import { Validator } from '../../utils/validate.js';
import { listNearbyDrivers } from './nearby.service.js';

const router = Router();

router.get('/nearby-drivers', authenticate, requireRider, asyncHandler(async (req, res) => {
  const v = new Validator();
  const coords = v.coordinates(req.query.lat, req.query.lng, 'pickup');
  const radius = req.query.radiusKm === undefined ? 8 : v.number(req.query.radiusKm, 'radiusKm', { min: 1, max: 25 });
  v.throwIfInvalid();

  const result = await listNearbyDrivers({
    latitude: coords.latitude,
    longitude: coords.longitude,
    radiusKm: radius,
  });
  res.json({
    success: true,
    data: result,
    message: 'Nearby online drivers (approximate live positions)',
  });
}));

export default router;
