import { Router } from 'express';
import { authenticate, requireRider, requireRole } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { ROLES } from '../../config/constants.js';
import { initiate, getPayment, webhook } from './payment.controller.js';

const router = Router();

const paymentLimiter = rateLimit({ windowSeconds: 60, max: 20, keyPrefix: 'payment' });
const webhookLimiter = rateLimit({
  windowSeconds: 60, max: 60, keyPrefix: 'payment-webhook', keyFrom: (req) => req.ip,
});

// Simulated provider callback: public route, protected by an HMAC signature.
router.post('/payments/webhook', webhookLimiter, webhook);

router.post('/rides/:id/payment', authenticate, requireRider, paymentLimiter, initiate);
router.get('/rides/:id/payment', authenticate, requireRole(ROLES.RIDER, ROLES.DRIVER, ROLES.ADMIN), getPayment);

export default router;
