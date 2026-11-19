import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { driverApi } from '../../services/index.js';
import { DEFAULT_DRIVER_POSITION } from '../../utils/locations.js';
import { useSocket } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import MapView from '../../components/MapView.jsx';
import Icon from '../../components/Icon.jsx';
import {
  Button, PageHeader, StatusBadge, EmptyState, InlineLoading, StatCard, Avatar,
} from '../../components/ui.jsx';
import {
  formatCurrency, formatDateTime, formatKm, formatMinutes, getErrorMessage, formatTime,
} from '../../utils/format.js';

const NEXT_ACTION = {
  ASSIGNED: { label: 'Mark arrived at pickup', status: 'ARRIVED', icon: 'pin' },
  ARRIVED: { label: 'Start the trip', status: 'IN_PROGRESS', icon: 'play' },
  IN_PROGRESS: { label: 'Complete the trip', status: 'COMPLETED', icon: 'flag' },
};

const moveToward = (from, to, fraction) => ({
  latitude: from.latitude + (to.latitude - from.latitude) * fraction,
  longitude: from.longitude + (to.longitude - from.longitude) * fraction,
});

function OfferOverlay({ offer, onAccept, onReject, busy }) {
  const [remaining, setRemaining] = useState(() => Math.max(0, Math.ceil((new Date(offer.expiresAt).getTime() - Date.now()) / 1000)));
  const total = Math.max(1, Math.ceil((new Date(offer.expiresAt).getTime() - new Date(offer.createdAt).getTime()) / 1000));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setRemaining(Math.max(0, Math.ceil((new Date(offer.expiresAt).getTime() - Date.now()) / 1000)));
    }, 500);
    return () => window.clearInterval(timer);
  }, [offer.expiresAt]);

  const pct = Math.max(0, Math.min(100, (remaining / total) * 100));

  return (
    <div className="offer-overlay" role="dialog" aria-modal="true" aria-label="New ride offer">
      <div className="offer-card">
        <div className="offer-head">
          <div className="row-between">
            <span className="eyebrow">New ride offer · #{offer.rideId}</span>
            <span className="badge badge-green" style={{ background: 'rgba(255,255,255,0.12)', color: '#8fd9b4' }}>
              {remaining > 0 ? 'Act fast' : 'Expired'}
            </span>
          </div>
          <div className="offer-fare" style={{ marginTop: 12 }}>{formatCurrency(offer.ride.estimatedFare)}</div>
          <div className="small" style={{ color: '#b9bdc3', marginTop: 4 }}>
            {formatKm(offer.ride.distanceKm)} · {formatMinutes(offer.ride.durationMinutes)} · {offer.ride.riderName}
          </div>
        </div>
        <div className="offer-body">
          <div className="ride-route">
            <div className="route-point">
              <div className="route-rail"><span className="route-dot pickup" /><span className="route-line" /></div>
              <div className="route-text">
                <div className="label">Pickup</div>
                <div className="value">{offer.ride.pickup.name}</div>
              </div>
            </div>
            <div className="route-point">
              <div className="route-rail"><span className="route-dot destination" /></div>
              <div className="route-text" style={{ paddingBottom: 0 }}>
                <div className="label">Destination</div>
                <div className="value">{offer.ride.destination.name}</div>
              </div>
            </div>
          </div>

          <div className="countdown">
            <div className="countdown-track">
              <div className={`countdown-fill ${remaining <= 5 ? 'low' : ''}`} style={{ width: `${pct}%` }} />
            </div>
            <div className="countdown-label">
              <span>Offer expires automatically</span>
              <span className="mono">{remaining}s</span>
            </div>
          </div>

          <div className="row" style={{ marginTop: 16 }}>
            <Button variant="secondary" className="btn-block" onClick={onReject} disabled={busy}>
              <Icon name="x" size={15} /> Decline
            </Button>
            <Button variant="green" className="btn-block" onClick={onAccept} loading={busy} disabled={remaining <= 0}>
              <Icon name="check" size={15} /> Accept ride
            </Button>
          </div>
          <p className="tiny muted" style={{ marginTop: 10, lineHeight: 1.55 }}>
            Accepting runs a PostgreSQL transaction with <code>SELECT … FOR UPDATE</code> on the ride,
            driver and offer rows, so a driver can never hold two active rides.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function DriverDashboard() {
  const { socket, connected } = useSocket();
  const toast = useToast();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offers, setOffers] = useState([]);
  const [offerBusy, setOfferBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [location, setLocation] = useState(null);
  const [locationBusy, setLocationBusy] = useState(false);

  const positionRef = useRef({ ...DEFAULT_DRIVER_POSITION });
  const activeRideRef = useRef(null);
  const onlineRef = useRef(false);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const activeRide = profile?.activeRide || null;
  activeRideRef.current = activeRide;
  onlineRef.current = Boolean(profile?.isOnline);

  const loadProfile = useCallback(async () => {
    const response = await driverApi.me();
    setProfile(response.data.data);
    return response.data.data;
  }, []);

  const loadOffers = useCallback(async () => {
    const response = await driverApi.offers();
    setOffers(response.data.data.offers);
    return response.data.data.offers;
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([driverApi.me(), driverApi.offers()])
      .then(([profileResponse, offersResponse]) => {
        if (cancelled) return;
        setProfile(profileResponse.data.data);
        setOffers(offersResponse.data.data.offers);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, 'Unable to load your driver workspace.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  // Poll offers as a fallback for environments where the socket cannot connect.
  useEffect(() => {
    if (!profile?.isOnline) return undefined;
    const timer = window.setInterval(() => {
      driverApi.offers().then((response) => setOffers(response.data.data.offers)).catch(() => {});
    }, 6000);
    return () => window.clearInterval(timer);
  }, [profile?.isOnline]);

  // Push a simulated GPS position every 5 seconds while online, matching the design.
  useEffect(() => {
    if (!profile?.isOnline) return undefined;
    let cancelled = false;

    const tick = async () => {
      const ride = activeRideRef.current;
      let next = positionRef.current;

      if (ride && ['ASSIGNED', 'ARRIVED'].includes(ride.status)) {
        next = moveToward(positionRef.current, ride.pickup, 0.18);
      } else if (ride && ride.status === 'IN_PROGRESS') {
        next = moveToward(positionRef.current, ride.destination, 0.12);
      } else {
        next = {
          latitude: positionRef.current.latitude + (Math.random() - 0.5) * 0.0016,
          longitude: positionRef.current.longitude + (Math.random() - 0.5) * 0.0016,
        };
      }

      positionRef.current = next;
      if (cancelled) return;
      try {
        await driverApi.sendLocation(next.latitude, next.longitude);
        if (!cancelled) setLocation({ ...next, timestamp: new Date().toISOString() });
      } catch {
        // Keep the loop alive; the UI already shows the last acknowledged position.
      }
    };

    tick();
    const timer = window.setInterval(tick, 5000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [profile?.isOnline]);

  useEffect(() => {
    if (!socket) return undefined;

    const onOffer = (offer) => {
      if (!offer?.offerId) return;
      toastRef.current.info(`New ride offer · ${formatCurrency(offer.ride.estimatedFare)}`);
      setOffers((current) => (current.some((item) => item.offerId === offer.offerId) ? current : [offer, ...current]));
    };
    const onExpired = (payload) => {
      setOffers((current) => current.filter((offer) => offer.offerId !== payload?.offerId));
    };
    const onRideUpdate = (payload) => {
      if (payload?.ride) {
        setProfile((current) => (current ? { ...current, activeRide: payload.ride } : current));
      }
    };
    const onPayment = () => {
      loadProfile().catch(() => {});
    };

    socket.on('ride_offer', onOffer);
    socket.on('offer_expired', onExpired);
    socket.on('ride_update', onRideUpdate);
    socket.on('payment_update', onPayment);
    return () => {
      socket.off('ride_offer', onOffer);
      socket.off('offer_expired', onExpired);
      socket.off('ride_update', onRideUpdate);
      socket.off('payment_update', onPayment);
    };
  }, [socket, loadProfile]);

  const toggleAvailability = async () => {
    setAvailabilityBusy(true);
    try {
      const response = await driverApi.setAvailability(!profile.isOnline);
      setProfile((current) => ({ ...current, isOnline: response.data.data.isOnline }));
      if (!response.data.data.isOnline) {
        setOffers([]);
        toast.info('You are offline. New offers will not be sent.');
      } else {
        toast.success('You are online and eligible for ride offers.');
        if (navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (position) => {
              positionRef.current = {
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
              };
            },
            () => {},
            { timeout: 4000 },
          );
        }
      }
    } catch (err) {
      toast.error(getErrorMessage(err, 'Unable to change availability.'));
    } finally {
      setAvailabilityBusy(false);
    }
  };

  const sendLocationNow = async () => {
    setLocationBusy(true);
    try {
      const response = await driverApi.sendLocation(positionRef.current.latitude, positionRef.current.longitude);
      setLocation(response.data.data.location);
      toast.success('Simulated position written to Redis.');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Unable to send your location.'));
    } finally {
      setLocationBusy(false);
    }
  };

  const acceptOffer = async (offer) => {
    setOfferBusy(true);
    try {
      const response = await driverApi.acceptOffer(offer.offerId);
      setOffers((current) => current.filter((item) => item.offerId !== offer.offerId));
      setProfile((current) => ({ ...current, activeRide: response.data.data.ride }));
      toast.success('Ride accepted. Navigate to the pickup point.');
    } catch (err) {
      const message = getErrorMessage(err, 'Unable to accept this offer.');
      toast.error(message);
      setOffers((current) => current.filter((item) => item.offerId !== offer.offerId));
      loadProfile().catch(() => {});
    } finally {
      setOfferBusy(false);
    }
  };

  const rejectOffer = async (offer) => {
    setOffers((current) => current.filter((item) => item.offerId !== offer.offerId));
    try {
      await driverApi.rejectOffer(offer.offerId);
      toast.info('Offer declined. It moves to the next driver.');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Unable to decline the offer.'));
    }
  };

  const advanceRide = async () => {
    if (!activeRide) return;
    const action = NEXT_ACTION[activeRide.status];
    if (!action) return;
    setStatusBusy(true);
    try {
      const response = await driverApi.updateStatus(activeRide.rideId, action.status);
      setProfile((current) => ({ ...current, activeRide: response.data.data.ride }));
      if (action.status === 'COMPLETED') {
        toast.success('Trip completed. The rider can now settle the simulated fare.');
        loadProfile().catch(() => {});
      } else {
        toast.success(action.label.replace('Start the trip', 'Trip started'));
      }
    } catch (err) {
      toast.error(getErrorMessage(err, 'Unable to update the ride status.'));
    } finally {
      setStatusBusy(false);
    }
  };

  const markers = useMemo(() => {
    const items = [];
    if (activeRide) {
      items.push(
        { id: 'pickup', latitude: activeRide.pickup.latitude, longitude: activeRide.pickup.longitude, kind: 'pickup', label: `Pickup · ${activeRide.pickup.name}` },
        { id: 'destination', latitude: activeRide.destination.latitude, longitude: activeRide.destination.longitude, kind: 'destination', label: `Destination · ${activeRide.destination.name}` },
      );
    }
    const current = location || positionRef.current;
    if (current) {
      items.push({ id: 'me', latitude: current.latitude, longitude: current.longitude, kind: 'driver', label: 'Your simulated position' });
    }
    return items;
  }, [activeRide, location]);

  if (loading) {
    return (
      <>
        <PageHeader eyebrow="Driver workspace" title="Loading dashboard…" />
        <div className="card card-body"><InlineLoading label="Fetching your driver profile…" /></div>
      </>
    );
  }

  if (error || !profile) {
    return (
      <>
        <PageHeader eyebrow="Driver workspace" title="Driver dashboard" />
        <div className="card">
          <EmptyState
            icon="alert"
            title="We could not load your driver profile"
            text={error || 'Your account may not have a driver profile.'}
            action={<Link to="/login" className="btn btn-secondary">Sign in again</Link>}
          />
        </div>
      </>
    );
  }

  const nextAction = activeRide ? NEXT_ACTION[activeRide.status] : null;
  const firstOffer = offers[0] || null;
  const stats = profile.stats || {};

  return (
    <>
      {firstOffer && profile.isOnline && !activeRide && (
        <OfferOverlay
          offer={firstOffer}
          busy={offerBusy}
          onAccept={() => acceptOffer(firstOffer)}
          onReject={() => rejectOffer(firstOffer)}
        />
      )}

      <PageHeader
        eyebrow="Driver workspace"
        title={`${profile.name.split(' ')[0]}'s dashboard`}
        subtitle="Go online to receive real, distance-ranked ride offers. Accepting is transactional and time-limited."
        actions={(
          <>
            <span className="connection-pill">
              <span className={`dot ${connected ? 'green' : 'amber'}`} />
              {connected ? 'Live connection' : 'Polling mode'}
            </span>
            <Link to="/driver/earnings" className="btn btn-secondary btn-sm">
              <Icon name="wallet" size={15} /> Earnings
            </Link>
          </>
        )}
      />

      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="row-between wrap">
          <div className="availability">
            <button
              type="button"
              className={`switch ${profile.isOnline ? 'on' : ''}`}
              onClick={toggleAvailability}
              disabled={availabilityBusy}
              aria-label={profile.isOnline ? 'Go offline' : 'Go online'}
              aria-pressed={profile.isOnline}
            />
            <div>
              <div className="strong">{profile.isOnline ? 'You are online' : 'You are offline'}</div>
              <div className="small muted">
                {profile.isOnline
                  ? 'Eligible for matching · location pushed every 5 seconds'
                  : 'Go online to start receiving ride offers'}
              </div>
            </div>
          </div>
          <div className="row wrap">
            {profile.vehicle && (
              <span className="badge badge-neutral">
                {profile.vehicle.model} · {profile.vehicle.registrationNo}
              </span>
            )}
            <span className={`badge ${profile.isOnline ? 'badge-green' : 'badge-neutral'}`}>
              <span className="dot" /> {profile.isOnline ? 'Online' : 'Offline'}
            </span>
            <Button variant="secondary" size="sm" onClick={sendLocationNow} loading={locationBusy}>
              <Icon name="pin" size={14} /> Send location
            </Button>
          </div>
        </div>
        <div className="small muted" style={{ marginTop: 10 }}>
          Last acknowledged position:{' '}
          {location
            ? `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)} at ${formatTime(location.timestamp)}`
            : 'none yet — go online or press “Send location”'}
          {' '}· stored in Redis with a 30-second TTL.
        </div>
      </div>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <StatCard label="Today's earnings" value={formatCurrency(stats.todayEarnings)} meta="From SUCCESS payments" icon="wallet" />
        <StatCard label="Total earnings" value={formatCurrency(stats.totalEarnings)} meta="All simulated payments" icon="receipt" />
        <StatCard label="Completed rides" value={stats.completedRides ?? 0} meta={`${stats.totalRides ?? 0} total assignments`} icon="check" />
        <StatCard label="Cancelled rides" value={stats.cancelledRides ?? 0} meta="Not counted as earnings" icon="x" />
      </div>

      <div className="driver-top-grid">
        <div className="stack">
          {activeRide ? (
            <div className="card">
              <div className="card-header">
                <div>
                  <div className="section-title">Active ride #{activeRide.rideId}</div>
                  <div className="tiny muted" style={{ marginTop: 2 }}>
                    Rider: {activeRide.rider?.name || 'Rider'} · {formatKm(activeRide.distanceKm)}
                  </div>
                </div>
                <StatusBadge status={activeRide.status} />
              </div>
              <div className="card-body">
                <div className="ride-route">
                  <div className="route-point">
                    <div className="route-rail"><span className="route-dot pickup" /><span className="route-line" /></div>
                    <div className="route-text">
                      <div className="label">Pickup</div>
                      <div className="value">{activeRide.pickup.name}</div>
                    </div>
                  </div>
                  <div className="route-point">
                    <div className="route-rail"><span className="route-dot destination" /></div>
                    <div className="route-text" style={{ paddingBottom: 0 }}>
                      <div className="label">Destination</div>
                      <div className="value">{activeRide.destination.name}</div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-2" style={{ marginTop: 14 }}>
                  <div className="kv"><span className="k">Rider</span><span className="v">{activeRide.rider?.name}</span></div>
                  <div className="kv"><span className="k">Estimated fare</span><span className="v">{formatCurrency(activeRide.estimatedFare)}</span></div>
                  <div className="kv"><span className="k">Payment</span><span className="v">{activeRide.payment?.status || 'Pending settlement'}</span></div>
                  <div className="kv"><span className="k">Requested</span><span className="v">{formatDateTime(activeRide.timestamps.createdAt)}</span></div>
                </div>

                {nextAction ? (
                  <Button
                    variant={activeRide.status === 'IN_PROGRESS' ? 'green' : 'primary'}
                    size="lg"
                    className="btn-block"
                    style={{ marginTop: 16 }}
                    onClick={advanceRide}
                    loading={statusBusy}
                  >
                    <Icon name={nextAction.icon} size={16} /> {nextAction.label}
                  </Button>
                ) : (
                  <div className="success-box" style={{ marginTop: 16 }}>
                    This trip is {activeRide.status.toLowerCase()}. The rider will settle the simulated fare.
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ marginTop: 10 }}
                      onClick={() => setProfile((current) => ({ ...current, activeRide: null }))}
                    >
                      Dismiss completed trip
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="card">
              <EmptyState
                icon="car"
                title={profile.isOnline ? 'Waiting for your next offer' : 'You are offline'}
                text={profile.isOnline
                  ? 'Stay on this screen. A new offer appears here with a live 15-second countdown.'
                  : 'Switch availability on to join the matching pool for riders in Chandigarh, Mohali and Rajpura.'}
                action={!profile.isOnline && (
                  <Button onClick={toggleAvailability} loading={availabilityBusy}>
                    <Icon name="bolt" size={15} /> Go online
                  </Button>
                )}
              />
            </div>
          )}

          <MapView
            markers={markers}
            route={activeRide ? [
              { latitude: activeRide.pickup.latitude, longitude: activeRide.pickup.longitude },
              { latitude: activeRide.destination.latitude, longitude: activeRide.destination.longitude },
            ] : null}
            height="short"
            legend
            fitMarkers
          />
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-header">
              <div className="section-title">Pending offers</div>
              <span className="badge badge-neutral">{offers.length}</span>
            </div>
            <div className="card-body">
              {offers.length === 0 ? (
                <div className="small muted" style={{ lineHeight: 1.6 }}>
                  {profile.isOnline
                    ? 'No offers right now. The matching worker assigns offers in distance order.'
                    : 'Go online to receive offers.'}
                </div>
              ) : (
                <div className="stack" style={{ gap: 10 }}>
                  {offers.map((offer) => (
                    <div key={offer.offerId} className="panel">
                      <div className="row-between">
                        <div>
                          <div className="strong">#{offer.rideId} · {formatCurrency(offer.ride.estimatedFare)}</div>
                          <div className="tiny muted">{offer.ride.pickup.name} → {offer.ride.destination.name}</div>
                        </div>
                        <span className="badge badge-PENDING"><span className="dot" /> {offer.secondsRemaining}s</span>
                      </div>
                      <div className="row" style={{ marginTop: 9 }}>
                        <Button size="sm" variant="secondary" className="btn-block" onClick={() => rejectOffer(offer)} disabled={offerBusy}>
                          Decline
                        </Button>
                        <Button size="sm" variant="green" className="btn-block" onClick={() => acceptOffer(offer)} loading={offerBusy}>
                          Accept
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header"><div className="section-title">Simulation controls</div></div>
            <div className="card-body stack" style={{ gap: 11 }}>
              <div className="simulation-panel">
                <div className="simulation-title">
                  <Icon name="pin" size={14} /> Simulated GPS
                  <span className="simulation-badge">Demo</span>
                </div>
                <p className="tiny muted" style={{ marginTop: 7, lineHeight: 1.55 }}>
                  A scripted position is written to Redis every 5 seconds and broadcast to the rider
                  over Socket.IO. During a trip the position moves toward the destination.
                </p>
              </div>
              <div className="kv"><span className="k">Offer timeout</span><span className="v">15 seconds</span></div>
              <div className="kv"><span className="k">Location TTL</span><span className="v">30 seconds</span></div>
              <div className="kv"><span className="k">Matching window</span><span className="v">60 seconds</span></div>
              <div className="kv"><span className="k">Vehicle</span><span className="v">{profile.vehicle ? profile.vehicle.model : '—'}</span></div>
              <div className="kv"><span className="k">Member since</span><span className="v">{formatDateTime(profile.memberSince)}</span></div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
