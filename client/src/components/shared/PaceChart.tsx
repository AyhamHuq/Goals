import React from 'react';
import { Box } from '@mui/material';
import { COLORS } from '../../theme/tokens';
import type { FinishProjection, SeriesPoint } from '../../utils/pace';

const W = 350;
const H = 160;
const TOP = 10; // y of the target line
const BOTTOM = 150; // y of the start line

interface PaceChartProps {
  points: SeriesPoint[];
  /** How many days the goal runs */
  days: number;
  /** Value at the start: 0, or a measurement goal's start value */
  start: number;
  /** Value to reach by the end */
  target: number;
  /** The plan's value at the end of each day; a straight line from start to target without it */
  plan?: number[];
  planLabel: string;
  /** Whose line it is, under the chart */
  lineLabel: string;
  /** Days before each month line (longer goals) */
  monthLines?: number[];
  /** Turning points of a goal that changes direction: marked, labelled, and the scale shown */
  turns?: { day: number; value: number; label: string }[];
  color: string;
  projection: FinishProjection | null;
  /** Where the projection heads and by which day: the target and the last day, or a phase's */
  aim?: { value: number; day: number };
  /** Describes the chart for screen readers */
  ariaLabel: string;
  /** `today` is null when the day on screen is outside the goal */
  labels: { start: string; today: string | null; end: string };
}

/** The most points a line is drawn with: a goal can run five years. */
const MAX_POINTS = 180;

/** Every so many items, always keeping the last. */
function thin<T>(items: T[], max = MAX_POINTS): T[] {
  const step = Math.ceil(items.length / max);
  return step <= 1 ? items : items.filter((_, i) => i % step === 0 || i === items.length - 1);
}

/**
 * The goal's line against its dashed plan, with a dotted projection at the current rate. The
 * scale runs from the start towards the target (and whatever the plan passes on the way), so it
 * works for goals that count up and goals that count down alike.
 */
export default function PaceChart({ points, days, start, target, plan, planLabel, lineLabel, monthLines = [], turns = [], color, projection, aim, ariaLabel, labels }: PaceChartProps) {
  const rising = target >= start;
  const daily = plan?.map((value, i) => ({ day: i + 1, value }));
  // Thinning must not cut a corner off: the turning points stay in the line
  const planned = daily
    ? [...thin(daily).filter((p) => !turns.some((t) => t.day === p.day)), ...turns].sort((a, b) => a.day - b.day)
    : [{ day: days, value: target }];
  const extremes = [start, target, ...planned.map((p) => p.value)];
  const bottom = rising ? Math.min(...extremes) : Math.max(...extremes);
  const top = rising ? Math.max(...extremes) : Math.min(...extremes);
  const span = top - bottom || 1;
  // Room for the scale of a goal that changes direction: its line says nothing without one
  const left = turns.length > 0 ? 28 : 0;
  const x = (day: number) => left + (day / days) * (W - left);
  const y = (v: number) => Math.max(4, Math.min(H - 4, BOTTOM - ((v - bottom) / span) * (BOTTOM - TOP)));
  const line = (series: SeriesPoint[]) => series.map((p) => `${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');

  const last = points[points.length - 1] ?? { day: 0, value: start };
  const todayX = x(last.day);
  // Before the goal starts there is no line to draw
  const started = last.day > 0;

  let projectionEnd: { x: number; y: number } | null = null;
  if (projection && !projection.done && projection.perDay > 0) {
    const to = aim ?? { value: target, day: days };
    const dir = to.value >= last.value ? 1 : -1;
    const endDay = Math.min(to.day, last.day + Math.abs(to.value - last.value) / projection.perDay);
    projectionEnd = { x: x(endDay), y: y(last.value + dir * projection.perDay * (endDay - last.day)) };
  }

  // Two turning points close together: their labels lean away from each other, not over one another
  const lean = (i: number) => {
    const near = (j: number) => turns[j] !== undefined && Math.abs(x(turns[j].day) - x(turns[i].day)) < 48;
    return near(i + 1) ? '-100%' : near(i - 1) ? '0' : '-50%';
  };

  const todayPct = (todayX / W) * 100;
  const showTodayLabel = turns.length === 0 && labels.today !== null && todayPct > 14 && todayPct < 86;
  const scale = turns.length > 0 ? [...new Set([bottom, (bottom + top) / 2, top].map((v) => Math.round(v * 10) / 10))] : [];

  return (
    <Box>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} style={{ display: 'block' }}>
        <line x1="0" y1={BOTTOM} x2={W} y2={BOTTOM} stroke={COLORS.border} strokeWidth="1" />
        <line x1="0" y1={TOP} x2={W} y2={TOP} stroke={COLORS.divider} strokeWidth="1" />
        {scale.map((value) => (
          <text key={value} x="0" y={y(value) + 4} fontSize="11" fill={COLORS.muted}>
            {value}
          </text>
        ))}
        {monthLines.map((day) => (
          <line key={day} data-testid="month-line" x1={x(day)} y1="0" x2={x(day)} y2={BOTTOM} stroke={COLORS.divider} strokeWidth="1" />
        ))}
        {labels.today !== null && <line x1={todayX} y1="0" x2={todayX} y2={BOTTOM} stroke={COLORS.border} strokeWidth="1" />}
        <polyline data-testid="plan-line" points={line([{ day: 0, value: start }, ...planned])} fill="none" stroke={COLORS.faint} strokeWidth="1.5" strokeDasharray="4 4" />
        {projectionEnd && (
          <line
            x1={todayX}
            y1={y(last.value)}
            x2={projectionEnd.x}
            y2={projectionEnd.y}
            stroke={color}
            strokeWidth="2"
            strokeDasharray="1 5"
            strokeLinecap="round"
          />
        )}
        {turns.map((t) => (
          <circle key={t.day} data-testid="turning-point" cx={x(t.day)} cy={y(t.value)} r="4.5" fill={COLORS.surface} stroke={COLORS.ink} strokeWidth="2" />
        ))}
        {started && (
          <>
            <polyline points={line(thin(points))} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={todayX} cy={y(last.value)} r="4.5" fill={color} stroke="#FFFFFF" strokeWidth="2" />
          </>
        )}
      </svg>
      <Box sx={{ position: 'relative', height: 16, mt: 1, fontSize: 11, color: COLORS.muted, fontWeight: 500 }}>
        <Box component="span" sx={{ position: 'absolute', left: 0 }}>{labels.start}</Box>
        {turns.map((t, i) => (
          <Box component="span" key={t.day} sx={{ position: 'absolute', left: `${(x(t.day) / W) * 100}%`, transform: `translateX(${lean(i)})`, whiteSpace: 'nowrap' }}>
            {t.label}
          </Box>
        ))}
        {showTodayLabel && (
          <Box component="span" sx={{ position: 'absolute', left: `${todayPct}%`, transform: 'translateX(-50%)' }}>
            {labels.today}
          </Box>
        )}
        <Box component="span" sx={{ position: 'absolute', right: 0 }}>{labels.end}</Box>
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, mt: 1, fontSize: 12, color: COLORS.muted }}>
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          <Box component="span" sx={{ width: 14, height: 3, borderRadius: 2, bgcolor: color }} />
          {lineLabel}
        </Box>
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          <Box component="span" sx={{ width: 14, borderTop: `2px dashed ${COLORS.faint}` }} />
          {planLabel}
        </Box>
      </Box>
    </Box>
  );
}
