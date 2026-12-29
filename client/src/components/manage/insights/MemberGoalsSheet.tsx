import React from 'react';
import { Alert, Box, CircularProgress, Typography } from '@mui/material';
import { format } from 'date-fns';
import { usePersonalDashboard } from '../../../hooks/useDashboard';
import { goalFigures, paceColor } from '../../../utils/pace';
import { monthShareText } from '../../../utils/goalMonth';
import { COLORS, EYEBROW_SX } from '../../../theme/tokens';
import BottomSheet from '../../shared/BottomSheet';
import { PaceBar } from '../../shared/ui';

/** A member's goals this month, read-only (from "View" in Insights). */
export default function MemberGoalsSheet({
  userId,
  name,
  onClose,
}: {
  userId: string | null;
  name: string;
  onClose: () => void;
}) {
  const periodKey = format(new Date(), 'yyyy-MM');
  const today = format(new Date(), 'yyyy-MM-dd');
  const dashboard = usePersonalDashboard(userId ?? undefined, periodKey);
  const goals = (dashboard.data?.goals ?? []).filter((g) => g.status === 'active');

  return (
    <BottomSheet open={userId !== null} onClose={onClose} ariaLabel={`${name}'s goals`}>
      <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box>
          <Typography component="span" sx={EYEBROW_SX}>
            {format(new Date(), 'MMMM')}
          </Typography>
          <Typography component="h2" sx={{ fontSize: 20, fontWeight: 600 }}>
            {name}&apos;s goals
          </Typography>
        </Box>
        {dashboard.isLoading && <CircularProgress size={24} sx={{ alignSelf: 'center' }} />}
        {dashboard.isError && <Alert severity="error">Could not load their goals.</Alert>}
        {dashboard.isSuccess && goals.length === 0 && (
          <Typography sx={{ color: COLORS.muted, fontSize: 14 }}>No goals this month yet.</Typography>
        )}
        {goals.map((goal) => {
          const m = goalFigures(goal);
          const color = paceColor(goal, today);
          const share = monthShareText(goal, today);
          return (
            <Box key={goal.id} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5, alignItems: 'baseline' }}>
                <Typography sx={{ fontSize: 15, fontWeight: 600 }}>{goal.title}</Typography>
                <Typography sx={{ fontSize: 13, color: COLORS.muted, whiteSpace: 'nowrap' }}>
                  {Math.round(m.current * 10) / 10} / {m.target} {m.unit}
                </Typography>
              </Box>
              <PaceBar pct={goal.percentage} color={color} />
              {share && <Typography sx={{ fontSize: 12, color: COLORS.muted }}>{share}</Typography>}
            </Box>
          );
        })}
      </Box>
    </BottomSheet>
  );
}
