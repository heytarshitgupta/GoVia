export const ROLES = Object.freeze({
  RIDER: 'RIDER',
  DRIVER: 'DRIVER',
  ADMIN: 'ADMIN',
});

export const RIDE_STATUS = Object.freeze({
  REQUESTED: 'REQUESTED',
  ASSIGNED: 'ASSIGNED',
  ARRIVED: 'ARRIVED',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
});

export const ACTIVE_RIDE_STATUSES = Object.freeze([
  RIDE_STATUS.REQUESTED,
  RIDE_STATUS.ASSIGNED,
  RIDE_STATUS.ARRIVED,
  RIDE_STATUS.IN_PROGRESS,
]);

export const CANCELLABLE_STATUSES = Object.freeze([
  RIDE_STATUS.REQUESTED,
  RIDE_STATUS.ASSIGNED,
  RIDE_STATUS.ARRIVED,
]);

/** Authoritative ride state machine. Any transition not listed here is rejected. */
export const RIDE_TRANSITIONS = Object.freeze({
  REQUESTED: [RIDE_STATUS.ASSIGNED, RIDE_STATUS.CANCELLED],
  ASSIGNED: [RIDE_STATUS.ARRIVED, RIDE_STATUS.CANCELLED],
  ARRIVED: [RIDE_STATUS.IN_PROGRESS, RIDE_STATUS.CANCELLED],
  IN_PROGRESS: [RIDE_STATUS.COMPLETED],
  COMPLETED: [],
  CANCELLED: [],
});

export const OFFER_STATUS = Object.freeze({
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
});

export const PAYMENT_STATUS = Object.freeze({
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
});

export const PAYMENT_METHODS = Object.freeze(['UPI', 'CARD', 'CASH']);

export const SOCKET_EVENTS = Object.freeze({
  RIDE_OFFER: 'ride_offer',
  RIDE_UPDATE: 'ride_update',
  DRIVER_LOCATION: 'driver_location',
  OFFER_EXPIRED: 'offer_expired',
  PAYMENT_UPDATE: 'payment_update',
});

export const BOOKING_CANCELLED_NO_DRIVER = 'NO_DRIVER_AVAILABLE';
