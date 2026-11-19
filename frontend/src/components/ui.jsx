import Icon from './Icon.jsx';
import { initials, statusLabel } from '../utils/format.js';

export function Button({
  children, variant = 'primary', size = 'md', loading = false, disabled, className = '', type = 'button', ...rest
}) {
  const classes = [
    'btn',
    variant !== 'primary' ? `btn-${variant}` : '',
    size !== 'md' ? `btn-${size}` : '',
    className,
  ].filter(Boolean).join(' ');

  return (
    <button type={type} className={classes} disabled={disabled || loading} {...rest}>
      {loading && <span className="spinner sm light" />}
      {children}
    </button>
  );
}

export function InputField({ label, error, hint, id, className = '', ...rest }) {
  const inputId = id || rest.name || label?.toLowerCase().replace(/\s+/g, '-');
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={inputId}>{label}</label>}
      <input id={inputId} className="input" aria-invalid={Boolean(error)} {...rest} />
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}

export function SelectField({ label, error, hint, id, children, className = '', ...rest }) {
  const selectId = id || rest.name || label?.toLowerCase().replace(/\s+/g, '-');
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={selectId}>{label}</label>}
      <select id={selectId} className="select" aria-invalid={Boolean(error)} {...rest}>
        {children}
      </select>
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}

export function StatusBadge({ status }) {
  return (
    <span className={`badge badge-${status || 'neutral'}`}>
      <span className="dot" />
      {statusLabel(status)}
    </span>
  );
}

export function Spinner({ small, light }) {
  return <span className={`spinner ${small ? 'sm' : ''} ${light ? 'light' : ''}`} />;
}

export function InlineLoading({ label = 'Loading…' }) {
  return (
    <div className="loading-inline">
      <Spinner small />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ icon = 'pin', title, text, action }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon name={icon} size={20} /></div>
      <div className="empty-title">{title}</div>
      {text && <p className="empty-text">{text}</p>}
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}

export function StatCard({ label, value, meta, icon = 'activity' }) {
  return (
    <div className="stat-card">
      <div className="row-between">
        <span className="stat-label">{label}</span>
        <span className="stat-icon"><Icon name={icon} size={15} /></span>
      </div>
      <div className="stat-value">{value}</div>
      {meta && <div className="stat-meta">{meta}</div>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }) {
  return (
    <header className="page-head">
      <div>
        {eyebrow && <div className="eyebrow" style={{ marginBottom: 7 }}>{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-head-actions">{actions}</div>}
    </header>
  );
}

export function Modal({ open, title, children, footer, onClose, width = 470 }) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => {
      if (event.target === event.currentTarget && onClose) onClose();
    }}>
      <div className="modal" style={{ maxWidth: width }}>
        <div className="modal-head">
          <div className="row-between">
            <h3 className="modal-title">{title}</h3>
            {onClose && (
              <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close dialog">
                <Icon name="x" size={16} />
              </button>
            )}
          </div>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', tone = 'danger', onConfirm, onCancel, loading }) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      footer={(
        <>
          <Button variant="secondary" onClick={onCancel} disabled={loading}>Keep it</Button>
          <Button variant={tone} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </>
      )}
    >
      <p>{message}</p>
    </Modal>
  );
}

export function Pagination({ pagination, onPageChange, disabled = false }) {
  if (!pagination) return null;
  const { page, totalPages, total, limit } = pagination;
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  return (
    <div className="pagination">
      <span className="pagination-info">
        Showing {from}–{to} of {total}
      </span>
      <div className="pagination-buttons">
        <Button variant="secondary" size="sm" disabled={disabled || page <= 1} onClick={() => onPageChange(page - 1)}>
          <Icon name="back" size={14} /> Previous
        </Button>
        <span className="badge badge-neutral" style={{ alignSelf: 'center' }}>Page {page} / {totalPages}</span>
        <Button variant="secondary" size="sm" disabled={disabled || page >= totalPages} onClick={() => onPageChange(page + 1)}>
          Next <Icon name="arrow" size={14} />
        </Button>
      </div>
    </div>
  );
}

export function Avatar({ name, size = 38 }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.34 }}>{initials(name)}</span>
  );
}

export function RoleBadge({ role }) {
  return <span className={`badge ${role === 'ADMIN' ? 'badge-dark' : role === 'DRIVER' ? 'badge-blue' : 'badge-green'}`}>{role}</span>;
}
