/**
 * Authenticated API responses contain account, ride and payment data.
 * Prevent browsers and intermediaries from caching them.
 */
export function noStore(_req, res, next) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
}
