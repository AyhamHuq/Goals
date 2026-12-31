import React, { useState } from 'react';
import { Box, ButtonBase, Switch, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { CARD_SX, COLORS, FONTS } from '../../../../theme/tokens';
import type { PlanGoal } from '../../../../utils/goalPlan';
import { scheduleMonths } from '../../../../utils/goalSchedule';
import { unitFor } from '../../../../utils/units';
import { Field, TextInput } from '../../fields';
import DaysOff from './DaysOff';
import TurningPoints from './TurningPoints';
import { ScheduleDraft, monthsFromPlan } from './scheduleDraft';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface Props {
  /** The goal as the draft plans it */
  goal: PlanGoal;
  draft: ScheduleDraft;
  unit: string;
  onChange: (patch: Partial<ScheduleDraft>) => void;
}

function WeekdayChips({ draft, onChange }: Pick<Props, 'draft' | 'onChange'>) {
  const on = draft.weekdays ?? [0, 1, 2, 3, 4, 5, 6];
  const rest = 7 - on.length;
  const toggle = (day: number) => {
    const next = on.includes(day) ? on.filter((d) => d !== day) : [...on, day].sort((a, b) => a - b);
    // One day has to stay
    if (next.length > 0) onChange({ weekdays: next.length === 7 ? null : next });
  };
  return (
    <Box data-tour="rest-days" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Typography component="h3" sx={{ fontSize: 14, fontWeight: 600 }}>
        Which days
      </Typography>
      <Box role="group" data-tour="weekdays" aria-label="Which days" sx={{ borderRadius: '12px', display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '4px' }}>
        {DAYS.map((name, i) => (
          <ButtonBase
            key={name}
            data-tour="weekday"
            data-tour-id={name}
            aria-label={name}
            aria-pressed={on.includes(i)}
            onClick={() => toggle(i)}
            sx={{
              height: 44,
              borderRadius: '12px',
              fontSize: 14,
              fontWeight: 600,
              fontFamily: FONTS.body,
              border: on.includes(i) ? `1.5px solid ${COLORS.ink}` : `1.5px dashed ${COLORS.control}`,
              bgcolor: on.includes(i) ? COLORS.ink : 'transparent',
              color: on.includes(i) ? '#FFFFFF' : COLORS.muted,
              '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
            }}
          >
            {name[0]}
          </ButtonBase>
        ))}
      </Box>
      <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
        {rest === 0
          ? 'Every day. Tap a day to make it a rest day.'
          : `${rest} rest ${rest === 1 ? 'day' : 'days'} a week. You won't be marked behind or reminded then.`}
      </Typography>
    </Box>
  );
}

function MonthAmounts({ goal, draft, unit, onChange }: Props) {
  const months = scheduleMonths(goal);
  const spansYears = goal.start_date.slice(0, 4) !== goal.end_date.slice(0, 4);
  const sum = Math.round(months.reduce((s, m) => s + (Number(draft.months?.[m]) || 0), 0) * 100) / 100;
  const left = Math.round((goal.target_value - sum) * 100) / 100;
  const fits = Math.abs(left) <= 0.01;
  let total = `Adds up to ${sum} of ${goal.target_value} ${unitFor(goal.target_value, unit)}`;
  if (!fits) {
    total = `${Math.abs(left)} ${unitFor(Math.abs(left), unit)} ${left > 0 ? 'left to place' : 'too many'}`;
  }
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5 }}>
        <Box>
          <Typography component="h3" sx={{ fontSize: 14, fontWeight: 600 }}>
            Set each month myself
          </Typography>
          <Typography sx={{ fontSize: 13, color: COLORS.muted }}>Replaces the slider</Typography>
        </Box>
        <Switch
          checked={!!draft.months}
          onChange={(e) => onChange({ months: e.target.checked ? monthsFromPlan(goal) : null })}
          inputProps={{ 'aria-label': 'Set each month myself', role: 'switch' }}
        />
      </Box>
      {draft.months && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1 }}>
            {months.map((month) => (
              <Field key={month} label={format(parseISO(`${month}-01`), spansYears ? 'MMM yyyy' : 'MMMM')}>
                <TextInput
                  inputMode="decimal"
                  height={48}
                  value={draft.months![month] ?? ''}
                  onChange={(e) => onChange({ months: { ...draft.months, [month]: e.target.value } })}
                />
              </Field>
            ))}
          </Box>
          <Typography aria-live="polite" sx={{ fontSize: 13, fontWeight: 600, color: fits ? COLORS.successTint.fg : COLORS.pace.behind }}>
            {total}
          </Typography>
        </>
      )}
    </Box>
  );
}

const SECTION_SX = { borderTop: `1px solid ${COLORS.divider}`, pt: 2 };

/** Everything beyond the slider, as far as the goal's kind has it. Always open on a wide screen. */
export default function Advanced({ goal, draft, unit, onChange, desktop }: Props & { desktop: boolean }) {
  const reading = goal.goal_type === 'measurement';
  const total = !reading && goal.frequency_type === 'total';
  const used = !!(draft.weekdays || draft.months || draft.daysOff.length || draft.addingOff || draft.phases.length);
  // A daily or weekly goal has nothing else on this step, so it starts open
  const [open, setOpen] = useState(used || (!reading && !total));
  const shown = desktop || open;
  const manyMonths = scheduleMonths(goal).length > 1;
  const summary = reading
    ? 'Change direction, dates off'
    : total && manyMonths
      ? 'Days of the week, monthly amounts, dates off'
      : 'Days of the week, dates off';
  const daysOffHint = reading
    ? 'The plan holds still on those days.'
    : total
      ? 'The work moves to the days around them.'
      : 'Those days are skipped.';

  const heading = (
    <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: '2px', textAlign: 'left' }}>
      <Box component="span" sx={{ fontSize: 16, fontWeight: 600 }}>
        Advanced
      </Box>
      {!shown && (
        <Box component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
          {summary}
        </Box>
      )}
    </Box>
  );

  return (
    <Box data-tour="schedule-advanced" sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
      {desktop ? (
        <Typography component="h2" sx={{ m: 0 }}>
          {heading}
        </Typography>
      ) : (
        <ButtonBase
          data-tour="schedule-advanced-open"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 1.5,
            minHeight: 44,
            borderRadius: '8px',
            fontFamily: FONTS.body,
            color: COLORS.ink,
            '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
          }}
        >
          {heading}
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
          </svg>
        </ButtonBase>
      )}
      {shown && (
        <>
          {reading && (
            <Box sx={SECTION_SX}>
              <TurningPoints goal={goal} phases={draft.phases} unit={unit} onChange={(phases) => onChange({ phases })} />
            </Box>
          )}
          {!reading && (
            <Box sx={SECTION_SX}>
              <WeekdayChips draft={draft} onChange={onChange} />
            </Box>
          )}
          {total && manyMonths && (
            <Box sx={SECTION_SX}>
              <MonthAmounts goal={goal} draft={draft} unit={unit} onChange={onChange} />
            </Box>
          )}
          <Box sx={SECTION_SX}>
            <DaysOff
              daysOff={draft.daysOff}
              adding={draft.addingOff}
              start={goal.start_date}
              end={goal.end_date}
              hint={daysOffHint}
              onChange={onChange}
            />
          </Box>
        </>
      )}
    </Box>
  );
}
