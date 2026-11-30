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
  daysInMonth: number;
  /** Value at the start of the month: 0, or a measurement goal's start value */
  start: number;
  /** Value to reach by the end of the month */
  target: number;
  color: string;
  projection: FinishProjection | null;
  /** Describes the chart for screen readers */
  ariaLabel: string;
  labels: { start: string; today: string; end: string };
}

/**
 * The goal's line against a dashed steady pace from start to target, with a dotted projection
 * at the current rate. Values are plotted as a share of the way to the target, so it works for
 * goals that count up and goals that count down alike.
 */
export default function PaceChart({ points, daysInMonth, start, target, color, projection, ariaLabel, labels }: PaceChartProps) {
  const span = target - start || 1;
  const x = (day: number) => (day / daysInMonth) * W;
  const y = (v: number) => Math.max(4, Math.min(H - 4, BOTTOM - ((v - start) / span) * (BOTTOM - TOP)));

  const last = points[points.length - 1] ?? { day: 0, value: start };
  const todayX = x(last.day);

  let projectionEnd: { x: number; y: number } | null = null;
  if (projection && !projection.done && projection.perDay > 0) {
    const dir = target >= start ? 1 : -1;
    const remaining = Math.abs(target - last.value);
    const endDay = Math.min(daysInMonth, last.day + remaining / projection.perDay);
    projectionEnd = { x: x(endDay), y: y(last.value + dir * projection.perDay * (endDay - last.day)) };
  }

  const todayPct = (todayX / W) * 100;
  const showTodayLabel = todayPct > 14 && todayPct < 86;

  return (
    <Box>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} style={{ display: 'block' }}>
        <line x1="0" y1={BOTTOM} x2={W} y2={BOTTOM} stroke={COLORS.border} strokeWidth="1" />
        <line x1="0" y1={TOP} x2={W} y2={TOP} stroke={COLORS.divider} strokeWidth="1" />
        <line x1={todayX} y1="0" x2={todayX} y2={BOTTOM} stroke={COLORS.border} strokeWidth="1" />
        <line x1="0" y1={BOTTOM} x2={W} y2={TOP} stroke={COLORS.faint} strokeWidth="1.5" strokeDasharray="4 4" />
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
        <polyline
          points={points.map((p) => `${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')}
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle cx={todayX} cy={y(last.value)} r="4.5" fill={color} stroke="#FFFFFF" strokeWidth="2" />
      </svg>
      <Box sx={{ position: 'relative', height: 16, mt: 1, fontSize: 11, color: COLORS.muted, fontWeight: 500 }}>
        <Box component="span" sx={{ position: 'absolute', left: 0 }}>{labels.start}</Box>
        {showTodayLabel && (
          <Box component="span" sx={{ position: 'absolute', left: `${todayPct}%`, transform: 'translateX(-50%)' }}>
            {labels.today}
          </Box>
        )}
        <Box component="span" sx={{ position: 'absolute', right: 0 }}>{labels.end}</Box>
      </Box>
      <Box sx={{ display: 'flex', gap: 2, mt: 1, fontSize: 12, color: COLORS.muted }}>
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          <Box component="span" sx={{ width: 14, height: 3, borderRadius: 2, bgcolor: color }} />
          You
        </Box>
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          <Box component="span" sx={{ width: 14, borderTop: `2px dashed ${COLORS.faint}` }} />
          Steady pace
        </Box>
      </Box>
    </Box>
  );
}
