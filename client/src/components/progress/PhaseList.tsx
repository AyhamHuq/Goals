import React from 'react';
import { Box, Typography } from '@mui/material';
import { GoalWithProgress } from '../../types';
import { COLORS } from '../../theme/tokens';
import { PhaseInfo, phaseOn } from '../../utils/goalPlan';
import { fmtValue } from '../../utils/frequency';
import { formatShortDate } from '../../utils/dates';
import { unitFor } from '../../utils/units';
import { format, parseISO } from 'date-fns';

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** The parts a reading goal is split into by its turning points, the current one marked. */
export default function PhaseList({ goal, day }: { goal: GoalWithProgress; day: string }) {
  const parts: PhaseInfo[] = [];
  for (let from = goal.start_date; from <= goal.end_date; ) {
    const part = phaseOn(goal, from);
    if (!part) break;
    parts.push(part);
    from = nextDay(part.until);
  }
  const now = phaseOn(goal, day);

  const detail = (part: PhaseInfo, current: boolean) => {
    if (day < part.from_date) return `Starts ${format(parseISO(part.from_date), 'MMMM d')}`;
    if (!current) return `Ended ${formatShortDate(part.until)}`;
    const left = Math.round((part.to - goal.current_value) * part.direction * 10) / 10;
    return left > 0 ? `${fmtValue(left)} ${unitFor(left, goal.unit)} to go` : 'Reached';
  };

  return (
    <Box component="ul" data-tour="goal-parts" aria-label="Parts of this goal" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {parts.map((part) => {
        const current = part.index === now?.index;
        return (
          <Box component="li" key={part.until} aria-current={current ? 'step' : undefined} sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box
              aria-hidden="true"
              sx={{ width: 28, height: 28, flexShrink: 0, borderRadius: '50%', boxSizing: 'border-box', border: `2px solid ${current ? COLORS.ink : COLORS.control}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              {current && <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: COLORS.ink }} />}
            </Box>
            <Box>
              <Typography component="span" sx={{ display: 'block', fontSize: 15, fontWeight: 600, color: current ? COLORS.ink : COLORS.muted }}>
                {part.direction < 0 ? 'Down' : 'Up'} to {part.to} by {formatShortDate(part.until)}
              </Typography>
              <Typography component="span" sx={{ display: 'block', fontSize: 13, color: COLORS.muted }}>
                {detail(part, current)}
              </Typography>
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
