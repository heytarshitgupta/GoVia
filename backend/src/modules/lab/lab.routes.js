import { Router } from 'express';
import { authenticate, requireAdmin } from '../../middleware/auth.js';
import { status, cache, invalidateCache, race, idempotency, rollback } from './lab.controller.js';

const router = Router();

router.use(authenticate, requireAdmin);

router.get('/status', status);
router.get('/cache', cache);
router.post('/cache/invalidate', invalidateCache);
router.post('/race', race);
router.post('/idempotency', idempotency);
router.post('/rollback', rollback);

export default router;
