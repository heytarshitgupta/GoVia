import { asyncHandler } from '../../utils/errors.js';
import { acceptOffer, rejectOffer } from '../matching/offer.service.js';

export const accept = asyncHandler(async (req, res) => {
  const ride = await acceptOffer(Number(req.params.id), { userId: req.user.user_id, role: req.user.role });
  res.json({ success: true, data: { ride }, message: 'Ride offer accepted' });
});

export const reject = asyncHandler(async (req, res) => {
  const result = await rejectOffer(Number(req.params.id), { userId: req.user.user_id, role: req.user.role });
  res.json({ success: true, data: result, message: 'Ride offer rejected' });
});
