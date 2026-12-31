import React, { useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Box } from '@mui/material';
import GoalFormDialog from './goals/GoalFormDialog';
import BigGoalDialog from './bigGoals/BigGoalDialog';
import NotificationSettings from './NotificationSettings';
import NotificationOptIn from './notifications/NotificationOptIn';
import SideNav from './shell/SideNav';
import BottomTabs, { BOTTOM_TABS_HEIGHT } from './shell/BottomTabs';
import ProfileSheet from './shell/ProfileSheet';
import { ShellActions, useIsDesktop } from './shell/shell';
import { useUserContext } from '../context/UserContext';
import { usePeriodContext } from '../context/PeriodContext';
import { usePractice } from '../practice/PracticeContext';
import { COLORS } from '../theme/tokens';

/** Max width of the phone layout's column, so tablets get a comfortable centred page. */
const PHONE_COLUMN = 560;

export default function Layout() {
  const isDesktop = useIsDesktop();
  const { selectedUser } = useUserContext();
  const { periodKey } = usePeriodContext();
  const { on: practising } = usePractice();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [newGoalOpen, setNewGoalOpen] = useState(false);
  const [bigGoalOpen, setBigGoalOpen] = useState(false);
  const navigate = useNavigate();
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const actions = useMemo<ShellActions>(
    () => ({
      openNewGoal: () => setNewGoalOpen(true),
      openProfile: () => setProfileOpen(true),
      openNotifications: () => setNotificationsOpen(true),
    }),
    [],
  );

  // Full-screen goal detail, a big goal's page, the members page and the goal type review have their own back button instead of tabs
  const goalDetailOpen = location.pathname === '/dashboard' && (searchParams.has('goal') || searchParams.has('big'));
  const showTabs = !isDesktop && !goalDetailOpen && !location.pathname.startsWith('/members');

  return (
    <Box sx={{ display: 'flex', minHeight: 'calc(100vh - var(--app-top, 0px))', bgcolor: COLORS.bg }}>
      {isDesktop && <SideNav onOpenNotifications={actions.openNotifications} />}

      <Box
        component="main"
        sx={
          isDesktop
            ? { flex: 1, minWidth: 0, px: 5, pt: 4, pb: 5 }
            : {
                flex: 1,
                minWidth: 0,
                width: '100%',
                maxWidth: PHONE_COLUMN,
                mx: 'auto',
                boxSizing: 'border-box',
                pt: 'calc(20px + env(safe-area-inset-top, 0px))',
                pl: 'max(20px, env(safe-area-inset-left, 0px))',
                pr: 'max(20px, env(safe-area-inset-right, 0px))',
                pb: showTabs ? `calc(${BOTTOM_TABS_HEIGHT + 24}px + env(safe-area-inset-bottom, 0px))` : 4,
              }
        }
      >
        <Outlet context={actions} />
      </Box>

      {showTabs && <BottomTabs />}

      {selectedUser && (
        <>
          <GoalFormDialog
            open={newGoalOpen}
            onClose={() => setNewGoalOpen(false)}
            userId={selectedUser.id}
            periodKey={periodKey}
            onBigGoal={() => {
              setNewGoalOpen(false);
              setBigGoalOpen(true);
            }}
          />
          {bigGoalOpen && (
            <BigGoalDialog
              userId={selectedUser.id}
              onClose={() => setBigGoalOpen(false)}
              onSaved={(id, split) => {
                setBigGoalOpen(false);
                // A split one opens on its smaller goals; one kept in sight just joins Today
                navigate(split ? `/dashboard?big=${id}` : '/dashboard');
              }}
            />
          )}
          <NotificationSettings open={notificationsOpen} onClose={() => setNotificationsOpen(false)} />
          {/* It asks the browser about this phone, and remembers the answer for good */}
          {!practising && <NotificationOptIn />}
          {!isDesktop && (
            <ProfileSheet
              open={profileOpen}
              onClose={() => setProfileOpen(false)}
              onOpenNotifications={actions.openNotifications}
            />
          )}
        </>
      )}
    </Box>
  );
}
