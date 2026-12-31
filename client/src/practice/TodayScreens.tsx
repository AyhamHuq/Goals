import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Box } from '@mui/material';
import NewMonth from '../components/dashboard/NewMonth';
import WelcomeBack from '../components/dashboard/WelcomeBack';
import { useShell } from '../components/shell/shell';
import { useUserContext } from '../context/UserContext';
import { usePersonalDashboard } from '../hooks/useDashboard';
import { useHistoryDetail } from '../hooks/useHistory';
import { isCarryable, localToday } from '../utils/goalMonth';
import { isMonthGoal } from '../utils/goalPlan';
import { isActive } from '../utils/goalStatus';
import { inNewMonthWindow, previousPeriodKey } from '../utils/newMonth';

/*
 * The two screens that can come before Today, on pages of their own. The real ones depend on the
 * date and on having been away (hooks/useTodayScreens.ts), and the tour shows both on any day.
 * App.tsx has these pages only while practice is on.
 */

const TODAY = '/dashboard';

/** New month as it is in the first week. After that it is dated the 1st. */
export function PracticeNewMonth() {
  const navigate = useNavigate();
  const { openNewGoal } = useShell();
  const { selectedUser } = useUserContext();
  const today = localToday();
  const periodKey = today.slice(0, 7);
  const lastMonth = useHistoryDetail(selectedUser?.id, previousPeriodKey(periodKey));
  if (!selectedUser || !lastMonth.data) return null;

  // Also the ones carried over already: the tour can come back to this page
  const goals = lastMonth.data.goals.filter((g) => isActive(g) && isCarryable(g));
  const toToday = () => navigate(TODAY);
  return (
    // With room under it on a phone, to scroll its button clear of the tour's card
    <Box sx={{ pb: { xs: 20, md: 0 } }}>
      <NewMonth
        userId={selectedUser.id}
        groupId={selectedUser.group_id}
        periodKey={periodKey}
        day={inNewMonthWindow(today) ? today : `${periodKey}-01`}
        lastMonthGoals={goals}
        candidates={goals}
        onAddGoal={openNewGoal}
        onDismiss={toToday}
        onDone={toToday}
      />
    </Box>
  );
}

export function PracticeWelcomeBack() {
  const navigate = useNavigate();
  const { selectedUser } = useUserContext();
  const today = localToday();
  const { data } = usePersonalDashboard(selectedUser?.id, today.slice(0, 7), today);
  if (!selectedUser || !data) return null;

  // A goal carried over a minute ago has no quiet days behind it
  const goals = data.goals.filter((g) => !isMonthGoal(g));
  return <WelcomeBack name={selectedUser.display_name} data={{ ...data, goals }} day={today} onDismiss={() => navigate(TODAY)} />;
}
