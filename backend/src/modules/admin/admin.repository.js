import { query } from '../../config/db.js';
import { RIDE_SELECT } from '../rides/ride.repository.js';

export async function dashboardCounts() {
  const result = await query(`
    SELECT
      (SELECT count(*)::int FROM users WHERE role = 'RIDER') AS total_riders,
      (SELECT count(*)::int FROM driver_profiles) AS total_drivers,
      (SELECT count(*)::int FROM driver_profiles WHERE is_online = TRUE) AS online_drivers,
      (SELECT count(*)::int FROM rides WHERE status IN ('REQUESTED','ASSIGNED','ARRIVED','IN_PROGRESS')) AS active_rides,
      (SELECT count(*)::int FROM rides WHERE status = 'COMPLETED') AS completed_rides,
      (SELECT count(*)::int FROM rides WHERE status = 'CANCELLED') AS cancelled_rides,
      (SELECT count(*)::int FROM payments WHERE status = 'SUCCESS') AS successful_payments,
      (SELECT COALESCE(sum(amount), 0)::numeric(12,2) FROM payments WHERE status = 'SUCCESS') AS total_revenue,
      (SELECT count(*)::int FROM rides) AS total_rides
  `);
  return result.rows[0];
}

export async function countUsers({ search = '', role = null }) {
  const params = [];
  const clauses = [];
  if (search) {
    params.push(`%${search}%`);
    clauses.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
  }
  if (role) {
    params.push(role);
    clauses.push(`u.role = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(`SELECT count(*)::int AS total FROM users u ${where}`, params);
  return result.rows[0].total;
}

export async function listUsers({ search = '', role = null, limit, offset }) {
  const params = [];
  const clauses = [];
  if (search) {
    params.push(`%${search}%`);
    clauses.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
  }
  if (role) {
    params.push(role);
    clauses.push(`u.role = $${params.length}`);
  }
  params.push(limit, offset);
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(
    `SELECT u.user_id, u.name, u.email, u.role, u.created_at
       FROM users u ${where}
      ORDER BY u.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return result.rows;
}

export async function countAdminDrivers({ search = '' }) {
  const params = [];
  let where = '';
  if (search) {
    params.push(`%${search}%`);
    where = `WHERE (u.name ILIKE $1 OR u.email ILIKE $1 OR v.registration_no ILIKE $1)`;
  }
  const result = await query(
    `SELECT count(*)::int AS total
       FROM driver_profiles dp
       JOIN users u ON u.user_id = dp.driver_id
       LEFT JOIN vehicles v ON v.driver_id = dp.driver_id
       ${where}`,
    params,
  );
  return result.rows[0].total;
}

export async function listAdminDrivers({ search = '', limit, offset }) {
  const params = [];
  let where = '';
  if (search) {
    params.push(`%${search}%`);
    where = `WHERE (u.name ILIKE $1 OR u.email ILIKE $1 OR v.registration_no ILIKE $1)`;
  }
  params.push(limit, offset);
  const result = await query(
    `SELECT u.user_id, u.name, u.email, u.created_at,
            dp.is_online, v.registration_no, v.model,
            (SELECT count(*)::int FROM rides r WHERE r.driver_id = u.user_id AND r.status = 'COMPLETED') AS completed_rides,
            (SELECT r.status FROM rides r
              WHERE r.driver_id = u.user_id AND r.status IN ('ASSIGNED','ARRIVED','IN_PROGRESS')
              ORDER BY r.created_at DESC LIMIT 1) AS active_ride_status
       FROM driver_profiles dp
       JOIN users u ON u.user_id = dp.driver_id
       LEFT JOIN vehicles v ON v.driver_id = dp.driver_id
       ${where}
      ORDER BY u.name ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return result.rows;
}

export async function countAdminRides({ search = '', status = null }) {
  const params = [];
  const clauses = [];
  if (search) {
    params.push(`%${search}%`);
    clauses.push(`(r.pickup_name ILIKE $${params.length} OR r.destination_name ILIKE $${params.length} OR ru.name ILIKE $${params.length})`);
  }
  if (status) {
    params.push(status);
    clauses.push(`r.status = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(
    `SELECT count(*)::int AS total FROM rides r JOIN users ru ON ru.user_id = r.rider_id ${where}`,
    params,
  );
  return result.rows[0].total;
}

export async function listAdminRides({ search = '', status = null, limit, offset }) {
  const params = [];
  const clauses = [];
  if (search) {
    params.push(`%${search}%`);
    clauses.push(`(r.pickup_name ILIKE $${params.length} OR r.destination_name ILIKE $${params.length} OR ru.name ILIKE $${params.length})`);
  }
  if (status) {
    params.push(status);
    clauses.push(`r.status = $${params.length}`);
  }
  params.push(limit, offset);
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(
    `${RIDE_SELECT} ${where}
      ORDER BY r.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return result.rows;
}

export async function countAdminPayments({ search = '', status = null }) {  const params = [];
  const clauses = [];
  if (search) {
    params.push(`%${search}%`);
    clauses.push(`(p.provider_ref ILIKE $${params.length} OR ru.name ILIKE $${params.length} OR CAST(r.ride_id AS TEXT) = $${params.length + 1})`);
    params.push(search.replace(/[^0-9]/g, '') || '0');
  }
  if (status) {
    params.push(status);
    clauses.push(`p.status = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(
    `SELECT count(*)::int AS total
       FROM payments p
       JOIN rides r ON r.ride_id = p.ride_id
       JOIN users ru ON ru.user_id = r.rider_id
       ${where}`,
    params,
  );
  return result.rows[0].total;
}

export async function listAdminPayments({ search = '', status = null, limit, offset }) {
  const params = [];
  const clauses = [];
  if (search) {
    params.push(`%${search}%`);
    clauses.push(`(p.provider_ref ILIKE $${params.length} OR ru.name ILIKE $${params.length} OR CAST(r.ride_id AS TEXT) = $${params.length + 1})`);
    params.push(search.replace(/[^0-9]/g, '') || '0');
  }
  if (status) {
    params.push(status);
    clauses.push(`p.status = $${params.length}`);
  }
  params.push(limit, offset);
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(
    `SELECT p.payment_id, p.ride_id, p.amount, p.status, p.method, p.provider_ref,
            p.attempt_count, p.created_at, p.updated_at,
            ru.name AS rider_name, du.name AS driver_name, r.status AS ride_status
       FROM payments p
       JOIN rides r ON r.ride_id = p.ride_id
       JOIN users ru ON ru.user_id = r.rider_id
       LEFT JOIN users du ON du.user_id = r.driver_id
       ${where}
      ORDER BY p.updated_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return result.rows;
}

const EXPORT_ROW_LIMIT = 5000;

export async function exportAdminRides({ search = '', status = null }) {
  const params = [];
  const clauses = [];
  if (search) {
    params.push(`%${search}%`);
    clauses.push(`(r.pickup_name ILIKE $${params.length} OR r.destination_name ILIKE $${params.length} OR ru.name ILIKE $${params.length})`);
  }
  if (status) {
    params.push(status);
    clauses.push(`r.status = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(
    `${RIDE_SELECT} ${where}
      ORDER BY r.created_at DESC
      LIMIT ${EXPORT_ROW_LIMIT}`,
    params,
  );
  return result.rows;
}

export async function exportAdminPayments({ search = '', status = null }) {
  const params = [];
  const clauses = [];
  if (search) {
    params.push(`%${search}%`);
    clauses.push(`(p.provider_ref ILIKE $${params.length} OR ru.name ILIKE $${params.length} OR CAST(r.ride_id AS TEXT) = $${params.length + 1})`);
    params.push(search.replace(/[^0-9]/g, '') || '0');
  }
  if (status) {
    params.push(status);
    clauses.push(`p.status = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(
    `SELECT p.payment_id, p.ride_id, p.amount, p.status, p.method, p.provider_ref,
            p.attempt_count, p.created_at, p.updated_at,
            ru.name AS rider_name, du.name AS driver_name, r.status AS ride_status
       FROM payments p
       JOIN rides r ON r.ride_id = p.ride_id
       JOIN users ru ON ru.user_id = r.rider_id
       LEFT JOIN users du ON du.user_id = r.driver_id
       ${where}
      ORDER BY p.updated_at DESC
      LIMIT ${EXPORT_ROW_LIMIT}`,
    params,
  );
  return result.rows;
}
