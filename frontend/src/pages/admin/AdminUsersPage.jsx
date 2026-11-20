import { Link } from 'react-router-dom';
import { adminApi } from '../../services/index.js';
import { usePagedList } from '../../hooks/usePagedList.js';
import {
  PageHeader, RoleBadge, EmptyState, InlineLoading, Pagination, Button, Avatar,
} from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import { formatDateTime } from '../../utils/format.js';

const loadUsers = (params) => adminApi.users(params).then((response) => response.data.data);

export default function AdminUsersPage() {
  const {
    rows, pagination, page, setPage, filters, updateFilter, loading, error, reload,
  } = usePagedList(loadUsers, { rowsKey: 'users' });

  return (
    <>
      <PageHeader
        eyebrow="Administrator"
        title="Users"
        subtitle="Every registered account, with role enforcement applied at the API layer. Public registration can only create riders and drivers."
        actions={(
          <>
            <span className="badge badge-neutral">{pagination?.total ?? 0} accounts</span>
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
            placeholder="Search by name or email…"
            value={filters.search || ''}
            onChange={(event) => updateFilter('search', event.target.value)}
            aria-label="Search users"
          />
          <select
            className="select"
            value={filters.role || ''}
            onChange={(event) => updateFilter('role', event.target.value)}
            aria-label="Filter by role"
          >
            <option value="">All roles</option>
            <option value="RIDER">Riders</option>
            <option value="DRIVER">Drivers</option>
            <option value="ADMIN">Administrators</option>
          </select>
        </div>

        {loading ? (
          <div className="card-body"><InlineLoading label="Loading accounts…" /></div>
        ) : error ? (
          <div className="card-body">
            <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>
            <Button variant="secondary" size="sm" onClick={reload}>Try again</Button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon="users" title="No accounts match" text="Adjust the search term or role filter to broaden the result." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>User ID</th>
                    <th>Registered</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((user) => (
                    <tr key={user.userId}>
                      <td>
                        <div className="row">
                          <Avatar name={user.name} size={30} />
                          <span className="cell-main">{user.name}</span>
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 11.5 }}>{user.email}</td>
                      <td><RoleBadge role={user.role} /></td>
                      <td className="mono">#{user.userId}</td>
                      <td className="muted nowrap">{formatDateTime(user.createdAt)}</td>
                      <td>
                        {user.role === 'RIDER' && (
                          <Link className="table-link" to={`/admin/rides?search=${encodeURIComponent(user.email)}`}>Rides</Link>
                        )}
                        {user.role === 'DRIVER' && (
                          <Link className="table-link" to={`/admin/drivers?search=${encodeURIComponent(user.email)}`}>Driver</Link>
                        )}
                        {user.role === 'ADMIN' && <span className="tiny muted">Controlled seed</span>}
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

      <p className="tiny muted" style={{ marginTop: 12 }}>
        Note: role escalation is rejected server-side. Administrator accounts are created only by the
        controlled seed process, never through <code>/auth/register</code>.
      </p>
    </>
  );
}
