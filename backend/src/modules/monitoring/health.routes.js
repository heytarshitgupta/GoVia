import { Router } from 'express';
import { asyncHandler } from '../../utils/errors.js';
import { getHealthSummary } from './monitoring.service.js';

const router = Router();

router.get('/', asyncHandler(async (_req, res) => {
  const health = await getHealthSummary();
  // The public endpoint deliberately omits detailed infrastructure data.
  res.status(health.checks.database.ok ? 200 : 503).json({
    success: health.checks.database.ok,
    data: { status: health.status, service: health.service, timestamp: health.timestamp },
    message: health.checks.database.ok ? 'Service available' : 'Service unavailable',
  });
}));

router.get('/live', (_req, res) => {
  res.json({ success: true, data: { status: 'alive', timestamp: new Date().toISOString() }, message: 'Process is alive' });
});

router.get('/ready', asyncHandler(async (_req, res) => {
  const health = await getHealthSummary();
  res.status(health.checks.database.ok ? 200 : 503).json({
    success: health.checks.database.ok,
    data: { status: health.status, checks: health.checks },
    message: health.checks.database.ok ? 'Ready to serve traffic' : 'Not ready',
  });
}));

export default router;
