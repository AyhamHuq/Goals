import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { GoalWithProgress } from '../../types';
import { COLORS } from '../../theme/tokens';
import { monthProgress, monthShare } from '../../utils/goalPlan';
import { goalMonths } from '../../utils/goalMonth';
import { paceColor } from '../../utils/pace';
import { EditIcon } from '../shell/icons';

interface MonthByMonthProps {
  goal: GoalWithProgress;
  entries: { value: number | string; logged_for: string; created_at?: string }[];
  /** The day on screen, YYYY-MM-DD */
  day: string;
  /** The day is ahead of today */
  future?: boolean;
  /** An amount or reading of the goal, in the unit on screen */
  show: (value: number) => string;
  /** As `show`, for a planned amount (rounded) */
  showPlanned: (value: number) => string;
  unit: string;
  /** Opens the schedule, for the goal's owner */
  onSchedule?: () => void;
}

/** For a goal over several months: what was done of what was planned in each. */
export default function MonthByMonth({ goal, entries, day, future, show, showPlanned, unit, onSchedule }: MonthByMonthProps) {
  const isMeasurement = goal.goal_type === 'measurement';
  const months = goalMonths(goal);
  const sorted = [...entries]
    .filter((e) => e.logged_for.slice(0, 10) <= day)
    .sort((a, b) => a.logged_for.localeCompare(b.logged_for) || (a.created_at ?? '').localeCompare(b.created_at ?? ''));

  // Where the goal stood after each month; entries dated outside the goal count in its first or last
  let next = 0;
  let standing = isMeasurement ? (goal.start_value ?? goal.current_value) : 0;
  const rows = months.map((month, i) => {
    const before = standing;
    for (; next < sorted.length && (i === months.length - 1 || sorted[next].logged_for.slice(0, 7) <= month); next++) {
      standing = isMeasurement ? Number(sorted[next].value) : standing + Number(sorted[next].value);
    }
    const coming = month > day.slice(0, 7);
    const planned = monthShare(goal, month)?.planned ?? null;
    const progress = coming ? null : monthProgress(goal, month, before, standing, day);
    return { month, coming, planned, progress };
  });

  const planText = (planned: number) => (isMeasurement ? `plan ${show(planned)} ${unit}` : `${showPlanned(planned)} ${unit}`);

  return (
    <Box component="section" aria-label="Month by month" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Typography component="h3" sx={{ fontSize: 14, fontWeight: 600 }}>
          Month by month
        </Typography>
        {onSchedule && (
          <Button variant="text" onClick={onSchedule} startIcon={<EditIcon size={16} />} sx={{ minHeight: 44, my: -1, mr: -1 }}>
            Schedule
          </Button>
        )}
      </Box>
      {/* A goal can run five years: scroll rather than push the entries off the screen */}
      <Box component="ul" tabIndex={months.length > 8 ? 0 : undefined} sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.25, maxHeight: 248, overflowY: 'auto' }}>
        {rows.map(({ month, coming, planned, progress }) => {
          const pct = progress?.percentage ?? 0;
          const past = month < day.slice(0, 7);
          // A month still running is judged by the goal's pace, not by how much of the month is left
          const color = !past ? paceColor(goal, day, { future }) : pct >= 100 ? COLORS.pace.on : pct >= 50 ? COLORS.pace.close : COLORS.pace.behind;
          const date = parseISO(`${month}-01`);
          let text = planned === null ? '' : planText(planned);
          if (!coming && progress && planned !== null) {
            text = isMeasurement ? `${show(progress.done)}, ${planText(planned)}` : `${show(progress.done)} of ${showPlanned(planned)}`;
          }
          return (
            <Box component="li" key={month} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, fontSize: 14 }}>
              <Box component="span" sx={{ width: 76, flexShrink: 0, fontWeight: 600 }}>
                {format(date, months.length <= 12 ? 'MMMM' : 'MMM yyyy')}
              </Box>
              <Box component="span" aria-hidden="true" sx={{ flex: 1, height: 6, borderRadius: 3, bgcolor: COLORS.track, overflow: 'hidden' }}>
                <Box component="span" sx={{ display: 'block', width: `${Math.min(100, pct)}%`, height: '100%', bgcolor: color }} />
              </Box>
              <Box component="span" sx={{ minWidth: 88, textAlign: 'right', color: COLORS.muted, whiteSpace: 'nowrap' }}>
                {text}
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
