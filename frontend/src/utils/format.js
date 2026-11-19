export const formatCurrency = (value) => {
  const amount = Number(value || 0);
  return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: amount % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
};

export const formatDate = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const formatDateTime = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
};

export const formatTime = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

export const formatKm = (value) => `${Number(value || 0).toFixed(2)} km`;
export const formatMinutes = (value) => `${Math.round(Number(value || 0))} min`;

export const initials = (name = '') => name
  .split(' ')
  .filter(Boolean)
  .slice(0, 2)
  .map((part) => part[0]?.toUpperCase())
  .join('') || 'GV';

export const statusLabel = (status) => ({
  REQUESTED: 'Searching',
  ASSIGNED: 'Driver assigned',
  ARRIVED: 'Driver arrived',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  PENDING: 'Pending',
  SUCCESS: 'Paid',
  FAILED: 'Failed',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
  RIDER: 'Rider',
  DRIVER: 'Driver',
  ADMIN: 'Admin',
}[status] || status || '—');

export const formatSeconds = (seconds) => `${Math.max(0, Math.ceil(seconds))}s`;

export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const payload = error?.response?.data?.error;
  if (payload?.details && Array.isArray(payload.details) && payload.details.length > 0) {
    return `${payload.message}: ${payload.details.map((item) => item.message).join(', ')}`;
  }
  return payload?.message || error?.message || fallback;
}

export const roleHome = (role) => ({
  RIDER: '/rider',
  DRIVER: '/driver',
  ADMIN: '/admin',
}[role] || '/login');

export function maskId(value) {
  return value === null || value === undefined ? '—' : String(value);
}
