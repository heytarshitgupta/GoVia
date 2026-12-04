import { createRequire } from 'node:module';
import { Router } from 'express';
import env from '../../config/env.js';

const require = createRequire(import.meta.url);
const pkg = require('../../../package.json');

const router = Router();

/**
 * Public, non-sensitive build metadata. Useful for smoke tests and for
 * confirming which API version a deployed frontend is talking to.
 */
router.get('/', (_req, res) => {
  res.json({
    success: true,
    data: {
      name: pkg.name,
      version: pkg.version,
      apiVersion: 'v1',
      environment: env.nodeEnv,
      demoMode: env.demoMode,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
    message: 'GoVia API metadata',
  });
});

export default router;
