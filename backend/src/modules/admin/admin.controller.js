import { asyncHandler } from '../../utils/errors.js';
import {
  getAdminDashboard, getUsers, getDrivers, getRides, getPayments,
  exportRidesCsv, exportPaymentsCsv,
} from './admin.service.js';
import { getDetailedMonitoring } from '../monitoring/monitoring.service.js';

export const dashboard = asyncHandler(async (_req, res) => {
  const data = await getAdminDashboard();
  res.json({ success: true, data, message: 'Operational overview' });
});

export const users = asyncHandler(async (req, res) => {
  const data = await getUsers(req.query);
  res.json({ success: true, data, message: 'Registered users' });
});

export const drivers = asyncHandler(async (req, res) => {
  const data = await getDrivers(req.query);
  res.json({ success: true, data, message: 'Registered drivers' });
});

export const rides = asyncHandler(async (req, res) => {
  const data = await getRides(req.query);
  res.json({ success: true, data, message: 'Ride records' });
});

export const payments = asyncHandler(async (req, res) => {
  const data = await getPayments(req.query);
  res.json({ success: true, data, message: 'Simulated payment records' });
});

export const monitoring = asyncHandler(async (_req, res) => {
  const data = await getDetailedMonitoring();
  res.json({ success: true, data, message: 'System monitoring' });
});

export const ridesExport = asyncHandler(async (req, res) => {
  const { filename, csv, rowCount } = await exportRidesCsv(req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Export-Rows', String(rowCount));
  res.send(csv);
});

export const paymentsExport = asyncHandler(async (req, res) => {
  const { filename, csv, rowCount } = await exportPaymentsCsv(req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Export-Rows', String(rowCount));
  res.send(csv);
});
