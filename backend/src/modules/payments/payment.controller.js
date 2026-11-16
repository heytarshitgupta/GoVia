import { asyncHandler, badRequest } from '../../utils/errors.js';
import { initiatePayment, handlePaymentWebhook, getPaymentForRide } from './payment.service.js';

export const initiate = asyncHandler(async (req, res) => {
  const result = await initiatePayment({
    rideId: req.params.id,
    rider: req.user,
    method: req.body?.method,
    simulateFailure: req.body?.simulateFailure === true,
  });
  res.status(201).json({
    success: true,
    data: result,
    message: 'Simulated payment initiated. Relay the signed callback to the webhook to confirm it.',
  });
});

export const getPayment = asyncHandler(async (req, res) => {
  const payment = await getPaymentForRide(req.params.id, req.user);
  res.json({ success: true, data: { payment }, message: payment ? 'Payment status' : 'No payment initiated yet' });
});

export const webhook = asyncHandler(async (req, res) => {
  if (!req.body || typeof req.body !== 'object') throw badRequest('Callback body is required');
  const signature = req.headers['x-govia-signature'];
  const result = await handlePaymentWebhook(req.body, signature);
  res.json({
    success: true,
    data: result,
    message: result.duplicate
      ? 'Duplicate callback acknowledged without changing the payment'
      : result.applied
        ? 'Payment callback processed'
        : 'Callback acknowledged; payment state unchanged',
  });
});
