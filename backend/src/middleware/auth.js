import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import { query } from '../config/db.js';
import { forbidden, unauthorized } from '../utils/errors.js';
import { ROLES } from '../config/constants.js';

export function signToken(user) {
  return jwt.sign(
    { sub: String(user.user_id), role: user.role, name: user.name },
    env.jwtSecret,
    { expiresIn: env.jwtExpiry, issuer: 'govia' },
  );
}

export function verifyToken(token) {
  return jwt.verify(token, env.jwtSecret, { issuer: 'govia' });
}

function extractBearer(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

/**
 * Verifies the JWT signature and expiry, then reloads the account so a deleted
 * user or changed role cannot rely on an old token.
 */
export async function authenticate(req, _res, next) {
  try {
    const token = extractBearer(req);
    if (!token) throw unauthorized();

    let payload;
    try {
      payload = verifyToken(token);
    } catch (error) {
      if (error.name === 'TokenExpiredError') throw unauthorized('Your session has expired. Please log in again.');
      throw unauthorized('Invalid authentication token');
    }

    const result = await query(
      `SELECT u.user_id, u.name, u.email, u.role, u.created_at,
              dp.is_online
         FROM users u
         LEFT JOIN driver_profiles dp ON dp.driver_id = u.user_id
        WHERE u.user_id = $1`,
      [payload.sub],
    );
    if (result.rowCount === 0) throw unauthorized('Account no longer exists');

    req.user = result.rows[0];
    req.token = token;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('This action requires a different account role'));
    return next();
  };
}

export const requireAdmin = requireRole(ROLES.ADMIN);
export const requireRider = requireRole(ROLES.RIDER);
export const requireDriver = requireRole(ROLES.DRIVER);
