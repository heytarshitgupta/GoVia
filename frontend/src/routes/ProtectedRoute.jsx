import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { roleHome } from '../utils/format.js';

function BootScreen() {
  return (
    <div className="loading-screen">
      <div style={{ textAlign: 'center' }}>
        <img src="/favicon.svg" alt="GoVia" width="42" height="42" style={{ borderRadius: 12, marginBottom: 14 }} />
        <div className="muted small">Preparing your workspace…</div>
      </div>
    </div>
  );
}

export function ProtectedRoute({ roles, children }) {
  const { user, booting } = useAuth();
  const location = useLocation();

  if (booting) return <BootScreen />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={roleHome(user.role)} replace />;
  return children;
}

export function PublicOnlyRoute({ children }) {
  const { user, booting } = useAuth();
  if (booting) return <BootScreen />;
  if (user) return <Navigate to={roleHome(user.role)} replace />;
  return children;
}
