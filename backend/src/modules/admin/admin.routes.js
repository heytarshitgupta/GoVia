import { Router } from 'express';
import { authenticate, requireAdmin } from '../../middleware/auth.js';
import { dashboard, users, drivers, rides, payments, monitoring } from './admin.controller.js';

const router = Router();

router.use(authenticate, requireAdmin);

router.get('/dashboard', dashboard);
router.get('/users', users);
router.get('/drivers', drivers);
router.get('/rides', rides);
router.get('/payments', payments);
router.get('/monitoring', monitoring);

export default router;
