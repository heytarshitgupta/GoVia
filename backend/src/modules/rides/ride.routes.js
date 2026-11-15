import { Router } from 'express';
import { authenticate, requireDriver, requireRole } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { ROLES } from '../../config/constants.js';
import {
  bookRide, listRides, getActive, getRide, cancelRide, updateStatus,
} from './ride.controller.js';
import { getRideDriverLocation } from '../locations/location.service.js';

const router = Router();

const bookingLimiter = rateLimit({ windowSeconds: 60, max: 10, keyPrefix: 'booking' });

router.use(authenticate);

router.post('/', requireRole(ROLES.RIDER), bookingLimiter, bookRide);
router.get('/', requireRole(ROLES.RIDER, ROLES.DRIVER), listRides);
router.get('/active', requireRole(ROLES.RIDER, ROLES.DRIVER), getActive);
router.get('/:id', getRide);
router.get('/:id/events', getRide);
router.get('/:id/driver-location', requireRole(ROLES.RIDER, ROLES.DRIVER), async (req, res, next) => {
  try {
    const location = await getRideDriverLocation(req.params.id, req.user);
    res.json({ success: true, data: { location }, message: 'Driver location' });
  } catch (error) {
    next(error);
  }
});
router.post('/:id/cancel', requireRole(ROLES.RIDER), cancelRide);
router.patch('/:id/status', requireDriver, updateStatus);

export default router;
