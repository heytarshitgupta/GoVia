import crypto from 'node:crypto';
import env from '../../config/env.js';
import { query, withTransaction } from '../../config/db.js';
import { PAYMENT_METHODS, PAYMENT_STATUS, RIDE_STATUS, ROLES, SOCKET_EVENTS } from '../../config/constants.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';
import { cacheDelete } from '../../utils/cache.js';
import { emitToRide, emitToUser } from '../../sockets/io.js';
import { Validator } from '../../utils/validate.js';
import { ADMIN_DASHBOARD_CACHE_KEY } from '../rides/ride.service.js';

/**
 * Simulated payment provider.
 *
 * No card data is collected. The backend signs a demo callback with
 * PAYMENT_WEBHOOK_SECRET; the browser relays that callback to the webhook
 * endpoint, which verifies the signature and the expected amount.
 */
export function canonicalCallbackString(payload) {
  const amount = Number(payload.amount).toFixed(2);
  return `${payload.eventId}|${payload.paymentId}|${payload.providerRef}|${amount}|${payload.outcome}`;
}

export function signCallback(payload) {
  return crypto.createHmac('sha256', env.paymentWebhookSecret).update(canonicalCallbackString(payload)).digest('hex');
}

function signatureMatches(payload, signature) {
  if (!signature || typeof signature !== 'string') return false;
  const expected = signCallback(payload);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function serializePayment(row) {
  if (!row) return null;
  return {
    paymentId: Number(row.payment_id),
    rideId: Number(row.ride_id),
    amount: Number(row.amount),
    status: row.status,
    method: row.method,
    providerRef: row.provider_ref,
    attemptCount: row.attempt_count,
    failureReason: row.failure_reason,
    simulated: true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function loadPaymentByRide(rideId, client = null) {
  const executor = client || { query };
  const result = await executor.query('SELECT * FROM payments WHERE ride_id = $1', [rideId]);
  return result.rows[0] || null;
}

async function loadPaymentById(paymentId, client = null) {
  const executor = client || { query };
  const result = await executor.query('SELECT * FROM payments WHERE payment_id = $1', [paymentId]);
  return result.rows[0] || null;
}

export async function initiatePayment({ rideId, rider, method, simulateFailure = false }) {
  const v = new Validator();
  v.enum(method, 'method', PAYMENT_METHODS);
  v.throwIfInvalid();

  const id = Number(rideId);
  const outcome = simulateFailure && env.demoMode ? PAYMENT_STATUS.FAILED : PAYMENT_STATUS.SUCCESS;

  const result = await withTransaction(async (client) => {
    const rideResult = await client.query('SELECT * FROM rides WHERE ride_id = $1 FOR UPDATE', [id]);
    if (rideResult.rowCount === 0) throw notFound('Ride not found');
    const ride = rideResult.rows[0];
    if (Number(ride.rider_id) !== Number(rider.user_id)) throw notFound('Ride not found');
    if (ride.status !== RIDE_STATUS.COMPLETED) {
      throw conflict('RIDE_NOT_COMPLETED', 'Payment can only be initiated after the ride is completed');
    }

    const existing = await loadPaymentByRide(id, client);
    if (existing && existing.status === PAYMENT_STATUS.SUCCESS) {
      throw conflict('PAYMENT_ALREADY_SUCCESS', 'This ride has already been paid successfully');
    }

    const providerRef = existing?.provider_ref || `SIM-${crypto.randomUUID()}`;
    const amount = Number(ride.estimated_fare);

    const saved = await client.query(
      `INSERT INTO payments (ride_id, amount, status, method, provider_ref, attempt_count)
       VALUES ($1, $2, 'PENDING', $3, $4, 1)
       ON CONFLICT (ride_id) DO UPDATE
         SET method = EXCLUDED.method,
             provider_ref = EXCLUDED.provider_ref,
             status = 'PENDING',
             attempt_count = payments.attempt_count + 1,
             failure_reason = NULL,
             updated_at = now()
       RETURNING *`,
      [id, amount, method, providerRef],
    );

    const payment = saved.rows[0];
    const callbackPayload = {
      eventId: crypto.randomUUID(),
      paymentId: Number(payment.payment_id),
      rideId: id,
      providerRef: payment.provider_ref,
      amount: Number(payment.amount),
      outcome,
    };

    return {
      payment,
      riderId: ride.rider_id,
      driverId: ride.driver_id,
      callbackPayload,
    };
  });

  await cacheDelete(ADMIN_DASHBOARD_CACHE_KEY);
  emitToUser(result.riderId, SOCKET_EVENTS.PAYMENT_UPDATE, { payment: serializePayment(result.payment) });
  if (result.driverId) emitToUser(result.driverId, SOCKET_EVENTS.PAYMENT_UPDATE, { payment: serializePayment(result.payment) });
  emitToRide(id, SOCKET_EVENTS.PAYMENT_UPDATE, { payment: serializePayment(result.payment) });

  return {
    payment: serializePayment(result.payment),
    simulatedProvider: {
      label: 'GoVia simulated payment provider',
      method,
      outcome,
      callback: {
        url: '/api/v1/payments/webhook',
        method: 'POST',
        header: 'x-govia-signature',
        body: result.callbackPayload,
        signature: signCallback(result.callbackPayload),
      },
      note: 'No real money moves. This callback is generated by the backend and verified with an HMAC signature.',
    },
  };
}

export async function handlePaymentWebhook(payload, signature) {
  if (!env.paymentWebhookSecret) {
    throw notFound('Payment webhook is not configured');
  }
  if (!signatureMatches(payload, signature)) {
    throw forbidden('Invalid payment callback signature');
  }

  const paymentId = Number(payload.paymentId);
  const outcome = payload.outcome;
  if (!Number.isInteger(paymentId) || ![PAYMENT_STATUS.SUCCESS, PAYMENT_STATUS.FAILED].includes(outcome)) {
    throw badRequest('Invalid callback payload');
  }

  const result = await withTransaction(async (client) => {
    const paymentResult = await client.query('SELECT * FROM payments WHERE payment_id = $1 FOR UPDATE', [paymentId]);
    if (paymentResult.rowCount === 0) throw notFound('Payment not found');
    const payment = paymentResult.rows[0];

    if (payment.provider_ref !== payload.providerRef) throw badRequest('Provider reference does not match');
    if (Number(payment.amount) !== Number(payload.amount)) throw badRequest('Callback amount does not match the payment');

    const payloadHash = crypto.createHash('sha256').update(canonicalCallbackString(payload)).digest('hex');
    const duplicate = await client.query(
      'SELECT event_id FROM payment_events WHERE payment_id = $1 AND payload_hash = $2',
      [paymentId, payloadHash],
    );
    if (duplicate.rowCount > 0) {
      return { payment, duplicate: true, applied: false };
    }

    await client.query(
      `INSERT INTO payment_events (payment_id, provider_ref, outcome, payload_hash)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [paymentId, payload.providerRef, outcome, payloadHash],
    );

    if (payment.status === PAYMENT_STATUS.SUCCESS) {
      return { payment, duplicate: false, applied: false };
    }
    if (payment.status === PAYMENT_STATUS.FAILED && outcome === PAYMENT_STATUS.SUCCESS) {
      return { payment, duplicate: false, applied: false };
    }

    const updated = await client.query(
      `UPDATE payments
          SET status = $2,
              failure_reason = $3,
              updated_at = now()
        WHERE payment_id = $1
        RETURNING *`,
      [paymentId, outcome, outcome === PAYMENT_STATUS.FAILED ? 'Simulated provider declined the payment' : null],
    );

    const ride = await client.query('SELECT rider_id, driver_id FROM rides WHERE ride_id = $1', [payment.ride_id]);
    return {
      payment: updated.rows[0],
      duplicate: false,
      applied: true,
      riderId: ride.rows[0].rider_id,
      driverId: ride.rows[0].driver_id,
    };
  });

  if (result.applied) {
    await cacheDelete(ADMIN_DASHBOARD_CACHE_KEY);
    const eventPayload = { payment: serializePayment(result.payment) };
    emitToUser(result.riderId, SOCKET_EVENTS.PAYMENT_UPDATE, eventPayload);
    if (result.driverId) emitToUser(result.driverId, SOCKET_EVENTS.PAYMENT_UPDATE, eventPayload);
    emitToRide(result.payment.ride_id, SOCKET_EVENTS.PAYMENT_UPDATE, eventPayload);
  }

  return {
    payment: serializePayment(result.payment),
    duplicate: result.duplicate,
    applied: result.applied,
  };
}

export async function getPaymentForRide(rideId, actor) {
  const result = await query(
    `SELECT r.rider_id, r.driver_id, p.*
       FROM rides r LEFT JOIN payments p ON p.ride_id = r.ride_id
      WHERE r.ride_id = $1`,
    [Number(rideId)],
  );
  if (result.rowCount === 0) throw notFound('Ride not found');
  const row = result.rows[0];
  const allowed = actor.role === ROLES.ADMIN
    || Number(row.rider_id) === Number(actor.user_id)
    || (row.driver_id && Number(row.driver_id) === Number(actor.user_id));
  if (!allowed) throw notFound('Ride not found');
  if (!row.payment_id) return null;
  return serializePayment(row);
}

export { loadPaymentById };
