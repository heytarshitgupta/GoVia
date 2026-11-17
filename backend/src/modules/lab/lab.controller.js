import { asyncHandler, forbidden } from '../../utils/errors.js';
import env from '../../config/env.js';
import {
  runCacheDemo, invalidateCacheDemo, runRaceDemo, runIdempotencyDemo,
  runRollbackDemo, getLabStatus,
} from './lab.service.js';

function assertDemoMode() {
  if (!env.demoMode || env.nodeEnv === 'production') {
    throw forbidden('The System Design Lab is disabled outside local demo mode');
  }
}

export const status = asyncHandler(async (_req, res) => {
  res.json({ success: true, data: await getLabStatus(), message: 'Lab status' });
});

export const cache = asyncHandler(async (req, res) => {
  assertDemoMode();
  const result = await runCacheDemo({ refresh: req.query.refresh === 'true' });
  res.json({ success: true, data: result, message: result.hit ? 'Cache hit' : 'Cache miss' });
});

export const invalidateCache = asyncHandler(async (_req, res) => {
  assertDemoMode();
  const result = await invalidateCacheDemo();
  res.json({ success: true, data: result, message: 'Demonstration cache key invalidated' });
});

export const race = asyncHandler(async (_req, res) => {
  assertDemoMode();
  const result = await runRaceDemo();
  res.json({ success: true, data: result, message: 'Concurrent assignment demonstration complete' });
});

export const idempotency = asyncHandler(async (_req, res) => {
  assertDemoMode();
  const result = await runIdempotencyDemo();
  res.json({ success: true, data: result, message: 'Idempotency demonstration complete' });
});

export const rollback = asyncHandler(async (req, res) => {
  assertDemoMode();
  const result = await runRollbackDemo(req.user.user_id);
  res.json({ success: true, data: result, message: 'Rollback demonstration complete' });
});
