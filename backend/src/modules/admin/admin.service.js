import { cacheAside } from '../../utils/cache.js';
import { query } from '../../config/db.js';
import { serializeRide } from '../rides/ride.serializer.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { Validator } from '../../utils/validate.js';
import { RIDE_STATUS, ROLES, PAYMENT_STATUS } from '../../config/constants.js';
import { badRequest } from '../../utils/errors.js';
import { toCsv, csvFilename } from '../../utils/csv.js';
import {
  dashboardCounts, countUsers, listUsers, countAdminDrivers, listAdminDrivers,
  countAdminRides, listAdminRides, countAdminPayments, listAdminPayments,
  exportAdminRides, exportAdminPayments,
} from './admin.repository.js';

export const ADMIN_DASHBOARD_CACHE_KEY = 'cache:admin:dashboard';
const DASHBOARD_TTL_SECONDS = 20;

export async function getAdminDashboard() {
  const cached = await cacheAside({
    key: ADMIN_DASHBOARD_CACHE_KEY,
    ttlSeconds: DASHBOARD_TTL_SECONDS,
    loader: async () => {
      const counts = await dashboardCounts();
      const ridesByStatus = await query(
        `SELECT status, count(*)::int AS count FROM rides GROUP BY status ORDER BY status`,
      );
      const revenueByDay = await query(
        `SELECT to_char(date_trunc('day', p.updated_at), 'YYYY-MM-DD') AS day,
                COALESCE(sum(p.amount), 0)::numeric(12,2) AS revenue
           FROM payments p
          WHERE p.status = 'SUCCESS' AND p.updated_at >= now() - interval '7 days'
          GROUP BY 1 ORDER BY 1`,
      );
      return {
        counts: {
          totalRiders: counts.total_riders,
          totalDrivers: counts.total_drivers,
          onlineDrivers: counts.online_drivers,
          activeRides: counts.active_rides,
          completedRides: counts.completed_rides,
          cancelledRides: counts.cancelled_rides,
          totalRides: counts.total_rides,
          successfulPayments: counts.successful_payments,
          totalRevenue: Number(counts.total_revenue),
        },
        ridesByStatus: ridesByStatus.rows,
        revenueByDay: revenueByDay.rows.map((row) => ({ day: row.day, revenue: Number(row.revenue) })),
        generatedAt: new Date().toISOString(),
      };
    },
  });

  return { ...cached.data, cache: { hit: cached.hit, durationMs: cached.durationMs, ttlSeconds: DASHBOARD_TTL_SECONDS } };
}

function validateSearch(search) {
  if (search === undefined || search === null) return '';
  const value = String(search).trim();
  if (value.length > 100) throw badRequest('search must be at most 100 characters');
  return value;
}

export async function getUsers(queryParams) {
  const { page, limit, offset } = parsePagination(queryParams);
  const search = validateSearch(queryParams.search);
  const role = queryParams.role || null;
  if (role && !Object.values(ROLES).includes(role)) throw badRequest('Invalid role filter');

  const [rows, total] = await Promise.all([
    listUsers({ search, role, limit, offset }),
    countUsers({ search, role }),
  ]);
  return {
    users: rows.map((row) => ({
      userId: Number(row.user_id),
      name: row.name,
      email: row.email,
      role: row.role,
      createdAt: row.created_at,
    })),
    pagination: paginationMeta(total, page, limit),
  };
}

export async function getDrivers(queryParams) {
  const { page, limit, offset } = parsePagination(queryParams);
  const search = validateSearch(queryParams.search);
  const [rows, total] = await Promise.all([
    listAdminDrivers({ search, limit, offset }),
    countAdminDrivers({ search }),
  ]);
  return {
    drivers: rows.map((row) => ({
      driverId: Number(row.user_id),
      name: row.name,
      email: row.email,
      isOnline: row.is_online,
      activeRideStatus: row.active_ride_status,
      completedRides: row.completed_rides,
      vehicle: row.registration_no
        ? { registrationNo: row.registration_no, model: row.model }
        : null,
      createdAt: row.created_at,
    })),
    pagination: paginationMeta(total, page, limit),
  };
}

export async function getRides(queryParams) {
  const { page, limit, offset } = parsePagination(queryParams);
  const search = validateSearch(queryParams.search);
  const status = queryParams.status || null;
  if (status && !Object.values(RIDE_STATUS).includes(status)) throw badRequest('Invalid status filter');

  const [rows, total] = await Promise.all([
    listAdminRides({ search, status, limit, offset }),
    countAdminRides({ search, status }),
  ]);
  return {
    rides: rows.map(serializeRide),
    pagination: paginationMeta(total, page, limit),
  };
}

export async function getPayments(queryParams) {
  const { page, limit, offset } = parsePagination(queryParams);
  const search = validateSearch(queryParams.search);
  const status = queryParams.status || null;
  if (status && !Object.values(PAYMENT_STATUS).includes(status)) throw badRequest('Invalid payment status filter');

  const [rows, total] = await Promise.all([
    listAdminPayments({ search, status, limit, offset }),
    countAdminPayments({ search, status }),
  ]);
  return {
    payments: rows.map((row) => ({
      paymentId: Number(row.payment_id),
      rideId: Number(row.ride_id),
      amount: Number(row.amount),
      status: row.status,
      method: row.method,
      providerRef: row.provider_ref,
      attemptCount: row.attempt_count,
      riderName: row.rider_name,
      driverName: row.driver_name,
      rideStatus: row.ride_status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      simulated: true,
    })),
    pagination: paginationMeta(total, page, limit),
  };
}

// Exported for tests of validation behaviour.
export const __validateSearch = validateSearch;

const iso = (value) => (value ? new Date(value).toISOString() : '');

export async function exportRidesCsv(queryParams = {}) {
  const search = validateSearch(queryParams.search);
  const status = queryParams.status || null;
  if (status && !Object.values(RIDE_STATUS).includes(status)) throw badRequest('Invalid status filter');

  const rows = await exportAdminRides({ search, status });
  const csv = toCsv([
    { key: 'ride_id', label: 'Ride ID' },
    { key: 'status', label: 'Status' },
    { key: 'rider_name', label: 'Rider' },
    { key: 'driver_name', label: 'Driver' },
    { key: 'pickup_name', label: 'Pickup' },
    { key: 'destination_name', label: 'Destination' },
    { key: 'estimated_distance_km', label: 'Distance (km)' },
    { key: 'estimated_duration_minutes', label: 'Duration (min)' },
    { key: 'estimated_fare', label: 'Fare (INR)' },
    { key: 'payment_status', label: 'Payment status' },
    { key: 'payment_method', label: 'Payment method' },
    { key: 'payment_amount', label: 'Payment amount (INR)' },
    { key: 'created_at', label: 'Requested at', value: (row) => iso(row.created_at) },
    { key: 'started_at', label: 'Started at', value: (row) => iso(row.started_at) },
    { key: 'completed_at', label: 'Completed at', value: (row) => iso(row.completed_at) },
    { key: 'cancelled_at', label: 'Cancelled at', value: (row) => iso(row.cancelled_at) },
    { key: 'cancellation_reason', label: 'Cancellation reason' },
  ], rows);
  return { filename: csvFilename('govia-rides'), csv, rowCount: rows.length };
}

export async function exportPaymentsCsv(queryParams = {}) {
  const search = validateSearch(queryParams.search);
  const status = queryParams.status || null;
  if (status && !Object.values(PAYMENT_STATUS).includes(status)) throw badRequest('Invalid payment status filter');

  const rows = await exportAdminPayments({ search, status });
  const csv = toCsv([
    { key: 'payment_id', label: 'Payment ID' },
    { key: 'ride_id', label: 'Ride ID' },
    { key: 'status', label: 'Status' },
    { key: 'method', label: 'Method' },
    { key: 'amount', label: 'Amount (INR)' },
    { key: 'provider_ref', label: 'Provider reference' },
    { key: 'attempt_count', label: 'Attempts' },
    { key: 'rider_name', label: 'Rider' },
    { key: 'driver_name', label: 'Driver' },
    { key: 'ride_status', label: 'Ride status' },
    { key: 'created_at', label: 'Created at', value: (row) => iso(row.created_at) },
    { key: 'updated_at', label: 'Updated at', value: (row) => iso(row.updated_at) },
  ], rows);
  return { filename: csvFilename('govia-payments'), csv, rowCount: rows.length };
}
