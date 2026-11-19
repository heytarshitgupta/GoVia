import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { riderApi } from '../../services/index.js';
import { DEMO_LOCATIONS, nearestDemoLocation } from '../../utils/locations.js';
import { getErrorMessage, formatCurrency, formatKm, formatMinutes, formatDateTime } from '../../utils/format.js';
import { useToast } from '../../context/ToastContext.jsx';
import MapView from '../../components/MapView.jsx';
import Icon from '../../components/Icon.jsx';
import {
  Button, PageHeader, StatusBadge, EmptyState, InlineLoading,
} from '../../components/ui.jsx';

export default function RiderDashboard() {
  const toast = useToast();
  const navigate = useNavigate();
  const [mode, setMode] = useState('pickup');
  const [pickup, setPickup] = useState(DEMO_LOCATIONS[0]);
  const [destination, setDestination] = useState(null);
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [nearby, setNearby] = useState({ drivers: [], redisAvailable: true });
  const [activeRide, setActiveRide] = useState(null);
  const [recent, setRecent] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const idempotencyRef = useRef(null);
  const autoSelectedDestination = useRef(false);

  const payload = useMemo(() => ({
    pickupName: pickup?.name,
    pickupLat: pickup?.latitude,
    pickupLng: pickup?.longitude,
    destinationName: destination?.name,
    destinationLat: destination?.latitude,
    destinationLng: destination?.longitude,
  }), [pickup, destination]);

  useEffect(() => {
    riderApi.activeRide()
      .then((response) => setActiveRide(response.data.data.ride))
      .catch(() => {});
    riderApi.history({ page: 1, limit: 4 })
      .then((response) => setRecent(response.data.data.rides))
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }, []);

  useEffect(() => {
    if (!pickup) return;
    let cancelled = false;
    riderApi.nearbyDrivers(pickup.latitude, pickup.longitude)
      .then((response) => {
        if (!cancelled) setNearby(response.data.data);
      })
      .catch(() => {
        if (!cancelled) setNearby({ drivers: [], redisAvailable: false });
      });
    return () => { cancelled = true; };
  }, [pickup]);

  useEffect(() => {
    idempotencyRef.current = null;
    setQuote(null);
    setQuoteError('');
    if (!pickup || !destination) return undefined;

    let cancelled = false;
    setQuoteLoading(true);
    const timer = window.setTimeout(() => {
      riderApi.quote(payload)
        .then((response) => {
          if (!cancelled) setQuote(response.data.data);
        })
        .catch((error) => {
          if (!cancelled) setQuoteError(getErrorMessage(error, 'Unable to estimate the fare.'));
        })
        .finally(() => {
          if (!cancelled) setQuoteLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [payload, pickup, destination]);

  const selectPreset = (target, presetId) => {
    if (!presetId) {
      if (target === 'pickup') setPickup(null);
      else setDestination(null);
      return;
    }
    const preset = DEMO_LOCATIONS.find((location) => location.id === presetId);
    if (!preset) return;
    if (target === 'pickup') {
      setPickup(preset);
      if (!destination && !autoSelectedDestination.current && preset.id !== 'chitkara') {
        // no automatic jump; the rider stays in control
      }
    } else {
      setDestination(preset);
      autoSelectedDestination.current = true;
    }
  };

  const handleMapClick = useCallback(({ latitude, longitude }) => {
    const nearest = nearestDemoLocation(latitude, longitude);
    const selection = {
      id: 'map',
      name: nearest ? `${nearest.name} area` : 'Pinned location',
      area: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
      latitude,
      longitude,
    };
    if (mode === 'pickup') {
      setPickup(selection);
      if (!destination) setMode('destination');
    } else {
      setDestination(selection);
    }
  }, [mode, destination]);

  const swap = () => {
    setPickup(destination);
    setDestination(pickup);
  };

  const bookRide = async () => {
    if (!quote || !pickup || !destination || booking) return;
    setBookingError('');
    setBooking(true);
    try {
      if (!idempotencyRef.current) idempotencyRef.current = crypto.randomUUID();
      const response = await riderApi.book(payload, idempotencyRef.current);
      const { ride, replayed } = response.data.data;
      toast.success(replayed ? 'Existing booking restored' : 'Ride requested — finding a driver');
      navigate(`/rider/ride/${ride.rideId}`);
    } catch (error) {
      const code = error?.response?.data?.error?.code;
      setBookingError(getErrorMessage(error, 'Unable to book the ride.'));
      if (code === 'ACTIVE_RIDE_EXISTS') {
        toast.error('You already have an active ride.');
        riderApi.activeRide()
          .then((response) => {
            const ride = response.data.data.ride;
            if (ride) navigate(`/rider/ride/${ride.rideId}`);
          })
          .catch(() => {});
      }
    } finally {
      setBooking(false);
    }
  };

  const markers = [
    ...(pickup ? [{ id: 'pickup', latitude: pickup.latitude, longitude: pickup.longitude, kind: 'pickup', label: `Pickup · ${pickup.name}` }] : []),
    ...(destination ? [{ id: 'destination', latitude: destination.latitude, longitude: destination.longitude, kind: 'destination', label: `Destination · ${destination.name}` }] : []),
    ...nearby.drivers.map((driver) => ({
      id: driver.marker,
      latitude: driver.latitude,
      longitude: driver.longitude,
      kind: 'driver',
      label: `Online driver ≈ ${driver.distanceKm} km away`,
    })),
  ];

  const routeLine = pickup && destination
    ? [{ latitude: pickup.latitude, longitude: pickup.longitude }, { latitude: destination.latitude, longitude: destination.longitude }]
    : null;

  return (
    <>
      <PageHeader
        eyebrow="Rider workspace"
        title="Where are you headed?"
        subtitle="Choose a saved place or pin any point on the map. Estimates are calculated on the backend using straight-line distance."
        actions={(
          <Link to="/rider/history" className="btn btn-secondary">
            <Icon name="history" size={15} /> Full ride history
          </Link>
        )}
      />

      {activeRide && (
        <div className="card card-pad" style={{ marginBottom: 18, borderColor: 'var(--line-strong)' }}>
          <div className="row-between wrap">
            <div className="row">
              <div className="stat-icon"><Icon name="route" size={16} /></div>
              <div>
                <div className="strong">You have an active ride</div>
                <div className="small muted">
                  {activeRide.pickup.name} → {activeRide.destination.name} · Ride #{activeRide.rideId}
                </div>
              </div>
            </div>
            <div className="row">
              <StatusBadge status={activeRide.status} />
              <Link className="btn btn-sm" to={`/rider/ride/${activeRide.rideId}`}>
                Track ride <Icon name="arrow" size={14} />
              </Link>
            </div>
          </div>
        </div>
      )}

      <div className="booking-grid">
        <div className="card booking-panel">
          <div className="card-header">
            <div>
              <div className="section-title">Plan your trip</div>
              <div className="tiny muted" style={{ marginTop: 2 }}>{nearby.drivers.length} online driver{nearby.drivers.length === 1 ? '' : 's'} nearby</div>
            </div>
            <div className="mode-toggle" role="group" aria-label="Map selection mode">
              <button type="button" className={mode === 'pickup' ? 'active' : ''} onClick={() => setMode('pickup')}>Pickup</button>
              <button type="button" className={mode === 'destination' ? 'active' : ''} onClick={() => setMode('destination')}>Destination</button>
            </div>
          </div>

          <div className="card-body stack" style={{ gap: 13 }}>
            <div>
              <div className="eyebrow" style={{ marginBottom: 6 }}>Pickup</div>
              <div className="panel" style={{ padding: '10px 12px' }}>
                <div className="row">
                  <span className="location-dot pickup" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="location-name">{pickup?.name || 'Select a pickup point'}</div>
                    <div className="location-area">{pickup?.area || 'Choose from the list or click the map'}</div>
                  </div>
                  {pickup && (
                    <button type="button" className="btn btn-ghost btn-icon" onClick={() => setPickup(null)} aria-label="Clear pickup">
                      <Icon name="x" size={14} />
                    </button>
                  )}
                </div>
              </div>
              <select
                className="select"
                style={{ marginTop: 8 }}
                value={DEMO_LOCATIONS.some((location) => location.id === pickup?.id) ? pickup.id : ''}
                onChange={(event) => selectPreset('pickup', event.target.value)}
                aria-label="Choose pickup preset"
              >
                <option value="">Choose a saved place…</option>
                {DEMO_LOCATIONS.map((location) => (
                  <option key={location.id} value={location.id}>{location.name} — {location.area}</option>
                ))}
              </select>
            </div>

            <div className="row-between">
              <div style={{ height: 1, background: 'var(--line)', flex: 1 }} />
              <button type="button" className="btn btn-secondary btn-sm" onClick={swap} disabled={!pickup || !destination}>
                <Icon name="refresh" size={13} /> Swap
              </button>
              <div style={{ height: 1, background: 'var(--line)', flex: 1 }} />
            </div>

            <div>
              <div className="eyebrow" style={{ marginBottom: 6 }}>Destination</div>
              <div className="panel" style={{ padding: '10px 12px' }}>
                <div className="row">
                  <span className="location-dot destination" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="location-name">{destination?.name || 'Select a destination'}</div>
                    <div className="location-area">{destination?.area || 'Choose from the list or click the map'}</div>
                  </div>
                  {destination && (
                    <button type="button" className="btn btn-ghost btn-icon" onClick={() => setDestination(null)} aria-label="Clear destination">
                      <Icon name="x" size={14} />
                    </button>
                  )}
                </div>
              </div>
              <select
                className="select"
                style={{ marginTop: 8 }}
                value={DEMO_LOCATIONS.some((location) => location.id === destination?.id) ? destination.id : ''}
                onChange={(event) => selectPreset('destination', event.target.value)}
                aria-label="Choose destination preset"
              >
                <option value="">Choose a saved place…</option>
                {DEMO_LOCATIONS.map((location) => (
                  <option key={location.id} value={location.id}>{location.name} — {location.area}</option>
                ))}
              </select>
            </div>

            <div className="tiny muted">
              Click the map to set the <strong>{mode}</strong> point. Route lines are straight-line approximations, not road directions.
            </div>

            {quoteError && <div className="error-box">{quoteError}</div>}

            {quoteLoading && <InlineLoading label="Calculating distance and fare…" />}

            {quote && !quoteLoading && (
              <div className="fare-card">
                <div className="row-between">
                  <span className="eyebrow">Estimated fare</span>
                  <span className="badge badge-neutral">Server-calculated</span>
                </div>
                <div className="fare-total" style={{ marginTop: 8 }}>{formatCurrency(quote.fare.total)} <small>INR</small></div>
                <div className="trip-metrics">
                  <div className="trip-metric">
                    <div className="trip-metric-label">Distance</div>
                    <div className="trip-metric-value">{formatKm(quote.distanceKm)}</div>
                  </div>
                  <div className="trip-metric">
                    <div className="trip-metric-label">Est. time</div>
                    <div className="trip-metric-value">{formatMinutes(quote.durationMinutes)}</div>
                  </div>
                </div>
                <div className="fare-breakdown">
                  <div className="fare-row"><span>Base fare</span><span>{formatCurrency(quote.fare.baseFare)}</span></div>
                  <div className="fare-row"><span>Distance · {formatKm(quote.distanceKm)}</span><span>{formatCurrency(quote.fare.distanceCharge)}</span></div>
                  <div className="fare-row"><span>Time · {formatMinutes(quote.durationMinutes)}</span><span>{formatCurrency(quote.fare.timeCharge)}</span></div>
                  <div className="fare-row total"><span>Total estimate</span><span>{formatCurrency(quote.fare.total)}</span></div>
                </div>
                <p className="tiny muted" style={{ marginTop: 10, lineHeight: 1.55 }}>{quote.config?.estimateDisclaimer}</p>
              </div>
            )}

            {bookingError && <div className="error-box">{bookingError}</div>}

            <Button size="lg" className="btn-block" onClick={bookRide} loading={booking} disabled={!quote || quoteLoading}>
              {quote ? `Book ride · ${formatCurrency(quote.fare.total)}` : 'Book ride'}
              {!booking && <Icon name="arrow" size={16} />}
            </Button>
            <div className="tiny muted" style={{ textAlign: 'center' }}>
              Booking uses an idempotency key, so a double click cannot create two rides.
            </div>
          </div>
        </div>

        <div>
          <MapView
            markers={markers}
            route={routeLine}
            onMapClick={handleMapClick}
            height="tall"
            legend
            fitMarkers
          />
          <div className="row-between" style={{ marginTop: 10 }}>
            <span className="tiny muted">Map data © OpenStreetMap contributors · booking region: Chandigarh, Mohali & Rajpura</span>
            {!nearby.redisAvailable && <span className="badge badge-red">Live positions unavailable</span>}
          </div>
        </div>
      </div>

      <section style={{ marginTop: 26 }}>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="section-title">Recent rides</h2>
            <p className="tiny muted" style={{ marginTop: 2 }}>Actual records from your ride history.</p>
          </div>
          <Link to="/rider/history" className="btn btn-ghost btn-sm">View all <Icon name="arrow" size={14} /></Link>
        </div>

        <div className="card">
          {historyLoading ? (
            <div className="card-body"><InlineLoading label="Loading recent rides…" /></div>
          ) : recent.length === 0 ? (
            <EmptyState
              icon="history"
              title="No rides yet"
              text="Your completed and cancelled GoVia journeys will appear here."
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Ride</th>
                    <th>Route</th>
                    <th>Date</th>
                    <th>Fare</th>
                    <th>Status</th>
                    <th>Payment</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {recent.map((ride) => (
                    <tr key={ride.rideId}>
                      <td className="cell-main">#{ride.rideId}</td>
                      <td>
                        <div>{ride.pickup.name}</div>
                        <div className="cell-sub">→ {ride.destination.name}</div>
                      </td>
                      <td className="muted nowrap">{formatDateTime(ride.timestamps.createdAt)}</td>
                      <td className="strong">{formatCurrency(ride.estimatedFare)}</td>
                      <td><StatusBadge status={ride.status} /></td>
                      <td>{ride.payment ? <StatusBadge status={ride.payment.status} /> : <span className="muted tiny">Not initiated</span>}</td>
                      <td><Link className="table-link" to={`/rider/ride/${ride.rideId}`}>Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
