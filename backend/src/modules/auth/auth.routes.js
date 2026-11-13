import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { register, login, me } from './auth.controller.js';

const router = Router();

const loginLimiter = rateLimit({
  windowSeconds: 300,
  max: 10,
  keyPrefix: 'login',
  keyFrom: (req) => `${req.ip}:${String(req.body?.email || '').toLowerCase()}`,
});

router.post('/register', register);
router.post('/login', loginLimiter, login);
router.get('/me', authenticate, me);

export default router;
