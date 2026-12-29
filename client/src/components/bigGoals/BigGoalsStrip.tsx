import React, { useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { CARD_SX, COLORS, FONTS, SECTION_LABEL_SX } from '../../theme/tokens';
import { ChevronRightIcon, EyeIcon, FlagIcon } from '../shell/icons';
import { useBigGoals } from '../../hooks/useBigGoals';
import { formatLongDate, formatShortDate } from '../../utils/dates';
import type { BigGoal } from '../../types';

/** "By May 31 · 2 smaller goals", "Its smaller goals have ended", "Keeping it in sight", "Achieved February 10". */
function about(goal: BigGoal, today: string): string {
  if (goal.achieved_on) return `Achieved ${formatLongDate(goal.achieved_on)}`;
  if (goal.goal_count === 0) return 'Keeping it in sight';
  const count = `${goal.goal_count} smaller ${goal.goal_count === 1 ? 'goal' : 'goals'}`;
  if (goal.goals_end_on && goal.goals_end_on < today) return `${goal.goal_count === 1 ? 'Its smaller goal has' : 'Its smaller goals have'} ended`;
  return goal.target_date ? `By ${formatShortDate(goal.target_date)} · ${count}` : count;
}

const ROW_SX = {
  width: '100%',
  minHeight: 56,
  display: 'flex',
  alignItems: 'center',
  gap: 1.5,
  px: 2,
  py: 1.25,
  textAlign: 'left',
  fontFamily: FONTS.body,
  color: COLORS.ink,
  '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: -2 },
} as const;

/**
 * My big goals on Today. One achieved before today moves under "Achieved", so it stays reachable.
 * Nothing at all without any.
 */
export default function BigGoalsStrip({ userId }: { userId: string | undefined }) {
  const { data = [] } = useBigGoals(userId);
  const [, setSearchParams] = useSearchParams();
  const [showAchieved, setShowAchieved] = useState(false);
  if (data.length === 0) return null;

  const today = format(new Date(), 'yyyy-MM-dd');
  const earlier = data.filter((g) => g.achieved_on !== null && g.achieved_on < today);
  const current = data.filter((g) => !earlier.includes(g));
  const shown = showAchieved ? [...current, ...earlier] : current;

  return (
    <Box component="section" aria-label="Big goals" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
      <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
        Big goals
      </Typography>
      <Box component="ul" sx={{ ...CARD_SX, listStyle: 'none', m: 0, p: 0, overflow: 'hidden', '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
        {shown.map((goal) => (
          <li key={goal.id}>
            <ButtonBase onClick={() => setSearchParams({ big: goal.id })} sx={ROW_SX}>
              <Box component="span" sx={{ display: 'flex', color: COLORS.muted }}>
                {goal.goal_count === 0 ? <EyeIcon size={18} /> : <FlagIcon size={18} />}
              </Box>
              <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <Box component="span" sx={{ fontSize: 15, fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {goal.title}
                </Box>
                <Box component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
                  {about(goal, today)}
                </Box>
              </Box>
              <ChevronRightIcon size={18} />
            </ButtonBase>
          </li>
        ))}
        {earlier.length > 0 && (
          <li>
            <ButtonBase
              aria-expanded={showAchieved}
              onClick={() => setShowAchieved((v) => !v)}
              sx={{ ...ROW_SX, minHeight: 44, fontSize: 13, fontWeight: 600, color: COLORS.muted }}
            >
              {showAchieved ? 'Hide achieved' : `Achieved (${earlier.length})`}
            </ButtonBase>
          </li>
        )}
      </Box>
    </Box>
  );
}
