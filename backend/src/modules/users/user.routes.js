import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/errors.js';
import { query } from '../../config/db.js';
import { Validator } from '../../utils/validate.js';
import { toSafeUser } from '../auth/auth.repository.js';

const router = Router();

router.use(authenticate);

router.get('/me', asyncHandler(async (req, res) => {
  res.json({ success: true, data: { user: toSafeUser(req.user) }, message: 'Current user' });
}));

router.patch('/me', asyncHandler(async (req, res) => {
  const v = new Validator();
  const name = v.string(req.body?.name, 'name', { min: 2, max: 120 });
  v.throwIfInvalid();
  const updated = await query(
    'UPDATE users SET name = $2, updated_at = now() WHERE user_id = $1 RETURNING user_id, name, email, role, created_at',
    [req.user.user_id, name],
  );
  res.json({ success: true, data: { user: toSafeUser(updated.rows[0]) }, message: 'Profile updated' });
}));

export default router;
