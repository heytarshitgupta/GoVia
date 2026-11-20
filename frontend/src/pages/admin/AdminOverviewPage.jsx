import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi } from '../../services/index.js';
import {
  PageHeader, StatCard, InlineLoading, Button,
} from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import { formatCurrency, formatDateTime, getErrorMessage } from '../../utils/format.js';

const STATUS_ORDER = ['REQUESTED', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];

export default function AdminOverviewPage() {
  const [dashboard, setDashboard] = useState(null);
  const [monitoring, setMonitoring] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = async (withSpinner = true) => {
    if (withSpinner) setLoading(true);
    else setRefreshing(true);
    setError('');
    try {
      const [dashboardResponse, monitoringResponse] = await Promise.all([
        adminApi.dashboard(),
        adminApi.monitoring(),
      ]);
      setDashboard(dashboardResponse.data.data);
      setMonitoring(monitoringResponse.data.data);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load the operational overview.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, []);

  if (loading) {
    return (
      <>
        <PageHeader eyebrow="Administrator" title="Operations overview" />
        <div className="card card-body"><InlineLoading label="Reading live counts from PostgreSQL…" /></div>
      </>
    );
  }

  if (error || !dashboard) {
    return (
      <>
        <PageHeader eyebrow="Administrator" title="Operations overview" />
        <div className="card card-body">
          <div className="error-box" style={{ marginBottom: 12 }}>{error || 'Overview unavailable.'}</div>
          <Button variant="secondary" onClick={() => load()}>Try again</Button>
        </div>
      </>
    );
  }

  const counts = dashboard.counts;
  const statusCounts = Object.fromEntries(dashboard.ridesByStatus.map((row) => [row.status, row.count]));
  const maxStatus = Math.max(1, ...Object.values(statusCounts));
  const revenueMax = Math.max(1, ...dashboard.revenueByDay.map((row) => row.revenue));
  const health = monitoring?.health;

  return (
    <>
      <PageHeader
        eyebrow="Administrator"
        title="Operations overview"
        subtitle="Live counts and revenue from PostgreSQL, with a 20-second Redis cache-aside layer on the dashboard aggregate."
        actions={(
          <>
            <Button variant="secondary" onClick={() => load(false)} loading={refreshing}>
              <Icon name="refresh" size={15} /> Refresh
            </Button>
            <Link to="/admin/monitoring" className="btn btn-secondary">
              <Icon name="activity" size={15} /> Monitoring
            </Link>
          </>
        )}
      />

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <StatCard label="Total riders" value={counts.totalRiders} meta="Registered rider accounts" icon="users" />
        <StatCard label="Drivers" value={counts.totalDrivers} meta={`${counts.onlineDrivers} currently online`} icon="steering" />
        <StatCard label="Active rides" value={counts.activeRides} meta={`${counts.completedRides} completed · ${counts.cancelledRides} cancelled`} icon="route" />
        <StatCard label="Simulated revenue" value={formatCurrency(counts.totalRevenue)} meta={`${counts.successfulPayments} successful payments`} icon="wallet" />
      </div>

      <div className="grid grid-2" style={{ marginBottom: 18 }}>
        <div className="card">
          <div className="card-header">
            <div>
              <div className="section-title">Rides by status</div>
              <div className="tiny muted" style={{ marginTop: 2 }}>{counts.totalRides} total ride records</div>
            </div>
            <span className="badge badge-neutral">{dashboard.cache?.hit ? 'Cache hit' : 'Cache miss'}</span>
          </div>
          <div className="card-body">
            <div className="chart" style={{ height: 190 }}>
              {STATUS_ORDER.map((status) => {
                const value = statusCounts[status] || 0;
                return (
                  <div key={status} className="chart-col">
                    <div className="chart-value">{value}</div>
                    <div
                      className={`chart-bar ${status === 'COMPLETED' ? 'green' : ''}`}
                      style={{ height: `${Math.max(3, (value / maxStatus) * 100)}%` }}
                      title={`${status}: ${value}`}
                    />
                    <div className="chart-label">{status.replace('_', ' ').toLowerCase()}</div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="card-footer row-between">
            <span className="tiny muted">Snapshot generated {formatDateTime(dashboard.generatedAt)}</span>
            <Link className="table-link small" to="/admin/rides">Inspect rides <Icon name="arrow" size={13} /></Link>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <div className="section-title">Revenue · last 7 days</div>
              <div className="tiny muted" style={{ marginTop: 2 }}>Successful simulated payments per day</div>
            </div>
          </div>
          <div className="card-body">
            {dashboard.revenueByDay.length === 0 ? (
              <div className="empty-state" style={{ padding: '36px 10px' }}>
                <div className="empty-title">No settled payments in this window</div>
                <p className="empty-text">Complete a ride and settle the simulated fare to populate this chart.</p>
              </div>
            ) : (
              <div className="chart" style={{ height: 190 }}>
                {dashboard.revenueByDay.map((row) => (
                  <div key={row.day} className="chart-col">
                    <div className="chart-value">{formatCurrency(row.revenue)}</div>
                    <div
                      className="chart-bar green"
                      style={{ height: `${Math.max(4, (row.revenue / revenueMax) * 100)}%` }}
                      title={`${row.day}: ${formatCurrency(row.revenue)}`}
                    />
                    <div className="chart-label">{row.day.slice(5)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="card-footer row-between">
            <span className="tiny muted">All amounts in INR · simulated provider</span>
            <Link className="table-link small" to="/admin/payments">Payments <Icon name="arrow" size={13} /></Link>
          </div>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="card-header">
            <div className="section-title">System health</div>
            <span className={`badge ${health?.status === 'ok' ? 'badge-green' : 'badge-red'}`}>
              <span className="dot" /> {health?.status === 'ok' ? 'Healthy' : 'Degraded'}
            </span>
          </div>
          <div className="card-body">
            <div className="health-row">
              <span>PostgreSQL</span>
              <span className="row small">
                <span className={`dot ${health?.checks?.database?.ok ? 'green' : 'red'}`} />
                {health?.checks?.database?.ok ? `${health.checks.database.latencyMs} ms` : 'unavailable'}
              </span>
            </div>
            <div className="health-row">
              <span>Redis</span>
              <span className="row small">
                <span className={`dot ${health?.checks?.redis?.ok ? 'green' : 'red'}`} />
                {health?.checks?.redis?.ok ? `${health.checks.redis.latencyMs} ms` : 'unavailable'}
              </span>
            </div>
            <div className="health-row">
              <span>Uptime</span>
              <span className="small">{Math.floor((monitoring?.process?.uptimeSeconds || 0) / 60)} min</span>
            </div>
            <div className="health-row">
              <span>Memory (RSS)</span>
              <span className="small">{monitoring?.process?.memoryUsedMb ?? '—'} MB</span>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header"><div className="section-title">Platform configuration</div></div>
          <div className="card-body">
            <div className="kv"><span className="k">Offer timeout</span><span className="v">{monitoring?.configuration?.offerTimeoutSeconds}s</span></div>
            <div className="kv"><span className="k">Matching window</span><span className="v">{monitoring?.configuration?.matchingTimeoutSeconds}s</span></div>
            <div className="kv"><span className="k">Location TTL</span><span className="v">{monitoring?.configuration?.locationTtlSeconds}s</span></div>
            <div className="kv"><span className="k">Freshness threshold</span><span className="v">{monitoring?.configuration?.locationFreshnessSeconds}s</span></div>
            <div className="kv"><span className="k">Demo mode</span><span className="v">{monitoring?.demoMode ? 'enabled' : 'disabled'}</span></div>
          </div>
        </div>

        <div className="card" style={{ gridColumn: '1 / -1' }}>
          <div className="card-header"><div className="section-title">Assessment tools</div></div>
          <div className="card-body">
            <div className="row-between wrap">
              <p className="small muted" style={{ lineHeight: 1.6, maxWidth: 620 }}>
                Run the examined concurrency, cache and idempotency scenarios against the real
                services with isolated fixture accounts.
              </p>
              <div className="row wrap">
                <Link className="btn btn-secondary" to="/admin/lab">
                  <Icon name="flask" size={15} /> Open System Design Lab
                </Link>
                <Link className="btn btn-ghost" to="/admin/monitoring">
                  <Icon name="activity" size={15} /> Detailed metrics
                </Link>
                <Link className="btn btn-ghost" to="/admin/users">
                  <Icon name="users" size={15} /> Manage users
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
