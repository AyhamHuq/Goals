import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import AuthScreen from './components/auth/AuthScreen';
import NoProfileScreen from './components/auth/NoProfileScreen';
import Layout from './components/Layout';
import PersonalDashboard from './components/dashboard/PersonalDashboard';
import GroupDashboard from './components/dashboard/GroupDashboard';
import HistoryView from './components/history/HistoryView';
import { useUserContext } from './context/UserContext';
import { CircularProgress, Box } from '@mui/material';
import { isAdminHostname } from './utils/adminHost';

// Admin pages (lazy-loaded, only bundled when accessed)
const AdminAuthGate = lazy(() => import('./components/admin/AdminAuthGate'));
const AdminLayout = lazy(() => import('./components/admin/AdminLayout'));
const AdminOverview = lazy(() => import('./components/admin/AdminOverview'));
const AdminUsers = lazy(() => import('./components/admin/AdminUsers'));
const AdminUserDetail = lazy(() => import('./components/admin/AdminUserDetail'));
const AdminGoalDetail = lazy(() => import('./components/admin/AdminGoalDetail'));
const AdminEngagement = lazy(() => import('./components/admin/AdminEngagement'));
const AdminNotifications = lazy(() => import('./components/admin/AdminNotifications'));
const AdminExport = lazy(() => import('./components/admin/AdminExport'));
const AdminChallenges = lazy(() => import('./components/admin/AdminChallenges'));

// Auth screens pull in the Better Auth client, so keep them out of the main bundle
const ClaimPage = lazy(() => import('./components/auth/ClaimPage'));
const ResetPasswordPage = lazy(() => import('./components/auth/ResetPasswordPage'));

const isAdminSubdomain = isAdminHostname(window.location.hostname);

function AdminApp() {
  return (
    <Suspense fallback={<PageLoader />}>
      <AdminAuthGate>
        <Routes>
          <Route element={<AdminLayout />}>
            <Route path="/" element={<Navigate to="/overview" replace />} />
            <Route path="/overview" element={<AdminOverview />} />
            <Route path="/users" element={<AdminUsers />} />
            <Route path="/users/:id" element={<AdminUserDetail />} />
            <Route path="/goals/:id" element={<AdminGoalDetail />} />
            <Route path="/engagement" element={<AdminEngagement />} />
            <Route path="/notifications" element={<AdminNotifications />} />
            <Route path="/challenges" element={<AdminChallenges />} />
            <Route path="/export" element={<AdminExport />} />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Route>
        </Routes>
      </AdminAuthGate>
    </Suspense>
  );
}

/**
 * What "/" shows depends on who is signed in: the sign-in screen, the "no profile yet"
 * screen (a login that is not attached to a group), or - with a profile - the dashboard.
 */
function Home() {
  const { authLoading, authUser, selectedUser, refreshMe } = useUserContext();
  // e.g. { notice: 'Password updated...' } handed over by the reset-password page
  const location = useLocation() as { state: { notice?: string } | null };
  if (authLoading) return <PageLoader />;
  if (!authUser) {
    return <AuthScreen notice={location.state?.notice} onSuccess={() => void refreshMe()} />;
  }
  if (!selectedUser) return <NoProfileScreen />;
  return <Navigate to="/dashboard" replace />;
}

/** Only for signed-in members; everyone else is sent back to "/" to sign in (or see why not). */
function RequireUser({ children }: { children: React.ReactNode }) {
  const { selectedUser, usersLoading } = useUserContext();
  if (usersLoading) return <PageLoader />;
  if (!selectedUser) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function MainApp() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route
        path="/claim/:token"
        element={
          <Suspense fallback={<PageLoader />}>
            <ClaimPage />
          </Suspense>
        }
      />
      <Route
        path="/reset-password"
        element={
          <Suspense fallback={<PageLoader />}>
            <ResetPasswordPage />
          </Suspense>
        }
      />
      <Route
        element={
          <RequireUser>
            <Layout />
          </RequireUser>
        }
      >
        <Route path="/dashboard" element={<PersonalDashboard />} />
        <Route path="/group" element={<GroupDashboard />} />
        <Route path="/history" element={<HistoryView />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function PageLoader() {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
      <CircularProgress />
    </Box>
  );
}

function App() {
  return isAdminSubdomain ? <AdminApp /> : <MainApp />;
}

export default App;
