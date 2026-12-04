import { api } from '../api/client.js';

export const authApi = {
  login: (payload) => api.post('/auth/login', payload),
  register: (payload) => api.post('/auth/register', payload),
  me: () => api.get('/auth/me'),
};

export const riderApi = {
  quote: (payload) => api.post('/quotes', payload),
  nearbyDrivers: (latitude, longitude) => api.get('/nearby-drivers', { params: { lat: latitude, lng: longitude } }),
  book: (payload, idempotencyKey) => api.post('/rides', payload, {
    headers: { 'Idempotency-Key': idempotencyKey },
  }),
  activeRide: () => api.get('/rides/active'),
  history: (params) => api.get('/rides', { params }),
  ride: (id) => api.get(`/rides/${id}`),
  cancel: (id, reason) => api.post(`/rides/${id}/cancel`, { reason }),
  driverLocation: (id) => api.get(`/rides/${id}/driver-location`),
  initiatePayment: (id, payload) => api.post(`/rides/${id}/payment`, payload),
  payment: (id) => api.get(`/rides/${id}/payment`),
  confirmPayment: (callback) => api.post('/payments/webhook', callback.body, {
    headers: { [callback.header]: callback.signature },
  }),
};

export const driverApi = {
  me: () => api.get('/drivers/me'),
  setAvailability: (isOnline) => api.patch('/drivers/me/availability', { isOnline }),
  sendLocation: (latitude, longitude) => api.post('/drivers/me/location', { latitude, longitude }),
  offers: () => api.get('/drivers/me/offers'),
  acceptOffer: (id) => api.post(`/offers/${id}/accept`),
  rejectOffer: (id) => api.post(`/offers/${id}/reject`),
  activeRide: () => api.get('/rides/active'),
  ride: (id) => api.get(`/rides/${id}`),
  updateStatus: (id, status) => api.patch(`/rides/${id}/status`, { status }),
  earnings: () => api.get('/drivers/me/earnings'),
  history: (params) => api.get('/rides', { params }),
};

export const adminApi = {
  dashboard: () => api.get('/admin/dashboard'),
  users: (params) => api.get('/admin/users', { params }),
  drivers: (params) => api.get('/admin/drivers', { params }),
  rides: (params) => api.get('/admin/rides', { params }),
  payments: (params) => api.get('/admin/payments', { params }),
  exportRides: (params) => api.get('/admin/rides/export.csv', { params, responseType: 'blob' }),
  exportPayments: (params) => api.get('/admin/payments/export.csv', { params, responseType: 'blob' }),
  monitoring: () => api.get('/admin/monitoring'),
  labStatus: () => api.get('/admin/lab/status'),
  labCache: (refresh) => api.get('/admin/lab/cache', { params: refresh ? { refresh: 'true' } : {} }),
  labInvalidateCache: () => api.post('/admin/lab/cache/invalidate'),
  labRace: () => api.post('/admin/lab/race'),
  labIdempotency: () => api.post('/admin/lab/idempotency'),
  labRollback: () => api.post('/admin/lab/rollback'),
};
