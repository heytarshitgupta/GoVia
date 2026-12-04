import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { roleHome } from './utils/format.js';
import { useDocumentTitle, titleForPath } from './hooks/useDocumentTitle.js';
import { ProtectedRoute, PublicOnlyRoute } from './routes/ProtectedRoute.jsx';
import AppShell from './layouts/AppShell.jsx';

const LoginPage = lazy(() => import('./pages/auth/LoginPage.jsx'));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage.jsx'));
const RiderDashboard = lazy(() => import('./pages/rider/RiderDashboard.jsx'));
const ActiveRidePage = lazy(() => import('./pages/rider/ActiveRidePage.jsx'));
const ActiveRideRedirect = lazy(() => import('./pages/rider/ActiveRideRedirect.jsx'));
const RideHistoryPage = lazy(() => import('./pages/rider/RideHistoryPage.jsx'));
const DriverDashboard = lazy(() => import('./pages/driver/DriverDashboard.jsx'));
const DriverEarningsPage = lazy(() => import('./pages/driver/DriverEarningsPage.jsx'));
const AdminOverviewPage = lazy(() => import('./pages/admin/AdminOverviewPage.jsx'));
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage.jsx'));
const AdminDriversPage = lazy(() => import('./pages/admin/AdminDriversPage.jsx'));
const AdminRidesPage = lazy(() => import('./pages/admin/AdminRidesPage.jsx'));
const AdminPaymentsPage = lazy(() => import('./pages/admin/AdminPaymentsPage.jsx'));
const AdminMonitoringPage = lazy(() => import('./pages/admin/AdminMonitoringPage.jsx'));
const AdminLabPage = lazy(() => import('./pages/admin/AdminLabPage.jsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.jsx'));

function HomeRedirect() {
  const { user, booting } = useAuth();
  if (booting) return <div className="loading-screen"><div className="spinner" /></div>;
  return <Navigate to={user ? roleHome(user.role) : '/login'} replace />;
}

function RouteTitle() {
  const { pathname } = useLocation();
  useDocumentTitle(titleForPath(pathname));
  return null;
}

export default function App() {
  return (
    <>
      <RouteTitle />
      <Suspense fallback={<div className="loading-screen"><div className="spinner" /></div>}>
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
      </Suspense>
    </>
  );
}
