import { Router } from 'express';
import { authenticate, requireDriver } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { me, updateAvailability, sendLocation, offers, earnings } from './driver.controller.js';

const router = Router();

router.use(authenticate, requireDriver);

const locationLimiter = rateLimit({ windowSeconds: 60, max: 60, keyPrefix: 'location' });

router.get('/me', me);
router.patch('/me/availability', updateAvailability);
router.post('/me/location', locationLimiter, sendLocation);
router.get('/me/offers', offers);
router.get('/me/earnings', earnings);

export default router;
