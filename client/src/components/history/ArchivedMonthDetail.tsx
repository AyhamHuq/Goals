import React from 'react';
import { Alert, Box, Button, Skeleton, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { GoalWithProgress } from '../../types';
import { useCopyFromPrevious } from '../../hooks/useGoals';
import { monthBounds, useMonthSummary } from '../../hooks/useMonthSummary';
import { usePeriodContext } from '../../context/PeriodContext';
import { fmtPlanned, fmtValue, getMonthlyLabel } from '../../utils/frequency';
import { monthGrid } from '../../utils/week';
import { goalFigures, shownAmount } from '../../utils/pace';
import { formatLongDate, periodKeyToLabel } from '../../utils/dates';
import { monthShare } from '../../utils/goalPlan';
import { isCarryable, localToday, monthPercentage } from '../../utils/goalMonth';
import { COLORS, SECTION_LABEL_SX } from '../../theme/tokens';
import { Figure } from '../shared/ui';

function resultColor(pct: number): string {
  if (pct >= 100) return COLORS.pace.on;
  if (pct >= 50) return COLORS.pace.close;
  return COLORS.pace.behind;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** A longer goal is shown with the month's amount and share, never "done": it may well go on. */
function resultText(goal: GoalWithProgress): string {
  if (goal.month) {
    const { done, percentage } = goal.month;
    const amount =
      goal.goal_type === 'measurement'
        ? `${fmtValue(done)} ${goal.unit}`
        : `${fmtValue(round1(shownAmount(goal, done)))} ${goalFigures(goal).unit}`;
    return percentage === null ? amount : `${amount} · ${Math.min(Math.round(percentage), 100)}%`;
  }
  const pct = Math.round(goal.percentage);
  const done = pct >= 100 ? 'done' : `${pct}%`;
  if (goal.goal_type === 'measurement') return `${fmtValue(goal.current_value)} ${goal.unit} · ${done}`;
  const m = goalFigures(goal);
  return `${fmtValue(round1(m.current))} ${m.unit} · ${done}`;
}

/** Under a longer goal: what the month asked of it, and how long it runs. */
function shareLine(goal: GoalWithProgress, periodKey: string): string | null {
  const share = goal.month && monthShare(goal, periodKey);
  if (!goal.month || !share) return null;
  const month = format(parseISO(`${periodKey}-01`), 'MMMM');
  const planned =
    goal.goal_type === 'measurement'
      ? fmtValue(round1(goal.month.planned))
      : fmtPlanned(shownAmount(goal, goal.month.planned));
  let asked = `Nothing was planned for ${month}.`;
  if (goal.month.percentage !== null) {
    asked =
      goal.goal_type === 'measurement'
        ? `The plan was ${planned} by ${formatLongDate(share.to)}.`
        : `${month}'s share was ${planned}.`;
  }
  const runs = goal.end_date < localToday() ? 'Ended' : 'Runs to';
  return `${asked} ${runs} ${formatLongDate(goal.end_date)}.`;
}

/** The month's calendar with closed-out days filled in. */
function ClosedOutCalendar({ periodKey, closed, large }: { periodKey: string; closed: string[]; large?: boolean }) {
  const closedSet = new Set(closed);
  const cells = monthGrid(periodKey);
  const { days } = monthBounds(periodKey);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Box aria-hidden="true" sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: large ? 0.75 : 0.5, fontSize: large ? 11 : 10, fontWeight: 600, color: COLORS.muted, textAlign: 'center' }}>
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </Box>
      <Box
        role="img"
        aria-label={`${format(parseISO(`${periodKey}-01`), 'MMMM')}: ${closed.length} of ${days} days closed out`}
        sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: large ? 0.75 : 0.5 }}
      >
        {cells.map((date, i) => {
          const isClosed = !!date && closedSet.has(date);
          return (
            <Box
              key={date ?? `pad-${i}`}
              sx={{
                height: large ? 34 : 26,
                borderRadius: large ? '9px' : '7px',
                bgcolor: !date ? 'transparent' : isClosed ? COLORS.pace.on : COLORS.track,
                color: isClosed ? '#FFFFFF' : COLORS.muted,
                fontSize: large ? 12 : 11,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {date ? Number(date.slice(8, 10)) : ''}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

interface ArchivedMonthDetailProps {
  periodKey: string;
  userId: string;
  /** desktop: wider calendar and results side by side */
  variant?: 'mobile' | 'desktop';
}

/** A finished month: how it went, which days were closed out, and each goal's final result. */
export default function ArchivedMonthDetail({ periodKey, userId, variant = 'mobile' }: ArchivedMonthDetailProps) {
  const summary = useMonthSummary(userId, periodKey);
  const copyFromPrevious = useCopyFromPrevious();
  const { isCurrentPeriod } = usePeriodContext();
  const currentMonth = format(new Date(), 'yyyy-MM');
  const offerCopy = periodKey !== currentMonth && isCurrentPeriod;
  // Only one-month goals are copied; longer ones are already running
  const carryable = summary.goals.filter(isCarryable);
  const carryOn = offerCopy && summary.goals.some((g) => !isCarryable(g) && g.end_date >= localToday());
  const copyWhat =
    carryable.length === 1
      ? (carryable[0].category?.name ?? carryable[0].title ?? 'goal')
      : `${carryable.length} monthly goals`;
  const desktop = variant === 'desktop';
  const monthName = format(parseISO(`${periodKey}-01`), 'MMMM');

  if (summary.detail.isError) {
    return <Alert severity="error">Could not load {periodKeyToLabel(periodKey)}.</Alert>;
  }

  const results = (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: desktop ? 1.75 : 1.25, flex: desktop ? '1 1 260px' : undefined }}>
      {desktop && (
        <Typography component="h3" sx={SECTION_LABEL_SX}>
          Final results
        </Typography>
      )}
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: desktop ? 1.75 : 1.25 }}>
        {summary.goals.map((g) => {
          const pct = monthPercentage(g);
          const color = pct === null ? COLORS.muted : resultColor(pct);
          const line = shareLine(g, periodKey);
          return (
            <Box component="li" key={g.id} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, fontSize: desktop ? 14 : 13 }}>
                <Box component="span" sx={{ fontWeight: 600 }}>
                  {g.category ? `${g.category.name} · ` : ''}
                  {g.title || getMonthlyLabel(g)}
                </Box>
                <Box component="span" sx={{ color, fontWeight: 600, whiteSpace: 'nowrap' }}>
                  {resultText(g)}
                </Box>
              </Box>
              <Box sx={{ height: 6, borderRadius: 3, bgcolor: COLORS.track, overflow: 'hidden' }}>
                <Box sx={{ width: `${Math.min(100, pct ?? 0)}%`, height: '100%', bgcolor: color }} />
              </Box>
              {line && (
                <Box component="span" sx={{ fontSize: desktop ? 13 : 12, color: COLORS.muted }}>
                  {line}
                </Box>
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );

  return (
    <Box
      component="article"
      data-tour="month-detail"
      aria-label={periodKeyToLabel(periodKey)}
      sx={{
        bgcolor: COLORS.surface,
        border: `1px solid ${COLORS.border}`,
        borderRadius: desktop ? '22px' : '20px',
        p: desktop ? 3 : 2,
        display: 'flex',
        flexDirection: 'column',
        gap: desktop ? 3 : 1.75,
      }}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, flex: 1, minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: desktop ? 24 : 18, fontWeight: 600 }}>
            {monthName}
          </Typography>
          <Typography component="span" sx={{ fontSize: desktop ? 14 : 13, color: COLORS.muted }}>
            {summary.loading
              ? 'Loading…'
              : `${summary.completed} of ${summary.total} goals completed · ${summary.closedDays.length} of ${summary.days} days closed out`}
          </Typography>
        </Box>
        {!summary.loading && <Figure size={desktop ? 40 : 28} sx={{ lineHeight: 1 }}>{summary.avg}%</Figure>}
      </Box>

      {summary.loading ? (
        <Skeleton variant="rounded" height={160} />
      ) : summary.goals.length === 0 ? (
        <Typography sx={{ color: COLORS.muted }}>No goals that month.</Typography>
      ) : desktop ? (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          <Box sx={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography component="h3" sx={SECTION_LABEL_SX}>
              Days closed out
            </Typography>
            <ClosedOutCalendar periodKey={periodKey} closed={summary.closedDays} large />
          </Box>
          {results}
        </Box>
      ) : (
        <>
          <ClosedOutCalendar periodKey={periodKey} closed={summary.closedDays} />
          {results}
        </>
      )}

      {copyFromPrevious.isSuccess && <Alert severity="success">Goals copied to {periodKeyToLabel(currentMonth)}.</Alert>}
      {copyFromPrevious.isError && <Alert severity="error">Could not copy the goals. Try again.</Alert>}

      {offerCopy && carryable.length > 0 && (
        <Box sx={{ display: 'flex', justifyContent: desktop ? 'flex-end' : 'stretch' }}>
          <Button
            variant="outlined"
            fullWidth={!desktop}
            disabled={copyFromPrevious.isPending || copyFromPrevious.isSuccess}
            onClick={() =>
              copyFromPrevious.mutate({ user_id: userId, from_period_key: periodKey, to_period_key: currentMonth })
            }
          >
            Copy {copyWhat} to {format(new Date(), 'MMMM')}
          </Button>
        </Box>
      )}
      {carryOn && (
        <Typography sx={{ fontSize: 13, color: COLORS.muted, textAlign: desktop ? 'right' : 'center' }}>
          Longer goals carry on by themselves.
        </Typography>
      )}
    </Box>
  );
}
