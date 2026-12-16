import React from 'react';
import { COLORS } from '../../../theme/tokens';
import { fmt, gridLines, placeEndLabels } from '../../../utils/race';

export interface RaceLine {
  id: string;
  name: string;
  isMe: boolean;
  /** Progress through the month in the unit being shown */
  values: number[];
}

interface RaceChartProps {
  lines: RaceLine[];
  /** Left x label ("Dec 1") */
  startLabel: string;
  /** Right x label ("Today", or the day being viewed) */
  endLabel: string;
  /** Describes the chart for screen readers */
  ariaLabel: string;
  /** Drawing size; the SVG scales to its container, so this sets how big the text reads */
  width?: number;
  height?: number;
}

/** Others' lines are a quiet grey; yours is the ink colour. */
const OTHER = COLORS.faint;
const FONT = 'Inter, sans-serif';
const LABEL_GAP = 13;
const MAX_NAME = 12;

const shortName = (name: string) => (name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1)}…` : name);

/**
 * Everyone's running total through the month as lines on a shared scale: a grid in nice steps,
 * an end dot and a "Name 150" label on each line (spread so they do not overlap), yours in ink.
 */
export default function RaceChart({ lines, startLabel, endLabel, ariaLabel, width = 316, height = 230 }: RaceChartProps) {
  const top = 8;
  const plotH = height - top - 22;
  const values = lines.flatMap((line) => line.values);
  const grid = gridLines(Math.max(0, ...values), Math.min(0, ...values));

  const labels = lines.map((l) => `${shortName(l.name)} ${fmt(l.values[l.values.length - 1] ?? 0)}`);
  const gridChars = Math.max(...grid.values.map((v) => fmt(v).length));
  const left = Math.max(30, 14 + gridChars * 5.6);
  const labelW = Math.max(58, Math.max(0, ...labels.map((s) => s.length)) * 6.1 + 2);
  const right = width - labelW - 6;
  const plotW = right - left;

  const x = (i: number, n: number) => (n > 1 ? left + (i / (n - 1)) * plotW : right);
  const y = (v: number) => top + plotH - ((v - grid.min) / (grid.max - grid.min)) * plotH;

  const placed = placeEndLabels(
    lines.map((l) => y(l.values[l.values.length - 1] ?? 0) + 4),
    LABEL_GAP,
    top + 4,
    top + plotH + 14,
  );

  // Yours last, so it sits on top
  const order = lines.map((l, i) => i).sort((a, b) => Number(lines[a].isMe) - Number(lines[b].isMe));

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      role="img"
      aria-label={ariaLabel}
      style={{ display: 'block', maxWidth: width * 1.5, margin: '0 auto' }}
    >
      {grid.values.map((v) => (
        <g key={v}>
          <line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke={COLORS.divider} strokeWidth="1" />
          <text x={left - 6} y={y(v) + 3} textAnchor="end" fontSize="10" fill={COLORS.muted} fontFamily={FONT}>
            {fmt(v)}
          </text>
        </g>
      ))}
      <text x={left} y={height - 4} fontSize="10" fill={COLORS.muted} fontFamily={FONT}>
        {startLabel}
      </text>
      <text x={right} y={height - 4} textAnchor="end" fontSize="10" fill={COLORS.muted} fontFamily={FONT}>
        {endLabel}
      </text>
      {order.map((i) => {
        const line = lines[i];
        const n = line.values.length;
        const color = line.isMe ? COLORS.ink : OTHER;
        const endY = y(line.values[n - 1] ?? 0);
        return (
          <g key={line.id} data-testid="race-line">
            {n > 1 && (
              <polyline
                points={line.values.map((v, j) => `${x(j, n).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}
                fill="none"
                stroke={color}
                strokeWidth={line.isMe ? 2.5 : 1.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {n > 0 && <circle cx={x(n - 1, n)} cy={endY} r="3" fill={color} />}
            <text
              x={right + 6}
              y={placed[i]}
              fontSize="11"
              fontWeight={line.isMe ? 700 : 500}
              fill={line.isMe ? COLORS.ink : COLORS.muted}
              fontFamily={FONT}
            >
              {labels[i]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
