import { useState } from 'react';
import { adminApi } from '../../services/index.js';
import { usePagedList } from '../../hooks/usePagedList.js';
import { useToast } from '../../context/ToastContext.jsx';
import { downloadBlob, responseFilename } from '../../utils/download.js';
import {
  PageHeader, StatusBadge, EmptyState, InlineLoading, Pagination, Button,
} from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import { formatCurrency, formatDateTime, getErrorMessage } from '../../utils/format.js';

const loadPayments = (params) => adminApi.payments(params).then((response) => response.data.data);

export default function AdminPaymentsPage() {
  const [exporting, setExporting] = useState(false);
  const toast = useToast();
  const {
    rows, pagination, page, setPage, filters, updateFilter, loading, error, reload,
  } = usePagedList(loadPayments, { rowsKey: 'payments', initialFilters: { search: '', status: '' } });

  const successful = rows.filter((payment) => payment.status === 'SUCCESS');
  const failed = rows.filter((payment) => payment.status === 'FAILED');
  const pageRevenue = successful.reduce((sum, payment) => sum + payment.amount, 0);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const response = await adminApi.exportPayments(filters);
      downloadBlob(response.data, responseFilename(response, 'govia-payments.csv'));
      toast.success(`Exported ${response.headers['x-export-rows'] || 0} payments.`);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Unable to export payments.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Administrator"
        title="Payments"
        subtitle="Simulated provider records. Callbacks are signed with HMAC-SHA256 and deduplicated with payment_events, so retries cannot double-charge."
        actions={(
          <>
            <Button variant="secondary" onClick={exportCsv} loading={exporting}>
              <Icon name="download" size={15} /> Export CSV
            </Button>
            <Button variant="secondary" onClick={reload} loading={loading}><Icon name="refresh" size={15} /> Refresh</Button>
          </>
        )}
      />

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat-card">
          <div className="stat-label">Records (filtered)</div>
          <div className="stat-value">{pagination?.total ?? 0}</div>
          <div className="stat-meta">Across all pages</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Successful on page</div>
          <div className="stat-value">{successful.length}</div>
          <div className="stat-meta">Status SUCCESS</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Failed on page</div>
          <div className="stat-value">{failed.length}</div>
          <div className="stat-meta">Retryable attempts</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Value on page</div>
          <div className="stat-value">{formatCurrency(pageRevenue)}</div>
          <div className="stat-meta">Sum of SUCCESS rows</div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <input
            className="input toolbar-search"
            placeholder="Search provider reference, rider or ride ID…"
            value={filters.search || ''}
            onChange={(event) => updateFilter('search', event.target.value)}
            aria-label="Search payments"
          />
          <select
            className="select"
            value={filters.status || ''}
            onChange={(event) => updateFilter('status', event.target.value)}
            aria-label="Filter by payment status"
          >
            <option value="">All statuses</option>
            <option value="PENDING">Pending</option>
            <option value="SUCCESS">Success</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        {loading ? (
          <div className="card-body"><InlineLoading label="Loading payment records…" /></div>
        ) : error ? (
          <div className="card-body">
            <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>
            <Button variant="secondary" size="sm" onClick={reload}>Try again</Button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon="receipt" title="No payments match" text="Payments are created after a ride is completed and the rider starts settlement." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Payment</th>
                    <th>Ride</th>
                    <th>Rider</th>
                    <th>Driver</th>
                    <th>Method</th>
                    <th>Amount</th>
                    <th>Attempts</th>
                    <th>Status</th>
                    <th>Provider reference</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((payment) => (
                    <tr key={payment.paymentId}>
                      <td className="cell-main">#{payment.paymentId}</td>
                      <td>#{payment.rideId}</td>
                      <td>{payment.riderName}</td>
                      <td>{payment.driverName || <span className="muted tiny">—</span>}</td>
                      <td><span className="badge badge-neutral">{payment.method}</span></td>
                      <td className="strong">{formatCurrency(payment.amount)}</td>
                      <td>{payment.attemptCount}</td>
                      <td><StatusBadge status={payment.status} /></td>
                      <td className="mono nowrap" style={{ fontSize: 10.5 }}>{payment.providerRef}</td>
                      <td className="muted nowrap">{formatDateTime(payment.updatedAt)}</td>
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
