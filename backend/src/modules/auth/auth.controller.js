import { asyncHandler } from '../../utils/errors.js';
import { registerUser, loginUser, getCurrentUser } from './auth.service.js';

export const register = asyncHandler(async (req, res) => {
  const result = await registerUser(req.body);
  res.status(201).json({
    success: true,
    data: result,
    message: 'Account created successfully',
  });
});

export const login = asyncHandler(async (req, res) => {
  const result = await loginUser(req.body);
  res.json({
    success: true,
    data: result,
    message: 'Logged in successfully',
  });
});

export const me = asyncHandler(async (req, res) => {
  const user = await getCurrentUser(req.user.user_id);
  res.json({ success: true, data: { user }, message: 'Current user' });
});
