import React from 'react';
import { Box, ButtonBase, Card, Typography } from '@mui/material';
import { GoalWithProgress } from '../../types';
import { COLORS, EYEBROW_SX, FONTS } from '../../theme/tokens';
import { fmtValue, getMonthlyLabel } from '../../utils/frequency';
import { goalFigures, paceColor, paceDeltaText, paceTickPct, todayLoggedText } from '../../utils/pace';
import { Figure, PaceBar } from '../shared/ui';
import QuickLogButton from '../progress/QuickLogButton';

interface GoalCardProps {
  goal: GoalWithProgress & { id: string };
  /** Opens the goal's detail (full screen on phones, the side panel on desktop). */
  onOpen: (goalId: string) => void;
  readOnly?: boolean;
  /** Whether the selected day is today (changes "today" wording). */
  isToday?: boolean;
  /** Highlighted as the goal shown in the desktop detail panel. */
  selected?: boolean;
  variant?: 'mobile' | 'desktop';
}

/** "182" and "/ 300 pages" (or "/ ~900 min" for daily and weekly goals). */
function valueParts(goal: GoalWithProgress): { value: string; target: string } {
  if (goal.goal_type === 'measurement') {
    return { value: fmtValue(goal.current_value), target: `/ ${fmtValue(goal.target_value)} ${goal.unit}` };
  }
  const m = goalFigures(goal);
  return {
    value: fmtValue(Math.round(m.current * 10) / 10),
    target: `/ ${m.isApprox ? '~' : ''}${fmtValue(m.monthlyTarget)} ${m.unit}`,
  };
}

export default function GoalCard({
  goal,
  onOpen,
  readOnly = false,
  isToday = true,
  selected = false,
  variant = 'mobile',
}: GoalCardProps) {
  const desktop = variant === 'desktop';
  const color = paceColor(goal);
  const tick = paceTickPct(goal);
  const delta = paceDeltaText(goal, { short: desktop });
  const title = goal.title || getMonthlyLabel(goal);
  const { value, target } = valueParts(goal);

  const heading = (
    <ButtonBase
      aria-pressed={desktop ? selected : undefined}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(goal.id);
      }}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: '2px',
        textAlign: 'left',
        minWidth: 0,
        borderRadius: '8px',
        fontFamily: FONTS.body,
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
      }}
    >
      {goal.category && (
        <Box component="span" sx={EYEBROW_SX}>
          {goal.category.name}
        </Box>
      )}
      <Box component="span" sx={{ fontSize: desktop ? 15 : 16, fontWeight: 600, lineHeight: 1.3, color: COLORS.ink }}>
        {title}
      </Box>
    </ButtonBase>
  );

  const figure = (
    <Box component="span" sx={{ textAlign: 'right', flexShrink: 0, whiteSpace: 'nowrap' }}>
      <Figure size={desktop ? 20 : 22}>{value}</Figure>
      <Box component="span" sx={{ fontSize: 13, color: COLORS.muted, fontWeight: 500, ml: 0.5 }}>
        {target}
      </Box>
    </Box>
  );

  return (
    <Card
      onClick={() => onOpen(goal.id)}
      sx={{
        cursor: 'pointer',
        p: desktop ? '14px 16px' : 2,
        border: selected ? `2px solid ${COLORS.ink}` : undefined,
        display: 'flex',
        flexDirection: 'column',
        gap: desktop ? 1.25 : 1.5,
        '&:hover': { borderColor: selected ? COLORS.ink : COLORS.control },
      }}
    >
      {desktop ? (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
            {heading}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75 }}>
              {figure}
              {!readOnly && <QuickLogButton goal={goal} compact />}
            </Box>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75 }}>
            <Box sx={{ flex: 1 }}>
              <PaceBar pct={goal.percentage} color={color} tickPct={tick} />
            </Box>
            {delta && (
              <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, color, minWidth: 128, textAlign: 'right', whiteSpace: 'nowrap' }}>
                {delta}
              </Typography>
            )}
          </Box>
        </>
      ) : (
        <>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5 }}>
            {heading}
            {figure}
          </Box>
          <PaceBar pct={goal.percentage} color={color} tickPct={tick} />
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
              {delta && (
                <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, color }}>
                  {delta}
                </Typography>
              )}
              <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                {todayLoggedText(goal, isToday)}
              </Typography>
            </Box>
            {!readOnly && <QuickLogButton goal={goal} />}
          </Box>
        </>
      )}
    </Card>
  );
}
