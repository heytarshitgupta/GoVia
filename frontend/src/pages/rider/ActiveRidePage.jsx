import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { riderApi } from '../../services/index.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSocket } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import MapView from '../../components/MapView.jsx';
import PaymentPanel from '../../components/PaymentPanel.jsx';
import Icon from '../../components/Icon.jsx';
import {
  Button, PageHeader, StatusBadge, EmptyState, InlineLoading, ConfirmDialog, Avatar,
} from '../../components/ui.jsx';
import {
  formatCurrency, formatDateTime, formatKm, formatMinutes, getErrorMessage,
} from '../../utils/format.js';

const STEPS = [
  { key: 'REQUESTED', label: 'Requested' },
  { key: 'ASSIGNED', label: 'Assigned' },
  { key: 'ARRIVED', label: 'Arrived' },
  { key: 'IN_PROGRESS', label: 'In progress' },
  { key: 'COMPLETED', label: 'Completed' },
];

const STATUS_COPY = {
  REQUESTED: {
    title: 'Finding a nearby driver',
    text: 'GoVia is offering your trip to the closest online drivers. Offers expire after 15 seconds and move to the next candidate.',
  },
  ASSIGNED: {
    title: 'Your driver is on the way',
    text: 'The driver has accepted your ride. Their live location updates every few seconds while they approach your pickup point.',
  },
  ARRIVED: {
    title: 'Your driver has arrived',
    text: 'Meet your driver at the pickup point. The trip begins when the driver starts the ride.',
  },
  IN_PROGRESS: {
    title: 'You are on your way',
    text: 'The trip is in progress. The fare will be settled once the driver completes the journey.',
  },
  COMPLETED: {
    title: 'Trip completed',
    text: 'Thanks for riding with GoVia. Settle the simulated fare below to finish the journey.',
  },
  CANCELLED: {
    title: 'Ride cancelled',
    text: 'This ride was cancelled. You can book a new ride at any time.',
  },
};

export default function ActiveRidePage() {
  const { rideId } = useParams();
  const { user } = useAuth();
  const { socket, connected } = useSocket();
  const toast = useToast();
  const navigate = useNavigate();
  const [ride, setRide] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [driverLocation, setDriverLocation] = useState(null);
  const [payment, setPayment] = useState(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const loadRide = useCallback(async () => {
    const response = await riderApi.ride(rideId);
    setRide(response.data.data.ride);
    return response.data.data.ride;
  }, [rideId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    riderApi.ride(rideId)
      .then((response) => {
        if (cancelled) return;
        setRide(response.data.data.ride);
        if (response.data.data.ride.status === 'COMPLETED') {
          return riderApi.payment(rideId)
            .then((paymentResponse) => {
              if (!cancelled) setPayment(paymentResponse.data.data.payment);
            })
            .catch(() => {});
        }
        return undefined;
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, 'Unable to load this ride.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [rideId]);

  useEffect(() => {
    if (!socket || !rideId) return undefined;
    const id = Number(rideId);
    socket.emit('ride:subscribe', { rideId: id });

    const onRideUpdate = (payload) => {
      if (Number(payload?.rideId) !== id) return;
      if (payload.ride) setRide(payload.ride);
      else loadRide().catch(() => {});
    };
    const onDriverLocation = (payload) => {
      if (Number(payload?.rideId) !== id) return;
      if (Number.isFinite(payload.latitude) && Number.isFinite(payload.longitude)) {
        setDriverLocation({ latitude: payload.latitude, longitude: payload.longitude, timestamp: payload.timestamp });
      }
    };
    const onPayment = (payload) => {
      if (payload?.payment) setPayment(payload.payment);
    };

    socket.on('ride_update', onRideUpdate);
    socket.on('driver_location', onDriverLocation);
    socket.on('payment_update', onPayment);

    return () => {
      socket.emit('ride:unsubscribe', { rideId: id });
      socket.off('ride_update', onRideUpdate);
      socket.off('driver_location', onDriverLocation);
      socket.off('payment_update', onPayment);
    };
  }, [socket, rideId, loadRide]);

  useEffect(() => {
    if (!ride?.driverId || !['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'].includes(ride.status)) return undefined;
    let cancelled = false;
    const fetchLocation = () => {
      riderApi.driverLocation(ride.rideId)
        .then((response) => {
          const location = response.data.data.location;
          if (!cancelled && location) {
            setDriverLocation({ ...location, source: 'poll' });
          }
        })
        .catch(() => {});
    };
    fetchLocation();
    const timer = window.setInterval(fetchLocation, 7000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [ride?.rideId, ride?.driverId, ride?.status]);

  const cancelRide = async () => {
    setCancelling(true);
    try {
      const response = await riderApi.cancel(ride.rideId, 'Cancelled from the rider tracking screen');
      setRide(response.data.data.ride);
      setCancelOpen(false);
      toast.success('Ride cancelled.');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Unable to cancel this ride.'));
    } finally {
      setCancelling(false);
    }
  };

  const markers = useMemo(() => {
    if (!ride) return [];
    const items = [
      { id: 'pickup', latitude: ride.pickup.latitude, longitude: ride.pickup.longitude, kind: 'pickup', label: `Pickup · ${ride.pickup.name}` },
      { id: 'destination', latitude: ride.destination.latitude, longitude: ride.destination.longitude, kind: 'destination', label: `Destination · ${ride.destination.name}` },
    ];
    if (driverLocation) {
      items.push({
        id: 'driver-live',
        latitude: driverLocation.latitude,
        longitude: driverLocation.longitude,
        kind: 'driver',
        label: 'Driver position (simulated)',
      });
    }
    return items;
  }, [ride, driverLocation]);

  if (loading) {
    return (
      <>
        <PageHeader eyebrow="Rider workspace" title="Loading ride…" />
        <div className="card card-body"><InlineLoading label="Fetching ride state from PostgreSQL…" /></div>
      </>
    );
  }

  if (error || !ride) {
    return (
      <>
        <PageHeader eyebrow="Rider workspace" title="Ride unavailable" />
        <div className="card">
          <EmptyState
            icon="alert"
            title="We could not load this ride"
            text={error || 'The ride may not exist, or it does not belong to your account.'}
            action={<Link className="btn btn-secondary" to="/rider">Back to booking</Link>}
          />
        </div>
      </>
    );
  }

  const steps = ride.status === 'CANCELLED' ? STEPS.slice(0, 2) : STEPS;
  const currentIndex = steps.findIndex((step) => step.key === ride.status);
  const cancelled = ride.status === 'CANCELLED';
  const copy = STATUS_COPY[ride.status] || { title: ride.status, text: '' };
  const routeLine = [
    { latitude: ride.pickup.latitude, longitude: ride.pickup.longitude },
    { latitude: ride.destination.latitude, longitude: ride.destination.longitude },
  ];
  const canCancel = ['REQUESTED', 'ASSIGNED', 'ARRIVED'].includes(ride.status);
  const isParticipant = ride.riderId === user?.user_id || ride.rider?.riderId === user?.user_id;

  return (
    <>
      <PageHeader
        eyebrow={`Ride #${ride.rideId}`}
        title={copy.title}
        subtitle={copy.text}
        actions={(
          <>
            <span className="connection-pill">
              <span className={`dot ${connected ? 'green' : 'amber'}`} />
              {connected ? 'Live tracking' : 'Polling updates'}
            </span>
            <StatusBadge status={ride.status} />
            <Link to="/rider" className="btn btn-secondary btn-sm">
              <Icon name="back" size={14} /> Book another
            </Link>
          </>
        )}
      />

      {cancelled && (
        <div className="card card-pad" style={{ marginBottom: 18 }}>
          <div className="row-between wrap">
            <div className="row">
              <span className="stat-icon" style={{ color: 'var(--red)' }}><Icon name="x" size={16} /></span>
              <div>
                <div className="strong">Ride cancelled</div>
                <div className="small muted">
                  {ride.cancellation?.reason || 'No reason was recorded.'}
                  {ride.cancellation?.at ? ` · ${formatDateTime(ride.cancellation.at)}` : ''}
                </div>
              </div>
            </div>
            <Link className="btn" to="/rider">Book a new ride</Link>
          </div>
        </div>
      )}

      <div className="ride-layout">
        <div className="stack">
          {ride.status === 'REQUESTED' && (
            <div className="card card-pad">
              <div className="row-between wrap">
                <div className="row">
                  <div className="stat-icon"><Icon name="search" size={16} /></div>
                  <div>
                    <div className="strong">Matching in progress</div>
                    <div className="small muted">Offers go to one driver at a time for 15 seconds.</div>
                  </div>
                </div>
                <div className="loading-inline" style={{ padding: 0 }}><span className="spinner sm" /> Looking for drivers</div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-body">
              <div className="ride-timeline">
                {steps.map((step, index) => {
                  const done = currentIndex >= index;
                  const current = currentIndex === index;
                  return (
                    <div key={step.key} className={`timeline-step ${done ? 'done' : ''} ${current ? 'current' : ''}`}>
                      <div className="timeline-dot" />
                      <div className="timeline-label">{step.label}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="section-title">Trip details</div>
              <span className="badge badge-neutral">{formatKm(ride.distanceKm)}</span>
            </div>
            <div className="card-body">
              <div className="ride-route">
                <div className="route-point">
                  <div className="route-rail"><span className="route-dot pickup" /><span className="route-line" /></div>
                  <div className="route-text">
                    <div className="label">Pickup</div>
                    <div className="value">{ride.pickup.name}</div>
                  </div>
                </div>
                <div className="route-point">
                  <div className="route-rail"><span className="route-dot destination" /></div>
                  <div className="route-text" style={{ paddingBottom: 0 }}>
                    <div className="label">Destination</div>
                    <div className="value">{ride.destination.name}</div>
                  </div>
                </div>
              </div>

              <div className="divider" />

              <div className="grid grid-2">
                <div className="kv"><span className="k">Estimated fare</span><span className="v">{formatCurrency(ride.estimatedFare)}</span></div>
                <div className="kv"><span className="k">Estimated time</span><span className="v">{formatMinutes(ride.durationMinutes)}</span></div>
                <div className="kv"><span className="k">Requested</span><span className="v">{formatDateTime(ride.timestamps.createdAt)}</span></div>
                <div className="kv"><span className="k">Last update</span><span className="v">{formatDateTime(ride.timestamps.updatedAt)}</span></div>
              </div>
            </div>
          </div>

          {ride.driver ? (
            <div className="card">
              <div className="card-header">
                <div className="section-title">Your driver</div>
                {ride.status === 'ASSIGNED' || ride.status === 'ARRIVED' ? (
                  <span className="badge badge-blue"><span className="dot" /> On the way</span>
                ) : ride.status === 'IN_PROGRESS' ? (
                  <span className="badge badge-green"><span className="dot" /> On trip</span>
                ) : (
                  <span className="badge badge-neutral"><span className="dot" /> Trip ended</span>
                )}
              </div>
              <div className="card-body">
                <div className="driver-cta">
                  <Avatar name={ride.driver.name} size={44} />
                  <div style={{ flex: 1 }}>
                    <div className="strong">{ride.driver.name}</div>
                    <div className="small muted">
                      {ride.driver.vehicle ? `${ride.driver.vehicle.model} · ` : ''}
                      {ride.driver.vehicle?.registrationNo || 'Vehicle details unavailable'}
                    </div>
                  </div>
                  {ride.driver.vehicle?.registrationNo && (
                    <span className="plate">{ride.driver.vehicle.registrationNo}</span>
                  )}
                </div>
                {driverLocation && (
                  <div className="small muted" style={{ marginTop: 12 }}>
                    Last simulated position: {driverLocation.latitude.toFixed(4)}, {driverLocation.longitude.toFixed(4)}
                    {driverLocation.timestamp ? ` · ${formatDateTime(driverLocation.timestamp)}` : ''}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="card">
              <div className="card-body">
                <div className="info-box">
                  A driver has not been assigned yet. This screen updates automatically when a driver accepts.
                </div>
              </div>
            </div>
          )}

          {ride.status === 'COMPLETED' && (
            <PaymentPanel
              ride={{ ...ride, payment: payment || ride.payment }}
              onChanged={(updated) => setPayment(updated)}
            />
          )}

          {canCancel && (
            <div className="card card-pad">
              <div className="row-between wrap">
                <div>
                  <div className="strong">Need to cancel?</div>
                  <div className="small muted">Cancellation is allowed until the trip starts. The server enforces the rule.</div>
                </div>
                <Button variant="danger-soft" onClick={() => setCancelOpen(true)}>
                  <Icon name="x" size={15} /> Cancel ride
                </Button>
              </div>
            </div>
          )}

          {!isParticipant && (
            <div className="error-box">You are viewing a ride that is not linked to your account.</div>
          )}
        </div>

        <div className="stack">
          <MapView
            markers={markers}
            route={routeLine}
            height=""
            legend
            fitMarkers
          />
          <div className="card">
            <div className="card-header"><div className="section-title">Fare estimate</div></div>
            <div className="card-body">
              <div className="fare-total">{formatCurrency(ride.estimatedFare)}</div>
              <div className="fare-breakdown">
                <div className="fare-row"><span>Distance</span><span>{formatKm(ride.distanceKm)}</span></div>
                <div className="fare-row"><span>Duration</span><span>{formatMinutes(ride.durationMinutes)}</span></div>
                <div className="fare-row"><span>Formula</span><span>₹40 + ₹12/km + ₹2/min</span></div>
              </div>
              <p className="tiny muted" style={{ marginTop: 10 }}>
                Final settlement uses the estimate stored at booking time. All payments are simulated.
              </p>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this ride?"
        message="The ride will move to CANCELLED. If a driver was assigned, they will be notified immediately. This action cannot be undone."
        confirmLabel="Cancel ride"
        loading={cancelling}
        onCancel={() => setCancelOpen(false)}
        onConfirm={cancelRide}
      />
    </>
  );
}
