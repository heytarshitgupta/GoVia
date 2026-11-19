import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { riderApi } from '../../services/index.js';
import {
  PageHeader, StatusBadge, EmptyState, InlineLoading, Pagination, StatCard,
} from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import {
  formatCurrency, formatDateTime, formatKm, getErrorMessage,
} from '../../utils/format.js';

const FILTERS = [
  { value: '', label: 'All rides' },
  { value: 'REQUESTED', label: 'Searching' },
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export default function RideHistoryPage() {
  const [rides, setRides] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    riderApi.history({ page, limit: 10, ...(status ? { status } : {}) })
      .then((response) => {
        setRides(response.data.data.rides);
        setPagination(response.data.data.pagination);
      })
      .catch((err) => setError(getErrorMessage(err, 'Unable to load your ride history.')))
      .finally(() => setLoading(false));
  }, [page, status]);

  useEffect(() => { load(); }, [load]);

  const completed = rides.filter((ride) => ride.status === 'COMPLETED');
  const completedSpend = completed.reduce((sum, ride) => sum + (ride.payment?.status === 'SUCCESS' ? ride.payment.amount : 0), 0);
  const totalDistance = rides.reduce((sum, ride) => sum + Number(ride.distanceKm || 0), 0);

  return (
    <>
      <PageHeader
        eyebrow="Rider workspace"
        title="Ride history"
        subtitle="Every GoVia ride stored for your account, newest first. Open a ride to view its route, timeline and simulated payment."
        actions={<Link to="/rider" className="btn"><Icon name="map" size={15} /> Book a ride</Link>}
      />

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <StatCard label="Total records" value={pagination?.total ?? rides.length} meta="Matching this filter" icon="route" />
        <StatCard label="Completed (page)" value={completed.length} meta="On the current page" icon="check" />
        <StatCard label="Paid on page" value={formatCurrency(completedSpend)} meta="From simulated SUCCESS payments" icon="wallet" />
        <StatCard label="Distance (page)" value={formatKm(totalDistance)} meta="Straight-line estimate" icon="pin" />
      </div>

      <div className="card">
        <div className="toolbar">
          <div className="pill-tabs" role="group" aria-label="Filter rides by status">
            {FILTERS.map((filter) => (
              <button
                key={filter.value || 'all'}
                type="button"
                className={status === filter.value ? 'active' : ''}
                onClick={() => { setStatus(filter.value); setPage(1); }}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="card-body"><InlineLoading label="Loading ride records…" /></div>
        ) : error ? (
          <div className="card-body">
            <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={load}>Try again</button>
          </div>
        ) : rides.length === 0 ? (
          <EmptyState
            icon="history"
            title="No rides in this view"
            text="Book your first ride or switch the status filter to see older records."
            action={<Link to="/rider" className="btn btn-secondary">Book a ride</Link>}
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Ride</th>
                    <th>Route</th>
                    <th>Driver</th>
                    <th>Requested</th>
                    <th>Distance</th>
                    <th>Fare</th>
                    <th>Status</th>
                    <th>Payment</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rides.map((ride) => (
                    <tr key={ride.rideId}>
                      <td className="cell-main">#{ride.rideId}</td>
                      <td>
                        <div>{ride.pickup.name}</div>
                        <div className="cell-sub">→ {ride.destination.name}</div>
                      </td>
                      <td>{ride.driver?.name || <span className="muted">—</span>}</td>
                      <td className="muted nowrap">{formatDateTime(ride.timestamps.createdAt)}</td>
                      <td>{formatKm(ride.distanceKm)}</td>
                      <td className="strong">{formatCurrency(ride.estimatedFare)}</td>
                      <td><StatusBadge status={ride.status} /></td>
                      <td>{ride.payment ? <StatusBadge status={ride.payment.status} /> : <span className="muted tiny">Not initiated</span>}</td>
                      <td><Link className="table-link" to={`/rider/ride/${ride.rideId}`}>Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination pagination={pagination} onPageChange={setPage} disabled={loading} />
          </>
        )}
      </div>
    </>
  );
}
