import { useSearchParams } from 'react-router-dom';
import { adminApi } from '../../services/index.js';
import { usePagedList } from '../../hooks/usePagedList.js';
import {
  PageHeader, StatusBadge, EmptyState, InlineLoading, Pagination, Button, Avatar,
} from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import { formatDateTime } from '../../utils/format.js';

const loadDrivers = (params) => adminApi.drivers(params).then((response) => response.data.data);

export default function AdminDriversPage() {
  const [searchParams] = useSearchParams();
  const {
    rows, pagination, page, setPage, filters, updateFilter, loading, error, reload,
  } = usePagedList(loadDrivers, {
    rowsKey: 'drivers',
    initialFilters: { search: searchParams.get('search') || '' },
  });

  const onlineCount = rows.filter((driver) => driver.isOnline).length;

  return (
    <>
      <PageHeader
        eyebrow="Administrator"
        title="Drivers"
        subtitle="Fleet availability, assigned vehicles and live ride workload. Online drivers are eligible for matching immediately."
        actions={(
          <>
            <span className={`badge ${onlineCount > 0 ? 'badge-green' : 'badge-neutral'}`}>
              <span className="dot" /> {onlineCount} online on this page
            </span>
            <Button variant="secondary" onClick={reload} loading={loading}>
              <Icon name="refresh" size={15} /> Refresh
            </Button>
          </>
        )}
      />

      <div className="card">
        <div className="toolbar">
          <input
            className="input toolbar-search"
            placeholder="Search drivers by name or email…"
            value={filters.search || ''}
            onChange={(event) => updateFilter('search', event.target.value)}
            aria-label="Search drivers"
          />
        </div>

        {loading ? (
          <div className="card-body"><InlineLoading label="Loading driver fleet…" /></div>
        ) : error ? (
          <div className="card-body">
            <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>
            <Button variant="secondary" size="sm" onClick={reload}>Try again</Button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon="steering" title="No drivers found" text="Drivers register through the public sign-up flow with a vehicle profile." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Driver</th>
                    <th>Vehicle</th>
                    <th>Availability</th>
                    <th>Active ride</th>
                    <th>Completed</th>
                    <th>Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((driver) => (
                    <tr key={driver.driverId}>
                      <td>
                        <div className="row">
                          <Avatar name={driver.name} size={30} />
                          <div>
                            <div className="cell-main">{driver.name}</div>
                            <div className="cell-sub mono">{driver.email}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        {driver.vehicle ? (
                          <>
                            <div>{driver.vehicle.model}</div>
                            <div className="cell-sub mono">{driver.vehicle.registrationNo}</div>
                          </>
                        ) : (
                          <span className="muted tiny">No vehicle</span>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${driver.isOnline ? 'badge-green' : 'badge-neutral'}`}>
                          <span className="dot" /> {driver.isOnline ? 'Online' : 'Offline'}
                        </span>
                      </td>
                      <td>
                        {driver.activeRideStatus
                          ? <StatusBadge status={driver.activeRideStatus} />
                          : <span className="muted tiny">Idle</span>}
                      </td>
                      <td className="strong">{driver.completedRides}</td>
                      <td className="muted nowrap">{formatDateTime(driver.createdAt)}</td>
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
