import React from 'react';
import { Box, IconButton, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { COLORS } from '../../../../theme/tokens';
import { unitFor } from '../../../../utils/units';
import { parsePositive } from '../../../../utils/unitRates';
import { CloseIcon } from '../../../shell/icons';
import { DashedButton, TextInput } from '../../fields';
import type { BareGoal, ScheduleDraft } from './scheduleDraft';

/** The server takes this many turning points. */
const MAX_PHASES = 3;
const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** "Down 0.6 lbs a week" between two stops; empty until both are filled in. */
function weekly(from: number | null, to: number | null, fromDay: string, toDay: string, unit: string): string {
  const days = (at(toDay) - at(fromDay)) / DAY_MS;
  if (from === null || to === null || !(days > 0) || from === to) return '';
  const rate = round1((Math.abs(to - from) / days) * 7);
  return `${to < from ? 'Down' : 'Up'} ${rate} ${unitFor(rate, unit)} a week`;
}

/** A stop's dot, and the line that leads on to the next one. */
function Dot({ filled }: { filled: boolean }) {
  return (
    <Box
      component="span"
      aria-hidden="true"
      sx={{ width: 14, height: 14, borderRadius: '50%', boxSizing: 'border-box', flexShrink: 0, mx: 0.5, border: `2px solid ${COLORS.ink}`, bgcolor: filled ? COLORS.ink : COLORS.surface }}
    />
  );
}

/** "Change direction": the start, each reading to reach on the way, and the target. */
export default function TurningPoints({
  goal,
  phases,
  unit,
  onChange,
}: {
  goal: BareGoal;
  phases: ScheduleDraft['phases'];
  unit: string;
  onChange: (phases: ScheduleDraft['phases']) => void;
}) {
  const stops = [
    { day: goal.start_date, reading: goal.start_value },
    ...phases.map((p) => ({ day: p.until, reading: parsePositive(p.reading) })),
    { day: goal.end_date, reading: goal.target_value },
  ];
  const rate = (i: number) => (
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', minHeight: 32 }}>
      <Box aria-hidden="true" sx={{ width: 22, display: 'flex', justifyContent: 'center', alignSelf: 'stretch' }}>
        <Box sx={{ width: 2, bgcolor: COLORS.control }} />
      </Box>
      <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
        {weekly(stops[i].reading, stops[i + 1].reading, stops[i].day, stops[i + 1].day, unit)}
      </Typography>
    </Box>
  );
  const put = (i: number, patch: Partial<ScheduleDraft['phases'][number]>) =>
    onChange(phases.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const add = () => {
    const after = phases.reduce((latest, p) => (p.until > latest ? p.until : latest), goal.start_date);
    const middle = new Date(at(after) + Math.floor((at(goal.end_date) - at(after)) / DAY_MS / 2) * DAY_MS);
    onChange([...phases, { until: middle.toISOString().slice(0, 10), reading: '' }]);
  };
  const ends = (text: string, day: string) => (
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
      <Dot filled />
      <Box component="span" sx={{ fontSize: 15, color: COLORS.muted }}>
        <Box component="strong" sx={{ color: COLORS.ink }}>{text}</Box> {day}
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box>
        <Typography component="h3" sx={{ fontSize: 14, fontWeight: 600 }}>
          Change direction
        </Typography>
        <Typography sx={{ fontSize: 13, color: COLORS.muted }}>Head somewhere else first, then on to your target.</Typography>
      </Box>
      <Box>
        {ends(`${goal.start_value} ${unit}`, `on ${format(parseISO(goal.start_date), 'MMM d')}`)}
        {rate(0)}
        {phases.map((p, i) => (
          <React.Fragment key={i}>
            <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
              <Dot filled={false} />
              <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, flex: 1, minWidth: 0 }}>
                <TextInput
                  aria-label={`Turning point ${i + 1} in ${unit}`}
                  inputMode="decimal"
                  height={44}
                  value={p.reading}
                  onChange={(e) => put(i, { reading: e.target.value })}
                  sx={{ width: 68, flexShrink: 0 }}
                />
                <span>by</span>
                <TextInput
                  type="date"
                  aria-label={`Turning point ${i + 1} date`}
                  height={44}
                  min={goal.start_date}
                  max={goal.end_date}
                  value={p.until}
                  onChange={(e) => put(i, { until: e.target.value })}
                  sx={{ flex: '1 1 150px' }}
                />
              </Box>
              <IconButton aria-label={`Remove turning point ${i + 1}`} onClick={() => onChange(phases.filter((_, j) => j !== i))} sx={{ width: 44, height: 44 }}>
                <CloseIcon size={18} />
              </IconButton>
            </Box>
            {rate(i + 1)}
          </React.Fragment>
        ))}
        {ends(`${goal.target_value} ${unit}`, `by ${format(parseISO(goal.end_date), 'MMM d')}`)}
      </Box>
      {phases.length < MAX_PHASES && (
        <Box>
          <DashedButton onClick={add}>+ Add a turning point</DashedButton>
        </Box>
      )}
    </Box>
  );
}
