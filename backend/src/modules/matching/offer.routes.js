import { Router } from 'express';
import { authenticate, requireDriver } from '../../middleware/auth.js';
import { accept, reject } from './offer.controller.js';

const router = Router();

router.use(authenticate, requireDriver);

router.post('/:id/accept', accept);
router.post('/:id/reject', reject);

export default router;
