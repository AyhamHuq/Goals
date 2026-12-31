import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { COLORS, FONTS } from '../../../theme/tokens';
import { Field, FieldError, TextInput } from '../fields';
import { formatShortDate } from '../../../utils/dates';
import type { Season } from '../../../types';
import { comingSeasons, seasonBaseName, seasonShortName } from '../../../utils/seasons';
import { WhenState, datesLabel, draftRange, endChoices, ownDates, GoalDraft } from './draft';

const FOCUS = { '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 } };

/** A labelled row of dates to pick one of. */
function DateChips({
  label,
  days,
  value,
  today,
  onPick,
}: {
  label: string;
  days: string[];
  value: string;
  today: string;
  onPick: (day: string) => void;
}) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Box component="span" aria-hidden="true" sx={{ fontSize: 13, fontWeight: 600 }}>
        {label}
      </Box>
      <Box role="radiogroup" aria-label={label} sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {days.map((day) => {
          const checked = value === day;
          return (
            <ButtonBase
              key={day}
              role="radio"
              aria-checked={checked}
              onClick={() => onPick(day)}
              sx={{
                height: 44,
                px: 1.75,
                borderRadius: '22px',
                border: `1px solid ${checked ? COLORS.ink : COLORS.control}`,
                bgcolor: checked ? COLORS.ink : COLORS.surface,
                color: checked ? '#FFFFFF' : COLORS.ink,
                fontFamily: FONTS.body,
                fontSize: 14,
                fontWeight: 600,
                ...FOCUS,
              }}
            >
              {day === today ? 'Today' : formatShortDate(day)}
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}

/** "When": this month, the next, several months (with its end dates), a season or my own dates. */
export default function WhenFields({
  draft,
  periodKey,
  today,
  onChange,
  error,
  seasons,
}: {
  /** Every season of the group */
  seasons: Season[];
  draft: GoalDraft;
  periodKey: string;
  today: string;
  onChange: (patch: Partial<WhenState>) => void;
  error?: string;
}) {
  const { when } = draft;
  const month = draftRange({ ...draft, when: { ...when, kind: 'month' } }, periodKey);
  const nextMonth = draftRange({ ...draft, when: { ...when, kind: 'next' } }, periodKey);
  const ends = endChoices(when.monthsStart);
  const chosen = seasons.find((s) => s.id === when.season?.id);
  const coming = comingSeasons(seasons, today);
  // A goal being edited can be on a season that has ended
  const offered = chosen && !coming.includes(chosen) ? [...coming, chosen] : coming;
  const isThisMonth = periodKey === today.slice(0, 7);
  const tiles = [
    {
      key: 'month',
      kind: 'month' as const,
      // A past month being viewed is named, not called "this month"
      name: isThisMonth ? 'This month' : format(parseISO(month.start), 'MMMM'),
      sub: datesLabel(month.start, month.end),
      pick: () => onChange({ kind: 'month' }),
    },
    // To set next month up ahead of it
    ...(isThisMonth
      ? [
          {
            key: 'next',
            kind: 'next' as const,
            name: format(parseISO(nextMonth.start), 'MMMM'),
            sub: datesLabel(nextMonth.start, nextMonth.end),
            pick: () => onChange({ kind: 'next' }),
          },
        ]
      : []),
    {
      key: 'months',
      kind: 'months' as const,
      name: 'Several months',
      sub: 'Until a month ends',
      pick: () => onChange({ kind: 'months', end: ends.includes(when.end) ? when.end : ends[0] }),
    },
    ...offered.map((s) => ({
      key: s.id,
      kind: 'season' as const,
      name: seasonShortName(s, offered),
      sub: datesLabel(s.start_date, s.end_date),
      pick: () =>
        onChange({ kind: 'season', season: { id: s.id, start: s.start_date, end: s.end_date } }),
    })),
    {
      key: 'own',
      kind: 'own' as const,
      name: 'My own dates',
      sub: 'Any start and end',
      // Starts from the dates already chosen
      pick: () => onChange({ kind: 'own', ...ownDates(draft, periodKey, today) }),
    },
  ];

  return (
    <Box data-tour="goal-when" sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box component="fieldset" sx={{ border: 'none', m: 0, p: 0, minWidth: 0 }}>
        <Box component="legend" sx={{ fontSize: 13, fontWeight: 600, p: 0, mb: 1 }}>
          When
        </Box>
        <Box
          role="radiogroup"
          aria-label="When"
          sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}
        >
          {tiles.map((t) => {
            const checked = when.kind === t.kind && (t.kind !== 'season' || when.season?.id === t.key);
            return (
              <ButtonBase
                key={t.key}
                data-tour={`when-${t.kind}`}
                role="radio"
                aria-checked={checked}
                onClick={t.pick}
                sx={{
                  minHeight: 60,
                  px: checked ? '13px' : '14px',
                  py: 1,
                  borderRadius: '16px',
                  border: checked ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.border}`,
                  bgcolor: COLORS.surface,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  justifyContent: 'center',
                  gap: '2px',
                  textAlign: 'left',
                  color: COLORS.ink,
                  fontFamily: FONTS.body,
                  ...FOCUS,
                }}
              >
                <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                  {t.name}
                </Box>
                <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                  {t.sub}
                </Box>
              </ButtonBase>
            );
          })}
        </Box>
      </Box>

      {when.kind === 'season' && chosen && (
        <Box component="span" data-tour="when-dates" sx={{ fontSize: 13, color: COLORS.muted, lineHeight: 1.45 }}>
          Your admin set these dates. If {seasonBaseName(chosen.name)} moves by a day, this goal moves with it.
        </Box>
      )}

      {when.kind === 'months' && (
        <Box data-tour="when-dates" sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <DateChips
            label="Starts"
            days={when.starts}
            value={when.monthsStart}
            today={today}
            onPick={(monthsStart) => {
              const next = endChoices(monthsStart);
              onChange({ monthsStart, end: next.includes(when.end) ? when.end : next[0] });
            }}
          />
          <DateChips label="Ends" days={ends} value={when.end} today={today} onPick={(end) => onChange({ end })} />
        </Box>
      )}

      {when.kind === 'own' && (
        <Box data-tour="when-dates" sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.25 }}>
          <Field label="Starts">
            <TextInput
              type="date"
              value={when.start}
              onChange={(e) => onChange({ start: e.target.value })}
              sx={{ width: '100%' }}
            />
          </Field>
          <Field label="Ends">
            <TextInput
              type="date"
              value={when.end}
              min={when.start}
              onChange={(e) => onChange({ end: e.target.value })}
              sx={{ width: '100%' }}
            />
          </Field>
        </Box>
      )}
      <FieldError>{error}</FieldError>
    </Box>
  );
}
