import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import AuthScreen from './components/auth/AuthScreen';
import OnboardingScreen from './components/groups/OnboardingScreen';
import PendingApprovalScreen from './components/groups/PendingApprovalScreen';
import Layout from './components/Layout';
import TodayRoute from './components/bigGoals/TodayRoute';
import GroupDashboard from './components/dashboard/GroupDashboard';
import HistoryView from './components/history/HistoryView';
import ManagePage from './components/manage/ManagePage';
import GoalTypeReviewPage from './components/goalTypes/GoalTypeReviewPage';
import { useUserContext } from './context/UserContext';
import { usePractice } from './practice/PracticeContext';
import { PracticeNewMonth, PracticeWelcomeBack } from './practice/TodayScreens';
import { CircularProgress, Box } from '@mui/material';
import { recallInviteCode } from './utils/pendingInvite';

// Auth screens pull in the Better Auth client, so keep them out of the main bundle
const ClaimPage = lazy(() => import('./components/auth/ClaimPage'));
const JoinPage = lazy(() => import('./components/groups/JoinPage'));
const ResetPasswordPage = lazy(() => import('./components/auth/ResetPasswordPage'));

// Its page and chapters; the menus load it before going there (tour/useOpenTour.ts)
const TourPage = lazy(() => import('./components/tour/TourPage'));

/**
 * What "/" shows depends on who is signed in: the sign-in screen, onboarding (a login that is
 * not in a group: create one or join one), the waiting screen (join request sent), or - with a
 * profile - the dashboard.
 */
function Home() {
  const { authLoading, authUser, selectedUser, pendingRequest, refreshMe } = useUserContext();
  // e.g. { notice: 'Password updated...' } handed over by the reset-password page
  const location = useLocation() as { search: string; state: { notice?: string } | null };
  if (authLoading) return <PageLoader />;
  if (!authUser) {
    return <AuthScreen notice={location.state?.notice} onSuccess={refreshMe} />;
  }
  // Keep the query string: a notification opens "/?log=<goalId>&amount=<n>", which Today reads
  if (selectedUser) return <Navigate to={{ pathname: '/dashboard', search: location.search }} replace />;
  if (pendingRequest) return <PendingApprovalScreen />;
  // An invite link opened earlier in this tab (before signing in) pre-fills the join step
  return <OnboardingScreen initialCode={recallInviteCode() ?? undefined} />;
}

/** Only for signed-in members; everyone else is sent back to "/" to sign in (or see why not). */
function RequireUser({ children }: { children: React.ReactNode }) {
  const { selectedUser, usersLoading } = useUserContext();
  if (usersLoading) return <PageLoader />;
  if (!selectedUser) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function App() {
  const { on: practising } = usePractice();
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
        path="/join/:code"
        element={
          <Suspense fallback={<PageLoader />}>
            <JoinPage />
          </Suspense>
        }
      />
      {/* Works in every auth state: the emailed link is opened signed out, often on another device */}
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
        <Route path="/dashboard" element={<TodayRoute />} />
        {practising && <Route path="/dashboard/new-month" element={<PracticeNewMonth />} />}
        {practising && <Route path="/dashboard/welcome-back" element={<PracticeWelcomeBack />} />}
        <Route path="/group" element={<GroupDashboard />} />
        <Route path="/history" element={<HistoryView />} />
        <Route
          path="/tour"
          element={
            <Suspense fallback={<PageLoader />}>
              <TourPage />
            </Suspense>
          }
        />
        <Route path="/members" element={<ManagePage />} />
        <Route path="/members/:section" element={<ManagePage />} />
        <Route path="/members/types/:kind/:id" element={<GoalTypeReviewPage />} />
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

export default App;
