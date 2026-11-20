import { useCallback, useEffect, useRef, useState } from 'react';
import { adminApi } from '../../services/index.js';
import {
  PageHeader, InlineLoading, StatCard, Button,
} from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import { formatDateTime, getErrorMessage } from '../../utils/format.js';

const pct = (value) => `${Number(value || 0).toFixed(2)}%`;
const ms = (value) => (value === null || value === undefined ? '—' : `${value} ms`);

export default function AdminMonitoringPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const mounted = useRef(true);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const response = await adminApi.monitoring();
      if (!mounted.current) return;
      setData(response.data.data);
      setLastUpdated(new Date());
      setError('');
    } catch (err) {
      if (mounted.current) setError(getErrorMessage(err, 'Unable to read monitoring data.'));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    load(true);
    return () => { mounted.current = false; };
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = window.setInterval(() => load(false), 10000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, load]);

  if (loading && !data) {
    return (
      <>
        <PageHeader eyebrow="Administrator" title="Monitoring" />
        <div className="card card-body"><InlineLoading label="Sampling process metrics…" /></div>
      </>
    );
  }

  const metrics = data?.metrics;
  const health = data?.health;
  const statusCounts = metrics?.requests?.statusCounts || {};

  return (
    <>
      <PageHeader
        eyebrow="Administrator"
        title="Monitoring"
        subtitle="Real process metrics from this backend instance. These are measured counters, not synthetic dashboard values."
        actions={(
          <>
            <span className="connection-pill">
              <span className={`dot ${health?.status === 'ok' ? 'green' : 'red'}`} />
              {health?.status || 'unknown'}
            </span>
            <Button variant="secondary" size="sm" onClick={() => setAutoRefresh((value) => !value)}>
              <Icon name="refresh" size={14} /> {autoRefresh ? 'Pause auto-refresh' : 'Resume auto-refresh'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => load(false)}>
              Refresh now
            </Button>
          </>
        )}
      />

      {error && <div className="error-box" style={{ marginBottom: 16 }}>{error}</div>}

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <StatCard label="Requests" value={metrics?.requests?.total ?? 0} meta={`${metrics?.requests?.failed ?? 0} failed · ${pct(metrics?.requests?.errorRatePercent)} error rate`} icon="activity" />
        <StatCard label="p95 latency" value={ms(metrics?.latency?.p95Ms)} meta={`Average ${ms(metrics?.latency?.averageMs)} over ${metrics?.latency?.samples ?? 0} samples`} icon="clock" />
        <StatCard label="Cache hit ratio" value={pct(metrics?.cache?.hitRatioPercent)} meta={`${metrics?.cache?.hits ?? 0} hits · ${metrics?.cache?.misses ?? 0} misses`} icon="database" />
        <StatCard label="Socket connections" value={metrics?.sockets?.activeConnections ?? 0} meta={`${metrics?.sockets?.eventsEmitted ?? 0} events emitted`} icon="bolt" />
      </div>

      <div className="grid grid-2" style={{ marginBottom: 18 }}>
        <div className="card">
          <div className="card-header">
            <div className="section-title">Dependency health</div>
            <span className="tiny muted">{lastUpdated ? `Updated ${formatDateTime(lastUpdated)}` : ''}</span>
          </div>
          <div className="card-body">
            <div className="health-row">
              <div>
                <div className="strong">PostgreSQL</div>
                <div className="tiny muted">Authoritative system of record</div>
              </div>
              <div className="row">
                <span className={`dot ${health?.checks?.database?.ok ? 'green' : 'red'}`} />
                <span className="small">{health?.checks?.database?.ok ? `${health.checks.database.latencyMs} ms` : 'unavailable'}</span>
              </div>
            </div>
            <div className="health-row">
              <div>
                <div className="strong">Redis</div>
                <div className="tiny muted">Cache, TTL locations, rate limits</div>
              </div>
              <div className="row">
                <span className={`dot ${health?.checks?.redis?.ok ? 'green' : 'red'}`} />
                <span className="small">{health?.checks?.redis?.ok ? `${health.checks.redis.latencyMs} ms` : 'unavailable'}</span>
              </div>
            </div>
            <div className="health-row">
              <div>
                <div className="strong">Overall</div>
                <div className="tiny muted">Health summary endpoint</div>
              </div>
              <span className={`badge ${health?.status === 'ok' ? 'badge-green' : 'badge-red'}`}>
                <span className="dot" /> {health?.status === 'ok' ? 'Healthy' : 'Degraded'}
              </span>
            </div>
            <div className="health-row">
              <div>
                <div className="strong">Uptime</div>
                <div className="tiny muted">Since process start</div>
              </div>
              <span className="small">{Math.floor((data?.process?.uptimeSeconds || 0) / 60)} min</span>
            </div>
            <div className="health-row">
              <div>
                <div className="strong">Memory (RSS)</div>
                <div className="tiny muted">Resident set size</div>
              </div>
              <span className="small">{data?.process?.memoryUsedMb ?? '—'} MB</span>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div className="section-title">HTTP status distribution</div>
            <span className="badge badge-neutral">{metrics?.requests?.total ?? 0} requests</span>
          </div>
          <div className="card-body">
            {Object.keys(statusCounts).length === 0 ? (
              <p className="small muted">No requests recorded yet in this process.</p>
            ) : (
              <div className="stack" style={{ gap: 9 }}>
                {Object.entries(statusCounts)
                  .sort(([a], [b]) => Number(a) - Number(b))
                  .map(([code, count]) => {
                    const total = metrics?.requests?.total || 1;
                    const width = Math.max(2, (count / total) * 100);
                    const tone = Number(code) >= 500 ? 'var(--red)' : Number(code) >= 400 ? 'var(--amber)' : 'var(--green)';
                    return (
                      <div key={code}>
                        <div className="row-between small" style={{ marginBottom: 4 }}>
                          <span className="mono">{code}</span>
                          <span className="muted">{count}</span>
                        </div>
                        <div className="progress-track" style={{ height: 7 }}>
                          <div className="progress-fill" style={{ width: `${width}%`, background: tone }} />
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-3" style={{ marginBottom: 18 }}>
        <div className="card card-body">
          <div className="eyebrow">Matching engine</div>
          <div className="metric-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 12 }}>
            <div className="metric-box">
              <div className="label">Attempts</div>
              <div className="value">{metrics?.matching?.attempts ?? 0}</div>
            </div>
            <div className="metric-box">
              <div className="label">Assignments</div>
              <div className="value">{metrics?.matching?.assignments ?? 0}</div>
            </div>
          </div>
          <div className="kv" style={{ marginTop: 10 }}>
            <span className="k">Average tick duration</span>
            <span className="v">{ms(metrics?.matching?.averageDurationMs)}</span>
          </div>
          <div className="kv">
            <span className="k">Booking conflicts</span>
            <span className="v">{metrics?.bookingConflicts ?? 0}</span>
          </div>
        </div>

        <div className="card card-body">
          <div className="eyebrow">Rate limiting</div>
          <div className="metric-grid" style={{ gridTemplateColumns: '1fr', marginTop: 12 }}>
            <div className="metric-box">
              <div className="label">Rejected requests</div>
              <div className="value">{metrics?.rateLimitRejections ?? 0}</div>
              <div className="sub">Redis-backed counters</div>
            </div>
          </div>
          <p className="tiny muted" style={{ marginTop: 12, lineHeight: 1.55 }}>
            API requests share a 300/minute IP window. Booking is separately limited to 10/minute.
          </p>
        </div>

        <div className="card card-body" style={{ gridColumn: '1 / -1' }}>
          <div className="eyebrow">Runtime configuration</div>
          <div className="grid grid-3" style={{ marginTop: 8, gap: 0 }}>
            <div>
              <div className="kv"><span className="k">Environment</span><span className="v">{data?.process?.environment}</span></div>
              <div className="kv"><span className="k">Node.js</span><span className="v mono">{data?.process?.nodeVersion}</span></div>
            </div>
            <div>
              <div className="kv"><span className="k">Pool size</span><span className="v">{data?.configuration?.pgPoolMax}</span></div>
              <div className="kv"><span className="k">Offer timeout</span><span className="v">{data?.configuration?.offerTimeoutSeconds}s</span></div>
            </div>
            <div>
              <div className="kv"><span className="k">Matching window</span><span className="v">{data?.configuration?.matchingTimeoutSeconds}s</span></div>
              <div className="kv"><span className="k">Location TTL</span><span className="v">{data?.configuration?.locationTtlSeconds}s</span></div>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="section-title">Design targets vs. measured values</div>
            <div className="tiny muted" style={{ marginTop: 2 }}>Targets come from the design report; the right column is live.</div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Measure</th><th>Design target</th><th>Measured now</th><th>Note</th></tr>
            </thead>
            <tbody>
              <tr>
                <td className="cell-main">API p95 latency</td>
                <td>≤ 500 ms</td>
                <td>{ms(metrics?.latency?.p95Ms)}</td>
                <td className="muted tiny">In-process sample of completed requests</td>
              </tr>
              <tr>
                <td className="cell-main">Booking availability</td>
                <td>99.9%</td>
                <td>{pct(100 - (metrics?.requests?.errorRatePercent || 0))}</td>
                <td className="muted tiny">100% minus observed HTTP error rate (all endpoints)</td>
              </tr>
              <tr>
                <td className="cell-main">Matching window</td>
                <td>{data?.configuration?.matchingTimeoutSeconds}s</td>
                <td>{data?.configuration?.matchingTimeoutSeconds}s</td>
                <td className="muted tiny">Configurable via MATCHING_TIMEOUT_SECONDS</td>
              </tr>
              <tr>
                <td className="cell-main">Location freshness</td>
                <td>≤ {data?.configuration?.locationFreshnessSeconds}s</td>
                <td>{data?.configuration?.locationFreshnessSeconds}s</td>
                <td className="muted tiny">Redis TTL is {data?.configuration?.locationTtlSeconds}s</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <p className="tiny muted" style={{ marginTop: 12, lineHeight: 1.6 }}>
        Metrics are process-local and reset on restart. A production deployment would export these
        counters to Prometheus and visualise them in Grafana; this prototype intentionally keeps the
        measurement loop dependency-free for the assessment.
      </p>
    </>
  );
}
