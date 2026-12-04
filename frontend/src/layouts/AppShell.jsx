import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import Icon from '../components/Icon.jsx';
import { Avatar } from '../components/ui.jsx';
import { roleHome } from '../utils/format.js';

const NAV = {
  RIDER: [
    { to: '/rider', label: 'Book a ride', icon: 'map', end: true },
    { to: '/rider/active', label: 'Active ride', icon: 'route' },
    { to: '/rider/history', label: 'Ride history', icon: 'history' },
  ],
  DRIVER: [
    { to: '/driver', label: 'Dashboard', icon: 'steering', end: true },
    { to: '/driver/earnings', label: 'Earnings & history', icon: 'wallet' },
  ],
  ADMIN: [
    { to: '/admin', label: 'Overview', icon: 'dashboard', end: true },
    { to: '/admin/users', label: 'Users', icon: 'users' },
    { to: '/admin/drivers', label: 'Drivers', icon: 'steering' },
    { to: '/admin/rides', label: 'Rides', icon: 'route' },
    { to: '/admin/payments', label: 'Payments', icon: 'receipt' },
    { to: '/admin/monitoring', label: 'Monitoring', icon: 'activity' },
    { to: '/admin/lab', label: 'System Design Lab', icon: 'flask' },
  ],
};

const ROLE_LABEL = { RIDER: 'Rider', DRIVER: 'Driver', ADMIN: 'Administrator' };
const ROLE_TAGLINE = { RIDER: 'Book. Track. Arrive.', DRIVER: 'Drive. Earn. Repeat.', ADMIN: 'Operate. Observe. Verify.' };

export default function AppShell() {
  const { user, logout } = useAuth();
  const { status } = useSocket();
  const toast = useToast();
  const navigate = useNavigate();

  const links = NAV[user?.role] || [];
  const statusMeta = {
    connected: { className: 'green', label: 'Live connection' },
    connecting: { className: 'amber', label: 'Connecting…' },
    error: { className: 'red', label: 'Reconnecting' },
    disconnected: { className: '', label: 'Offline' },
  }[status] || { className: '', label: 'Offline' };

  const handleLogout = () => {
    logout();
    toast.info('You have been signed out.');
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className="sidebar">
        <NavLink to={roleHome(user?.role)} className="brand">
          <img src="/favicon.svg" alt="" />
          <span>
            <span className="brand-name">GoVia</span>
            <span className="brand-tag">{ROLE_TAGLINE[user?.role] || 'Your Journey. Your Way.'}</span>
          </span>
        </NavLink>

        <div className="nav-section">
          <div className="nav-label">{ROLE_LABEL[user?.role] || 'Workspace'}</div>
          <nav className="nav-links">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                <Icon name={link.icon} size={17} />
                {link.label}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="sidebar-spacer" />
        <div className="sidebar-card">
          <div className="sidebar-user">
            <Avatar name={user?.name} size={32} />
            <div style={{ minWidth: 0 }}>
              <div className="sidebar-user-name">{user?.name}</div>
              <div className="sidebar-user-role">{user?.role}</div>
            </div>
          </div>
          <button type="button" className="sidebar-logout" onClick={handleLogout}>
            <Icon name="logout" size={14} /> Sign out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <span className="topbar-title">
            {ROLE_LABEL[user?.role]} workspace <span style={{ color: 'var(--line-strong)', margin: '0 7px' }}>/</span> GoVia
          </span>
          <div className="topbar-meta">
            <span className="connection-pill" title="Socket.IO real-time connection">
              <span className={`dot ${statusMeta.className}`} />
              {statusMeta.label}
            </span>
            <span className="badge badge-neutral">{user?.role}</span>
            <Avatar name={user?.name} size={30} />
          </div>
        </header>
        <main className="page" id="main-content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
