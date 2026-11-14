import { Router } from 'express';
import { authenticate, requireRider } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { asyncHandler } from '../../utils/errors.js';
import { validateQuoteInput, buildQuote, getCachedFareConfig } from './fare.service.js';

const router = Router();

const quoteLimiter = rateLimit({ windowSeconds: 60, max: 30, keyPrefix: 'quote' });

router.post('/quotes', authenticate, requireRider, quoteLimiter, asyncHandler(async (req, res) => {
  const { pickup, destination } = validateQuoteInput(req.body);
  const quote = buildQuote({ pickup, destination });
  const config = await getCachedFareConfig();
  res.json({
    success: true,
    data: {
      pickup,
      destination,
      ...quote,
      config: config.data,
      fareConfigCache: { hit: config.hit, durationMs: config.durationMs },
    },
    message: 'Fare estimated',
  });
}));

export default router;
