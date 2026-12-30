import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { CARD_SX, COLORS, FONTS } from '../../../theme/tokens';
import { GoalSchedule, PlanGoal, goalLength, plannedBy } from '../../../utils/goalPlan';
import { unitFor } from '../../../utils/units';
import { parsePositive } from '../../../utils/unitRates';
import { ApprovalNotice } from '../GoalDetailsFields';
import { Field, TextInput } from '../fields';
import type { DetailsState, SelectedType } from '../goalFormState';
import { amountSummary, datesLabel, monthsIn } from './draft';

const MAX_CHECKPOINTS = 6;

/** Month ends inside the goal's dates, then its last day, thinned out for a long goal. */
function checkpoints(start: string, end: string): string[] {
  const ends = monthsIn(start, end)
    .map((m) => {
      const [y, month] = m.split('-').map(Number);
      return `${m}-${String(new Date(y, month, 0).getDate()).padStart(2, '0')}`;
    })
    .filter((day) => day < end);
  const days = [...ends, end];
  const every = Math.ceil(days.length / MAX_CHECKPOINTS);
  return days.filter((_, i) => (days.length - 1 - i) % every === 0);
}

const amountAt = (value: number) => (value >= 10 ? Math.round(value) : Math.round(value * 10) / 10);

function Row({
  label,
  value,
  detail,
  onClick,
}: {
  label: string;
  value: string;
  detail?: string;
  onClick: () => void;
}) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        p: '12px 16px',
        textAlign: 'left',
        color: COLORS.ink,
        fontFamily: FONTS.body,
        '& + &': { borderTop: `1px solid ${COLORS.divider}` },
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: -2 },
      }}
    >
      <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <Box component="span" sx={{ fontSize: 12, fontWeight: 600, color: COLORS.muted }}>
          {label}
        </Box>
        <Box component="span" sx={{ fontSize: 16, fontWeight: 600, overflowWrap: 'anywhere' }}>
          {value}
        </Box>
        {detail && (
          <Box component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
            {detail}
          </Box>
        )}
      </Box>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
      </svg>
    </ButtonBase>
  );
}

/** "Here's your plan": the name, each choice as a row that goes back to it, and where the plan leads. */
export default function ReviewStep({
  type,
  details,
  unit,
  range,
  seasonName,
  schedule,
  note,
  approvalText,
  onTitle,
  onChangeWhat,
  onChangeAmount,
}: {
  type: SelectedType;
  details: DetailsState;
  unit: string;
  range: { start: string; end: string };
  seasonName: string | null;
  schedule: GoalSchedule | null;
  /** About entries left outside changed dates */
  note: string | null;
  approvalText: string | null;
  onTitle: (title: string) => void;
  onChangeWhat: () => void;
  onChangeAmount: () => void;
}) {
  const target = parsePositive(details.target);
  const measurement = type.goal_type === 'measurement';
  const start = parsePositive(details.start);
  const days = goalLength({ start_date: range.start, end_date: range.end });
  const plan: PlanGoal | null =
    target === null || (measurement && start === null)
      ? null
      : {
          start_date: range.start,
          end_date: range.end,
          frequency_type: measurement ? 'total' : details.frequency,
          goal_type: type.goal_type,
          target_value: target,
          start_value: measurement ? start : null,
          schedule,
        };
  const points = checkpoints(range.start, range.end);
  const twoYears = range.start.slice(0, 4) !== range.end.slice(0, 4);

  return (
    <>
      <Field label="Name your goal (optional)">
        <TextInput
          value={details.title}
          onChange={(e) => onTitle(e.target.value)}
          placeholder="e.g. Read the whole book"
        />
      </Field>

      <Box sx={{ ...CARD_SX, overflow: 'hidden', flexShrink: 0 }}>
        <Row label="What" value={type.name} onClick={onChangeWhat} />
        <Row
          label="How much"
          value={amountSummary(type, details, unit) ?? 'Not set yet'}
          onClick={onChangeAmount}
        />
        <Row
          label="When"
          value={datesLabel(range.start, range.end)}
          detail={[seasonName, days === 1 ? '1 day' : `${days} days`].filter(Boolean).join(' · ')}
          onClick={onChangeAmount}
        />
      </Box>

      {plan && points.length > 1 && (
        <Box
          component="section"
          aria-label="Where you should be"
          sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: 'column', gap: 1, flexShrink: 0 }}
        >
          <Typography component="h3" sx={{ m: 0, fontSize: 14, fontWeight: 600 }}>
            Where you should be
          </Typography>
          {points.map((day) => {
            const value = amountAt(plannedBy(plan, day) as number);
            return (
              <Box key={day} sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                <Box component="span" sx={{ color: COLORS.muted }}>
                  {format(parseISO(day), twoYears ? 'MMMM d, yyyy' : 'MMMM d')}
                </Box>
                <Box component="span" sx={{ fontWeight: 600 }}>
                  {value} {unitFor(value, unit)}
                </Box>
              </Box>
            );
          })}
        </Box>
      )}

      {note && <Typography sx={{ fontSize: 13, color: COLORS.muted }}>{note}</Typography>}
      {approvalText && (
        <ApprovalNotice>
          {approvalText} Your goal shows on Today right away, and you can start logging once it&apos;s
          approved.
        </ApprovalNotice>
      )}
    </>
  );
}
