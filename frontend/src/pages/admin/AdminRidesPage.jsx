import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { adminApi } from '../../services/index.js';
import { usePagedList } from '../../hooks/usePagedList.js';
import { useToast } from '../../context/ToastContext.jsx';
import { downloadBlob, responseFilename } from '../../utils/download.js';
import {
  PageHeader, StatusBadge, EmptyState, InlineLoading, Pagination, Button, Modal,
} from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import {
  formatCurrency, formatDateTime, formatKm, formatMinutes, getErrorMessage,
} from '../../utils/format.js';

const loadRides = (params) => adminApi.rides(params).then((response) => response.data.data);

const STATUS_OPTIONS = ['REQUESTED', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];

export default function AdminRidesPage() {
  const [searchParams] = useSearchParams();
  const [selected, setSelected] = useState(null);
  const [exporting, setExporting] = useState(false);
  const toast = useToast();
  const {
    rows, pagination, page, setPage, filters, updateFilter, loading, error, reload,
  } = usePagedList(loadRides, {
    rowsKey: 'rides',
    initialFilters: { search: searchParams.get('search') || '', status: '' },
  });

  const exportCsv = async () => {
    setExporting(true);
    try {
      const response = await adminApi.exportRides(filters);
      downloadBlob(response.data, responseFilename(response, 'govia-rides.csv'));
      toast.success(`Exported ${response.headers['x-export-rows'] || 0} rides.`);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Unable to export rides.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Administrator"
        title="Rides"
        subtitle="Immutable ride records with their lifecycle status, assignment and simulated payment state."
        actions={(
          <>
            <Button variant="secondary" onClick={exportCsv} loading={exporting}>
              <Icon name="download" size={15} /> Export CSV
            </Button>
            <Button variant="secondary" onClick={reload} loading={loading}><Icon name="refresh" size={15} /> Refresh</Button>
          </>
        )}
      />

      <div className="card">
        <div className="toolbar">
          <input
            className="input toolbar-search"
            placeholder="Search by ride ID or rider name…"
            value={filters.search || ''}
            onChange={(event) => updateFilter('search', event.target.value)}
            aria-label="Search rides"
          />
          <select
            className="select"
            value={filters.status || ''}
            onChange={(event) => updateFilter('status', event.target.value)}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>{status.replace('_', ' ')}</option>
            ))}
          </select>
          <span className="badge badge-neutral">{pagination?.total ?? 0} rides</span>
        </div>

        {loading ? (
          <div className="card-body"><InlineLoading label="Loading ride records…" /></div>
        ) : error ? (
          <div className="card-body">
            <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>
            <Button variant="secondary" size="sm" onClick={reload}>Try again</Button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon="route" title="No rides match" text="Try a different status or clear the search field." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Ride</th>
                    <th>Rider</th>
                    <th>Driver</th>
                    <th>Route</th>
                    <th>Status</th>
                    <th>Fare</th>
                    <th>Payment</th>
                    <th>Created</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((ride) => (
                    <tr key={ride.rideId}>
                      <td className="cell-main">#{ride.rideId}</td>
                      <td>{ride.rider?.name || '—'}</td>
                      <td>{ride.driver?.name || <span className="muted tiny">Unassigned</span>}</td>
                      <td>
                        <div>{ride.pickup.name}</div>
                        <div className="cell-sub">→ {ride.destination.name}</div>
                      </td>
                      <td><StatusBadge status={ride.status} /></td>
                      <td className="strong">{formatCurrency(ride.estimatedFare)}</td>
                      <td>{ride.payment ? <StatusBadge status={ride.payment.status} /> : <span className="muted tiny">—</span>}</td>
                      <td className="muted nowrap">{formatDateTime(ride.timestamps.createdAt)}</td>
                      <td>
                        <button type="button" className="table-link" style={{ background: 'none', border: 0, padding: 0 }} onClick={() => setSelected(ride)}>
                          Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination pagination={pagination} onPageChange={setPage} disabled={loading} />
          </>
        )}
      </div>

      <Modal open={Boolean(selected)} title={selected ? `Ride #${selected.rideId}` : ''} onClose={() => setSelected(null)} width={540}>
        {selected && (
          <div className="stack" style={{ gap: 12 }}>
            <div className="row-between">
              <StatusBadge status={selected.status} />
              <span className="strong">{formatCurrency(selected.estimatedFare)}</span>
            </div>
            <div className="ride-route">
              <div className="route-point">
                <div className="route-rail"><span className="route-dot pickup" /><span className="route-line" /></div>
                <div className="route-text">
                  <div className="label">Pickup</div>
                  <div className="value">{selected.pickup.name}</div>
                </div>
              </div>
              <div className="route-point">
                <div className="route-rail"><span className="route-dot destination" /></div>
                <div className="route-text" style={{ paddingBottom: 0 }}>
                  <div className="label">Destination</div>
                  <div className="value">{selected.destination.name}</div>
                </div>
              </div>
            </div>
            <div>
              <div className="kv"><span className="k">Rider</span><span className="v">{selected.rider?.name}</span></div>
              <div className="kv"><span className="k">Driver</span><span className="v">{selected.driver?.name || 'Not assigned'}</span></div>
              <div className="kv"><span className="k">Distance</span><span className="v">{formatKm(selected.distanceKm)}</span></div>
              <div className="kv"><span className="k">Estimated duration</span><span className="v">{formatMinutes(selected.durationMinutes)}</span></div>
              <div className="kv"><span className="k">Payment</span><span className="v">{selected.payment ? `${selected.payment.method || '—'} · ${selected.payment.status}` : 'Not initiated'}</span></div>
              <div className="kv"><span className="k">Requested</span><span className="v">{formatDateTime(selected.timestamps.createdAt)}</span></div>
              <div className="kv"><span className="k">Started</span><span className="v">{formatDateTime(selected.timestamps.startedAt)}</span></div>
              <div className="kv"><span className="k">Completed</span><span className="v">{formatDateTime(selected.timestamps.completedAt)}</span></div>
              {selected.cancellation && (
                <div className="kv"><span className="k">Cancelled</span><span className="v">{formatDateTime(selected.cancellation.at)}</span></div>
              )}
            </div>
            {selected.cancellation?.reason && <div className="error-box">Reason: {selected.cancellation.reason}</div>}
          </div>
        )}
      </Modal>
    </>
  );
}
