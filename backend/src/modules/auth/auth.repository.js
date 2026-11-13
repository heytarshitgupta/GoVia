import { query } from '../../config/db.js';

const PUBLIC_USER_COLUMNS = `
  u.user_id, u.name, u.email, u.role, u.created_at,
  dp.is_online,
  v.vehicle_id, v.registration_no, v.model AS vehicle_model
`;

export async function findUserByEmail(email) {
  const result = await query('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  return result.rows[0] || null;
}

export async function findPublicUserById(userId) {
  const result = await query(
    `SELECT ${PUBLIC_USER_COLUMNS}
       FROM users u
       LEFT JOIN driver_profiles dp ON dp.driver_id = u.user_id
       LEFT JOIN vehicles v ON v.driver_id = u.user_id
      WHERE u.user_id = $1`,
    [userId],
  );
  return result.rows[0] || null;
}

export async function insertUser(client, { name, email, passwordHash, role }) {
  const result = await client.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, lower($2), $3, $4)
     RETURNING user_id, name, email, role, created_at`,
    [name, email, passwordHash, role],
  );
  return result.rows[0];
}

export async function insertDriverProfile(client, driverId) {
  await client.query('INSERT INTO driver_profiles (driver_id) VALUES ($1)', [driverId]);
}

export async function insertVehicle(client, { driverId, registrationNo, model }) {
  const result = await client.query(
    `INSERT INTO vehicles (driver_id, registration_no, model)
     VALUES ($1, upper($2), $3)
     RETURNING vehicle_id, registration_no, model`,
    [driverId, registrationNo, model],
  );
  return result.rows[0];
}

export function toSafeUser(row) {
  const user = {
    user_id: Number(row.user_id),
    name: row.name,
    email: row.email,
    role: row.role,
    created_at: row.created_at,
  };
  if (row.role === 'DRIVER') {
    user.is_online = Boolean(row.is_online);
    if (row.vehicle_id) {
      user.vehicle = {
        vehicle_id: Number(row.vehicle_id),
        registration_no: row.registration_no,
        model: row.vehicle_model,
      };
    }
  }
  return user;
}
