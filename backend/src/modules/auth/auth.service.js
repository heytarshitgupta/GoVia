import bcrypt from 'bcryptjs';
import env from '../../config/env.js';
import { withTransaction, query } from '../../config/db.js';
import { ROLES } from '../../config/constants.js';
import { conflict, unauthorized } from '../../utils/errors.js';
import { Validator, normaliseRegistration } from '../../utils/validate.js';
import { signToken } from '../../middleware/auth.js';
import {
  insertUser, insertDriverProfile, insertVehicle, findUserByEmail,
  findPublicUserById, toSafeUser,
} from './auth.repository.js';

export function validateRegistration(body) {
  const v = new Validator();
  const name = v.string(body.name, 'name', { min: 2, max: 120 });
  const email = v.email(body.email);
  const password = v.password(body.password);
  const confirmPassword = v.string(body.confirmPassword, 'confirmPassword');
  const role = v.enum(body.role, 'role', [ROLES.RIDER, ROLES.DRIVER]);

  if (password && confirmPassword) {
    v.exactly('confirmPassword', confirmPassword, password, 'Passwords do not match');
  }

  let vehicleModel = null;
  let vehicleRegistration = null;
  if (role === ROLES.DRIVER) {
    vehicleModel = v.string(body.vehicleModel, 'vehicleModel', { min: 2, max: 80 });
    const rawRegistration = v.string(body.vehicleRegistration, 'vehicleRegistration', { min: 4, max: 20 });
    vehicleRegistration = rawRegistration ? normaliseRegistration(rawRegistration) : null;
    if (vehicleRegistration && !/^[A-Z0-9-]{4,20}$/.test(vehicleRegistration)) {
      v.custom(false, 'vehicleRegistration', 'Use letters, numbers and dashes only');
    }
  }

  v.throwIfInvalid();
  return { name, email, password, role, vehicleModel, vehicleRegistration };
}

export async function registerUser(body) {
  const payload = validateRegistration(body);
  const passwordHash = await bcrypt.hash(payload.password, env.bcryptRounds);

  try {
    const user = await withTransaction(async (client) => {
      const created = await insertUser(client, {
        name: payload.name,
        email: payload.email,
        passwordHash,
        role: payload.role,
      });

      if (payload.role === ROLES.DRIVER) {
        await insertDriverProfile(client, created.user_id);
        await insertVehicle(client, {
          driverId: created.user_id,
          registrationNo: payload.vehicleRegistration,
          model: payload.vehicleModel,
        });
      }
      return created;
    });

    const safeUser = await findPublicUserById(user.user_id);
    return { user: toSafeUser(safeUser), token: signToken(user) };
  } catch (error) {
    if (error.code === '23505') {
      if (String(error.constraint).includes('registration')) {
        throw conflict('VEHICLE_REGISTRATION_TAKEN', 'This vehicle registration number is already registered');
      }
      throw conflict('EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw error;
  }
}

export async function loginUser({ email, password }) {
  const v = new Validator();
  const normalisedEmail = v.email(email);
  const suppliedPassword = v.string(password, 'password');
  v.throwIfInvalid();

  const user = await findUserByEmail(normalisedEmail);
  // Always run a comparison to keep the response time similar for unknown emails.
  const hash = user?.password_hash || '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalid';
  const matches = await bcrypt.compare(suppliedPassword, hash);
  if (!user || !matches) {
    throw unauthorized('Email or password is incorrect');
  }

  const safeUser = await findPublicUserById(user.user_id);
  return { user: toSafeUser(safeUser), token: signToken(user) };
}

export async function getCurrentUser(userId) {
  const row = await findPublicUserById(userId);
  if (!row) throw unauthorized('Account no longer exists');
  return toSafeUser(row);
}

export async function emailExists(email) {
  const result = await query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email]);
  return result.rowCount > 0;
}
