import { useState } from 'react';
import { riderApi } from '../services/index.js';
import { useToast } from '../context/ToastContext.jsx';
import { Button } from './ui.jsx';
import Icon from './Icon.jsx';
import { formatCurrency, formatDateTime, getErrorMessage } from '../utils/format.js';

const METHODS = [
  { id: 'UPI', label: 'Demo UPI', hint: 'Simulated instant transfer' },
  { id: 'CARD', label: 'Demo card', hint: 'No card details collected' },
  { id: 'CASH', label: 'Demo cash', hint: 'Simulated cash settlement' },
];

export default function PaymentPanel({ ride, onChanged }) {
  const toast = useToast();
  const [method, setMethod] = useState('UPI');
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const payment = ride.payment;

  const pay = async () => {
    setError('');
    setLoading(true);
    try {
      const initiated = await riderApi.initiatePayment(ride.rideId, {
        method,
        simulateFailure,
      });
      const provider = initiated.data.data.simulatedProvider;
      // Relay the signed provider callback exactly as a payment gateway would.
      const confirmed = await riderApi.confirmPayment(provider.callback);
      const updated = confirmed.data.data.payment;
      onChanged(updated);
      if (updated.status === 'SUCCESS') {
        toast.success(`Simulated payment of ${formatCurrency(updated.amount)} succeeded.`);
      } else {
        toast.error('The simulated provider declined this payment.');
      }
    } catch (err) {
      const code = err?.response?.data?.error?.code;
      if (code === 'PAYMENT_ALREADY_SUCCESS') {
        toast.info('This ride is already paid.');
        riderApi.payment(ride.rideId).then((response) => onChanged(response.data.data.payment)).catch(() => {});
      } else {
        setError(getErrorMessage(err, 'Unable to complete the simulated payment.'));
      }
    } finally {
      setLoading(false);
    }
  };

  if (payment?.status === 'SUCCESS') {
    return (
      <div className="card">
        <div className="card-header">
          <div className="section-title">Payment receipt</div>
          <span className="badge badge-SUCCESS"><span className="dot" /> Paid</span>
        </div>
        <div className="card-body">
          <div className="success-box" style={{ marginBottom: 14 }}>
            Simulated payment completed. No real money was transferred.
          </div>
          <div className="kv"><span className="k">Amount</span><span className="v">{formatCurrency(payment.amount)}</span></div>
          <div className="kv"><span className="k">Method</span><span className="v">{payment.method}</span></div>
          <div className="kv"><span className="k">Payment ID</span><span className="v mono">#{payment.paymentId}</span></div>
          <div className="kv"><span className="k">Provider reference</span><span className="v mono" style={{ fontSize: 11 }}>{payment.providerRef}</span></div>
          <div className="kv"><span className="k">Updated</span><span className="v">{formatDateTime(payment.updatedAt)}</span></div>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div className="section-title">Settle your fare</div>
          <div className="tiny muted" style={{ marginTop: 2 }}>Simulated provider · no real financial data</div>
        </div>
        <span className="badge badge-neutral">Demo</span>
      </div>
      <div className="card-body stack" style={{ gap: 13 }}>
        {payment?.status === 'FAILED' && (
          <div className="error-box">
            The previous simulated attempt failed{payment.failureReason ? `: ${payment.failureReason}` : ''}. You can retry safely — a successful payment is never duplicated.
          </div>
        )}

        <div className="panel">
          <div className="row-between">
            <span className="small muted">Amount due</span>
            <span className="strong" style={{ fontSize: 20 }}>{formatCurrency(ride.estimatedFare)}</span>
          </div>
        </div>

        <div className="form-grid" style={{ gap: 8 }}>
          {METHODS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`role-option ${method === item.id ? 'selected' : ''}`}
              onClick={() => setMethod(item.id)}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span>
                <span className="role-option-title">{item.label}</span>
                <span className="role-option-sub" style={{ display: 'block' }}>{item.hint}</span>
              </span>
              <span className={`dot ${method === item.id ? 'green' : ''}`} />
            </button>
          ))}
        </div>

        <label className="checkbox">
          <input type="checkbox" checked={simulateFailure} onChange={(event) => setSimulateFailure(event.target.checked)} />
          <span>Simulate a declined payment (demonstrates failure handling)</span>
        </label>

        {error && <div className="error-box">{error}</div>}

        <Button variant="green" size="lg" className="btn-block" onClick={pay} loading={loading}>
          <Icon name="card" size={16} />
          {loading ? 'Contacting simulated provider…' : `Pay ${formatCurrency(ride.estimatedFare)} with ${METHODS.find((item) => item.id === method)?.label}`}
        </Button>
        <p className="tiny muted" style={{ lineHeight: 1.55 }}>
          The backend creates a PENDING payment, signs a demo callback with an HMAC secret, verifies
          the signature and expected amount, then commits SUCCESS or FAILED. Ride status stays independent.
        </p>
      </div>
    </div>
  );
}
