import { useEffect } from 'react';

const SUFFIX = 'GoVia';

/** Set a route-specific browser title while keeping the product name. */
export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ${SUFFIX}` : `${SUFFIX} — Your Journey. Your Way.`;
  }, [title]);
}

const EXACT_TITLES = {
  '/login': 'Sign in',
  '/register': 'Create account',
  '/rider': 'Book a ride',
  '/rider/history': 'Ride history',
  '/driver': 'Driver dashboard',
  '/driver/earnings': 'Earnings',
  '/admin': 'Overview',
  '/admin/users': 'Users',
  '/admin/drivers': 'Drivers',
  '/admin/rides': 'Rides',
  '/admin/payments': 'Payments',
  '/admin/monitoring': 'Monitoring',
  '/admin/lab': 'System Design Lab',
};

export function titleForPath(pathname) {
  if (EXACT_TITLES[pathname]) return EXACT_TITLES[pathname];
  const rideMatch = /^\/rider\/ride\/(\d+)$/.exec(pathname);
  if (rideMatch) return `Ride #${rideMatch[1]}`;
  if (pathname === '/rider/active') return 'Active ride';
  if (pathname === '/') return null;
  return 'Page not found';
}
