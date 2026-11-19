import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { driverApi } from '../../services/index.js';
import {
  PageHeader, StatusBadge, EmptyState, InlineLoading, Pagination, StatCard, Button,
} from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import {
  formatCurrency, formatDateTime, formatKm, formatMinutes, getErrorMessage,
} from '../../utils/format.js';

export default function DriverEarningsPage() {
  const [earnings, setEarnings] = useState(null);
  const [rides, setRides] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [ridesLoading, setRidesLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSummary = useCallback(() => {
    setLoading(true);
    setError('');
    driverApi.earnings()
      .then((response) => setEarnings(response.data.data))
      .catch((err) => setError(getErrorMessage(err, 'Unable to load your earnings.')))
      .finally(() => setLoading(false));
  }, []);

  const loadRides = useCallback(() => {
    setRidesLoading(true);
    driverApi.history({ page, limit: 10 })
      .then((response) => {
        setRides(response.data.data.rides);
        setPagination(response.data.data.pagination);
      })
      .catch(() => {})
      .finally(() => setRidesLoading(false));
  }, [page]);

  useEffect(() => { loadSummary(); }, [loadSummary]);
  useEffect(() => { loadRides(); }, [loadRides]);

  const refresh = () => { loadSummary(); loadRides(); };

  return (
    <>
      <PageHeader
        eyebrow="Driver workspace"
        title="Earnings & history"
        subtitle="Earnings only count simulated payments marked SUCCESS in PostgreSQL. Cancelled rides and unpaid trips are excluded."
        actions={(
          <>
            <Button variant="secondary" onClick={refresh} loading={loading}>
              <Icon name="refresh" size={15} /> Refresh
            </Button>
            <Link to="/driver" className="btn btn-secondary">
              <Icon name="steering" size={15} /> Dashboard
            </Link>
          </>
        )}
      />

      {error && <div className="error-box" style={{ marginBottom: 16 }}>{error}</div>}

      {loading && !earnings ? (
        <div className="card card-body"><InlineLoading label="Aggregating payments…" /></div>
      ) : (
        <>
          <div className="stat-grid" style={{ marginBottom: 18 }}>
            <StatCard label="Total earnings" value={formatCurrency(earnings?.totalEarnings)} meta="SUCCESS payments only" icon="wallet" />
            <StatCard label="Today" value={formatCurrency(earnings?.todayEarnings)} meta="Completed since midnight" icon="clock" />
            <StatCard label="Completed trips" value={earnings?.completedRides ?? 0} meta={`${earnings?.totalRides ?? 0} assignments`} icon="check" />
            <StatCard label="Cancelled" value={earnings?.cancelledRides ?? 0} meta="Excluded from earnings" icon="x" />
          </div>

          <div className="card" style={{ marginBottom: 18 }}>
            <div className="card-header">
              <div>
                <div className="section-title">Recent settled trips</div>
                <div className="tiny muted" style={{ marginTop: 2 }}>Latest eight completed rides from the backend aggregate.</div>
              </div>
            </div>
            {!earnings?.recentCompletedRides?.length ? (
              <EmptyState icon="wallet" title="No settled trips yet" text="Complete a ride and let the rider finish the simulated payment." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Ride</th>
                      <th>Rider</th>
                      <th>Route</th>
                      <th>Completed</th>
                      <th>Distance</th>
                      <th>Fare</th>
                      <th>Payment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earnings.recentCompletedRides.map((ride) => (
                      <tr key={ride.rideId}>
                        <td className="cell-main">#{ride.rideId}</td>
                        <td>{ride.rider?.name || '—'}</td>
                        <td>
                          <div>{ride.pickup.name}</div>
                          <div className="cell-sub">→ {ride.destination.name}</div>
                        </td>
                        <td className="muted nowrap">{formatDateTime(ride.timestamps.completedAt || ride.timestamps.updatedAt)}</td>
                        <td>{formatKm(ride.distanceKm)}</td>
                        <td className="strong">{formatCurrency(ride.estimatedFare)}</td>
                        <td>{ride.payment ? <StatusBadge status={ride.payment.status} /> : <span className="muted tiny">Unpaid</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <div className="section-title">All assigned rides</div>
              <span className="badge badge-neutral">{pagination?.total ?? 0} records</span>
            </div>
            {ridesLoading ? (
              <div className="card-body"><InlineLoading label="Loading ride history…" /></div>
            ) : rides.length === 0 ? (
              <EmptyState icon="history" title="No rides assigned yet" text="Go online on the dashboard to receive your first offer." />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Ride</th>
                        <th>Rider</th>
                        <th>Route</th>
                        <th>Requested</th>
                        <th>Duration</th>
                        <th>Fare</th>
                        <th>Status</th>
                        <th>Payment</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rides.map((ride) => (
                        <tr key={ride.rideId}>
                          <td className="cell-main">#{ride.rideId}</td>
                          <td>{ride.rider?.name || '—'}</td>
                          <td>
                            <div>{ride.pickup.name}</div>
                            <div className="cell-sub">→ {ride.destination.name}</div>
                          </td>
                          <td className="muted nowrap">{formatDateTime(ride.timestamps.createdAt)}</td>
                          <td>{formatMinutes(ride.durationMinutes)}</td>
                          <td className="strong">{formatCurrency(ride.estimatedFare)}</td>
                          <td><StatusBadge status={ride.status} /></td>
                          <td>{ride.payment ? <StatusBadge status={ride.payment.status} /> : <span className="muted tiny">—</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination pagination={pagination} onPageChange={setPage} disabled={ridesLoading} />
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
