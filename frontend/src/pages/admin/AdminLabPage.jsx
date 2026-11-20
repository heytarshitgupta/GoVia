import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../services/index.js';
import {
  PageHeader, Button, InlineLoading, EmptyState,
} from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import { getErrorMessage, formatDateTime } from '../../utils/format.js';

function ResultBlock({ result, error, loading }) {
  if (loading) return <div className="lab-result"><span className="spinner sm light" style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 8 }} /> Running against the live services…</div>;
  if (error) return <div className="error-box" style={{ marginTop: 13 }}>{error}</div>;
  if (!result) return null;
  return (
    <>
      {result.summary && <div className="success-box" style={{ marginTop: 13 }}>{result.summary}</div>}
      <pre className="lab-result">{JSON.stringify(result.payload, null, 2)}</pre>
    </>
  );
}

const DEMOS = [
  {
    key: 'cache',
    number: '01',
    title: 'Cache-aside with Redis',
    icon: 'database',
    description: 'Read a real PostgreSQL aggregate through a dedicated Redis key. The first read is a miss; the second is served from Redis until the TTL expires or the key is invalidated.',
    actions: [
      { key: 'cache-miss', label: 'Read (cache miss)' },
      { key: 'cache-hit', label: 'Read again (hit)' },
      { key: 'cache-invalidate', label: 'Invalidate key', variant: 'secondary' },
    ],
  },
  {
    key: 'race',
    number: '02',
    title: 'Concurrent driver acceptance',
    icon: 'bolt',
    description: 'Two real acceptOffer transactions race for the same online driver. Row locks plus the uq_driver_active_ride constraint must yield exactly one success and one conflict.',
    actions: [{ key: 'race', label: 'Run race test', variant: 'green' }],
  },
  {
    key: 'idempotency',
    number: '03',
    title: 'Idempotent booking',
    icon: 'copy',
    description: 'The same Idempotency-Key is submitted twice through the real booking service. Exactly one ride row should exist and both responses should point to it.',
    actions: [{ key: 'idempotency', label: 'Run booking twice', variant: 'green' }],
  },
  {
    key: 'rollback',
    number: '04',
    title: 'Transaction rollback',
    icon: 'refresh',
    description: 'An INSERT runs inside BEGIN…COMMIT and then an error is injected. The row count before and after must match, proving no partial write survives.',
    actions: [{ key: 'rollback', label: 'Run rollback test', variant: 'green' }],
  },
];

export default function AdminLabPage() {
  const [status, setStatus] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [states, setStates] = useState({});
  const [runningAll, setRunningAll] = useState(false);

  const setDemoState = (key, patch) => setStates((current) => ({
    ...current,
    [key]: { ...(current[key] || {}), ...patch },
  }));

  const loadStatus = useCallback(() => {
    adminApi.labStatus()
      .then((response) => setStatus(response.data.data))
      .catch(() => setStatus(null))
      .finally(() => setStatusLoading(false));
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  const run = async (actionKey) => {
    const stateKey = ['cache-miss', 'cache-hit', 'cache-invalidate'].includes(actionKey) ? 'cache' : actionKey;
    setDemoState(stateKey, { loading: true, error: '', result: states[stateKey]?.result || null, ranAt: states[stateKey]?.ranAt });
    try {
      let response;
      if (actionKey === 'cache-miss') response = await adminApi.labCache(true);
      else if (actionKey === 'cache-hit') response = await adminApi.labCache(false);
      else if (actionKey === 'cache-invalidate') response = await adminApi.labInvalidateCache();
      else if (actionKey === 'race') response = await adminApi.labRace();
      else if (actionKey === 'idempotency') response = await adminApi.labIdempotency();
      else if (actionKey === 'rollback') response = await adminApi.labRollback();

      const payload = response.data.data;
      let summary = response.data.message;
      if (actionKey === 'cache-hit' || actionKey === 'cache-miss') {
        summary = `${response.data.message} · ${payload.durationMs} ms · TTL ${payload.ttlSeconds}s`;
      }
      if (actionKey === 'race') {
        summary = `${payload.successfulAssignments} successful assignment · ${payload.conflicts} conflict · driver holds ${payload.driverActiveRides} active ride`;
      }
      if (actionKey === 'idempotency') {
        summary = `${payload.databaseRowsCreated} row created · same ride returned: ${payload.sameRideReturned ? 'yes' : 'no'}`;
      }
      if (actionKey === 'rollback') {
        summary = `Rolled back: ${payload.rolledBack ? 'yes' : 'no'} · ${payload.rideCountBefore} → ${payload.rideCountAfter} rides`;
      }
      setDemoState(stateKey, { loading: false, error: '', result: { summary, payload }, ranAt: new Date() });
    } catch (error) {
      setDemoState(stateKey, { loading: false, error: getErrorMessage(error, 'The demonstration failed.') });
    }
  };

  const runAll = async () => {
    setRunningAll(true);
    for (const action of ['cache-miss', 'cache-hit', 'race', 'idempotency', 'rollback']) {
      // Sequential on purpose: keeps the evidence readable in the UI.
      // eslint-disable-next-line no-await-in-loop
      await run(action);
    }
    setRunningAll(false);
  };

  return (
    <>
      <PageHeader
        eyebrow="Administrator · System Design Lab"
        title="System Design Lab"
        subtitle="Four examinable scenarios executed against the real PostgreSQL transactions, Redis cache and booking service. Fixtures use isolated lab accounts and are removed after each run."
        actions={(
          <>
            <Button variant="secondary" onClick={loadStatus} loading={statusLoading}>
              <Icon name="refresh" size={15} /> Lab status
            </Button>
            <Button onClick={runAll} loading={runningAll}>
              <Icon name="play" size={15} /> Run all demonstrations
            </Button>
          </>
        )}
      />

      <div className="card card-pad" style={{ marginBottom: 18 }}>
        {statusLoading ? (
          <InlineLoading label="Checking demo mode…" />
        ) : status ? (
          <div className="row-between wrap">
            <div className="row wrap">
              <span className={`badge ${status.demoMode ? 'badge-green' : 'badge-red'}`}>
                <span className="dot" /> {status.demoMode ? 'Demo mode enabled' : 'Demo mode disabled'}
              </span>
              <span className="badge badge-neutral">Cache TTL {status.cacheTtlSeconds}s</span>
              <span className="badge badge-neutral">Offer timeout {status.offerTimeoutSeconds}s</span>
              <span className="badge badge-neutral">Matching window {status.matchingTimeoutSeconds}s</span>
            </div>
            <span className="tiny muted">Operational DB: {status.operationalDatabase}</span>
          </div>
        ) : (
          <div className="error-box">Lab status is unavailable. Confirm the backend is running in demo mode.</div>
        )}
        <p className="tiny muted" style={{ marginTop: 10, lineHeight: 1.6 }}>
          {status?.note || 'Lab endpoints are disabled outside DEMO_MODE and production environments.'}
        </p>
      </div>

      <div className="lab-grid">
        {DEMOS.map((demo) => {
          const state = states[demo.key] || {};
          return (
            <div className="card lab-card" key={demo.key}>
              <div className="card-header">
                <div className="row">
                  <span className="stat-icon"><Icon name={demo.icon} size={16} /></span>
                  <div>
                    <div className="lab-number">DEMO {demo.number}</div>
                    <div className="section-title">{demo.title}</div>
                  </div>
                </div>
                {state.ranAt && <span className="tiny muted">{formatDateTime(state.ranAt)}</span>}
              </div>
              <div className="card-body">
                <p className="small muted" style={{ lineHeight: 1.65 }}>{demo.description}</p>
                <div className="row wrap" style={{ marginTop: 14 }}>
                  {demo.actions.map((action) => (
                    <Button
                      key={action.key}
                      size="sm"
                      variant={action.variant || 'primary'}
                      onClick={() => run(action.key)}
                      loading={state.loading && !runningAll}
                      disabled={runningAll || !status?.demoMode}
                    >
                      {action.label}
                    </Button>
                  ))}
                </div>
                <ResultBlock result={state.result} error={state.error} loading={state.loading && !state.result} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="card-header">
          <div className="section-title">What the examiner should observe</div>
        </div>
        <div className="card-body">
          <div className="grid grid-2">
            <div className="panel">
              <div className="strong small">Race test evidence</div>
              <ul className="small muted" style={{ marginTop: 8, lineHeight: 1.75, paddingLeft: 16, listStyle: 'disc' }}>
                <li>Exactly one attempt returns <code>SUCCESS</code>.</li>
                <li>The other returns <code>CONFLICT</code> with HTTP 409.</li>
                <li><code>driverActiveRides</code> equals 1, not 2.</li>
                <li>Both final rides are visible, but only one is assigned.</li>
              </ul>
            </div>
            <div className="panel">
              <div className="strong small">Idempotency evidence</div>
              <ul className="small muted" style={{ marginTop: 8, lineHeight: 1.75, paddingLeft: 16, listStyle: 'disc' }}>
                <li><code>databaseRowsCreated</code> equals 1 despite two calls.</li>
                <li>Second response has <code>replayed: true</code>.</li>
                <li>Both responses reference the same <code>rideId</code>.</li>
                <li>The unique index is the final guard, not application memory.</li>
              </ul>
            </div>
          </div>
          <div className="grid grid-2" style={{ marginTop: 12 }}>
            <div className="panel">
              <div className="strong small">Cache evidence</div>
              <ul className="small muted" style={{ marginTop: 8, lineHeight: 1.75, paddingLeft: 16, listStyle: 'disc' }}>
                <li>First read: <code>hit: false</code> after a forced refresh.</li>
                <li>Second read: <code>hit: true</code> and lower duration.</li>
                <li><code>ttlSeconds</code> is positive and counts down.</li>
                <li>Invalidating the key forces the next read to PostgreSQL.</li>
              </ul>
            </div>
            <div className="panel">
              <div className="strong small">Rollback evidence</div>
              <ul className="small muted" style={{ marginTop: 8, lineHeight: 1.75, paddingLeft: 16, listStyle: 'disc' }}>
                <li>The failure message is captured, not hidden.</li>
                <li><code>rideCountBefore === rideCountAfter</code>.</li>
                <li>No partial ride row remains after the error.</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      {!status?.demoMode && (
        <div className="card" style={{ marginTop: 18 }}>
          <EmptyState
            icon="flask"
            title="Demo mode is off"
            text="Set DEMO_MODE=true in backend/.env and restart the server to enable lab actions. The routes also refuse to run in production."
          />
        </div>
      )}
    </>
  );
}
