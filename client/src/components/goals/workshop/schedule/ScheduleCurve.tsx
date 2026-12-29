import React from 'react';
import { Box } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { COLORS } from '../../../../theme/tokens';
import { PlanGoal, dayOfGoal, goalLength, monthShare, phaseOn, planCurve } from '../../../../utils/goalPlan';
import { scheduleMonths, tidySchedule } from '../../../../utils/goalSchedule';
import { datesLabel } from '../draft';

const W = 350;
/** The most points a line is drawn with: a goal can run five years. */
const MAX_POINTS = 180;

const addDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** The plan day by day, thinned out, as SVG path points from the start value. */
function pathOf(goal: PlanGoal, start: number, x: (day: number) => number, y: (value: number) => number): string {
  const curve = planCurve(goal);
  const step = Math.ceil(curve.length / MAX_POINTS);
  const points = curve
    .map((value, i) => ({ day: i + 1, value }))
    .filter((p) => p.day % step === 0 || p.day === curve.length);
  return `M${[{ day: 0, value: start }, ...points].map((p) => `${x(p.day).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' L')}`;
}

/** A running total against the steady pace, with what each month is planned to hold. */
function TotalCurve({ goal, typed }: { goal: PlanGoal; typed: Record<string, string> | null }) {
  const days = goalLength(goal);
  const curve = planCurve(goal);
  const total = curve[curve.length - 1] || 1;
  const x = (day: number) => (day / days) * W;
  const y = (value: number) => 150 - (value / total) * 140;
  const months = scheduleMonths(goal);
  // Months set by hand show as typed, also while they do not add up yet
  const shares = months.map((m) => (typed ? Number(typed[m]) || 0 : (monthShare(goal, m)?.planned ?? 0)));
  const steady = tidySchedule(goal.schedule) === null;
  const top = Math.max(...shares, 0) || 1;
  const spansYears = goal.start_date.slice(0, 4) !== goal.end_date.slice(0, 4);
  const lines = months.length <= 12 ? months.slice(1).map((m) => dayOfGoal(goal, `${m}-01`) - 1) : [];

  return (
    <>
      <svg
        width="100%"
        viewBox={`0 0 ${W} 156`}
        role="img"
        aria-label={`Planned running total from ${datesLabel(goal.start_date, goal.end_date)}, ${steady ? 'at' : 'against'} a steady pace`}
      >
        <path d={`M0 150 L${W} 150`} stroke={COLORS.border} strokeWidth="1" />
        <path d={`M0 10 L${W} 10`} stroke={COLORS.divider} strokeWidth="1" />
        {lines.map((day) => (
          <path key={day} d={`M${x(day)} 4 L${x(day)} 150`} stroke={COLORS.divider} strokeWidth="1" />
        ))}
        {!steady && <path d={`M0 150 L${W} 10`} stroke={COLORS.faint} strokeWidth="1.5" strokeDasharray="4 4" fill="none" />}
        <path data-testid="plan-curve" d={pathOf(goal, 0, x, y)} stroke={COLORS.ink} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" fill="none" />
      </svg>
      {!steady && (
        <Box sx={{ display: 'flex', gap: 2, fontSize: 12, color: COLORS.muted }}>
          <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
            <Box component="span" sx={{ width: 14, height: 3, borderRadius: 2, bgcolor: COLORS.ink }} />
            Your plan
          </Box>
          <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
            <Box component="span" sx={{ width: 14, borderTop: `2px dashed ${COLORS.faint}` }} />
            Steady
          </Box>
        </Box>
      )}
      {months.length > 1 && (
        <Box component="ul" aria-label="Planned for each month" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))', gap: 1.5 }}>
          {months.map((month, i) => (
            <Box component="li" key={month} sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <Box component="span" aria-hidden="true" sx={{ height: 6, borderRadius: 3, bgcolor: COLORS.track, overflow: 'hidden', mb: '2px' }}>
                <Box component="span" sx={{ display: 'block', height: '100%', width: `${(shares[i] / top) * 100}%`, bgcolor: COLORS.ink }} />
              </Box>
              <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                {format(parseISO(`${month}-01`), spansYears ? 'MMM yyyy' : 'MMMM')}
              </Box>
              <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                {Math.round(shares[i] * (shares[i] < 10 ? 10 : 1)) / (shares[i] < 10 ? 10 : 1)}
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </>
  );
}

/** A reading goal's path, with its turning points marked. */
function ReadingCurve({ goal }: { goal: PlanGoal }) {
  const days = goalLength(goal);
  const start = goal.start_value ?? goal.target_value;
  const turns: { day: number; until: string; reading: number }[] = [];
  for (let day = goal.start_date; day <= goal.end_date; ) {
    const phase = phaseOn(goal, day);
    if (!phase || phase.until >= goal.end_date) break;
    turns.push({ day: dayOfGoal(goal, phase.until), until: phase.until, reading: phase.to });
    day = addDay(phase.until);
  }
  const values = [start, goal.target_value, ...turns.map((t) => t.reading)];
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const x = (day: number) => (day / days) * W;
  const y = (value: number) => 140 - ((value - low) / span) * 100;
  const label = { fontSize: 12, fontWeight: 600, fill: COLORS.ink };

  return (
    <Box>
      <svg
        width="100%"
        viewBox={`0 0 ${W} 180`}
        role="img"
        aria-label={`Planned readings from ${datesLabel(goal.start_date, goal.end_date)}: ${[start, ...turns.map((t) => t.reading), goal.target_value].join(', then ')}`}
      >
        <path d={`M0 176 L${W} 176`} stroke={COLORS.border} strokeWidth="1" />
        <path data-testid="plan-curve" d={pathOf(goal, start, x, y)} stroke={COLORS.ink} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" fill="none" />
        <text x="0" y={y(start) - 9} {...label}>{start}</text>
        <circle cx={W - 4.5} cy={y(goal.target_value)} r="4.5" fill={COLORS.ink} />
        <text x={W} y={y(goal.target_value) - 10} textAnchor="end" {...label}>{goal.target_value}</text>
        {turns.map((t) => (
          <React.Fragment key={t.until}>
            <circle cx={x(t.day)} cy={y(t.reading)} r="5" fill={COLORS.surface} stroke={COLORS.ink} strokeWidth="2.5" />
            <text x={Math.min(300, Math.max(50, x(t.day)))} y={y(t.reading) + 22} textAnchor="middle" {...label}>
              {t.reading} by {format(parseISO(t.until), 'MMM d')}
            </text>
          </React.Fragment>
        ))}
      </svg>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: COLORS.muted }}>
        <span>{format(parseISO(goal.start_date), 'MMM d')}</span>
        <span>{format(parseISO(goal.end_date), 'MMM d')}</span>
      </Box>
    </Box>
  );
}

/** `typed` is the months set by hand ('YYYY-MM' -> what is in the field), null while the slider decides. */
export default function ScheduleCurve({ goal, typed = null }: { goal: PlanGoal; typed?: Record<string, string> | null }) {
  return goal.goal_type === 'measurement' ? <ReadingCurve goal={goal} /> : <TotalCurve goal={goal} typed={typed} />;
}
