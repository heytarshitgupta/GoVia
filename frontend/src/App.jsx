import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { roleHome } from './utils/format.js';
import { ProtectedRoute, PublicOnlyRoute } from './routes/ProtectedRoute.jsx';
import AppShell from './layouts/AppShell.jsx';

import LoginPage from './pages/auth/LoginPage.jsx';
import RegisterPage from './pages/auth/RegisterPage.jsx';
import RiderDashboard from './pages/rider/RiderDashboard.jsx';
import ActiveRidePage from './pages/rider/ActiveRidePage.jsx';
import ActiveRideRedirect from './pages/rider/ActiveRideRedirect.jsx';
import RideHistoryPage from './pages/rider/RideHistoryPage.jsx';
import DriverDashboard from './pages/driver/DriverDashboard.jsx';
import DriverEarningsPage from './pages/driver/DriverEarningsPage.jsx';
import AdminOverviewPage from './pages/admin/AdminOverviewPage.jsx';
import AdminUsersPage from './pages/admin/AdminUsersPage.jsx';
import AdminDriversPage from './pages/admin/AdminDriversPage.jsx';
import AdminRidesPage from './pages/admin/AdminRidesPage.jsx';
import AdminPaymentsPage from './pages/admin/AdminPaymentsPage.jsx';
import AdminMonitoringPage from './pages/admin/AdminMonitoringPage.jsx';
import AdminLabPage from './pages/admin/AdminLabPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

function HomeRedirect() {
  const { user, booting } = useAuth();
  if (booting) return <div className="loading-screen"><div className="spinner" /></div>;
  return <Navigate to={user ? roleHome(user.role) : '/login'} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />

      <Route path="/login" element={<PublicOnlyRoute><LoginPage /></PublicOnlyRoute>} />
      <Route path="/register" element={<PublicOnlyRoute><RegisterPage /></PublicOnlyRoute>} />

      <Route
        path="/rider"
        element={(
          <ProtectedRoute roles={['RIDER']}>
            <AppShell />
          </ProtectedRoute>
        )}
      >
        <Route index element={<RiderDashboard />} />
        <Route path="active" element={<ActiveRideRedirect />} />
        <Route path="ride/:rideId" element={<ActiveRidePage />} />
        <Route path="history" element={<RideHistoryPage />} />
      </Route>

      <Route
        path="/driver"
        element={(
          <ProtectedRoute roles={['DRIVER']}>
            <AppShell />
          </ProtectedRoute>
        )}
      >
        <Route index element={<DriverDashboard />} />
        <Route path="earnings" element={<DriverEarningsPage />} />
      </Route>

      <Route
        path="/admin"
        element={(
          <ProtectedRoute roles={['ADMIN']}>
            <AppShell />
          </ProtectedRoute>
        )}
      >
        <Route index element={<AdminOverviewPage />} />
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="drivers" element={<AdminDriversPage />} />
        <Route path="rides" element={<AdminRidesPage />} />
        <Route path="payments" element={<AdminPaymentsPage />} />
        <Route path="monitoring" element={<AdminMonitoringPage />} />
        <Route path="lab" element={<AdminLabPage />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
