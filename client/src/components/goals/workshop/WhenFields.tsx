import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { COLORS, FONTS } from '../../../theme/tokens';
import { Field, FieldError, TextInput } from '../fields';
import { WhenState, datesLabel, dayLabel, draftRange, endChoices, GoalDraft } from './draft';

const FOCUS = { '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 } };

/** "When": this month, several months (with its end dates) or my own dates. */
export default function WhenFields({
  draft,
  periodKey,
  today,
  onChange,
  error,
}: {
  draft: GoalDraft;
  periodKey: string;
  today: string;
  onChange: (patch: Partial<WhenState>) => void;
  error?: string;
}) {
  const { when } = draft;
  const month = draftRange({ ...draft, when: { ...when, kind: 'month' } }, periodKey);
  const ends = endChoices(today);
  const tiles = [
    {
      kind: 'month' as const,
      // A past month being viewed is named, not called "this month"
      name: periodKey === today.slice(0, 7) ? 'This month' : format(parseISO(month.start), 'MMMM'),
      sub: datesLabel(month.start, month.end),
      pick: () => onChange({ kind: 'month' }),
    },
    {
      kind: 'months' as const,
      name: 'Several months',
      sub: 'Pick an end date',
      pick: () => onChange({ kind: 'months', end: ends.includes(when.end) ? when.end : ends[0] }),
    },
    {
      kind: 'own' as const,
      name: 'My own dates',
      sub: 'Any start and end',
      // Starts from the dates already chosen
      pick: () => onChange({ kind: 'own', ...draftRange(draft, periodKey) }),
    },
  ];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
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
            const checked = when.kind === t.kind;
            return (
              <ButtonBase
                key={t.kind}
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

      {when.kind === 'months' && (
        <Box role="radiogroup" aria-label="End date" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {ends.map((end) => {
            const checked = when.end === end;
            return (
              <ButtonBase
                key={end}
                role="radio"
                aria-checked={checked}
                onClick={() => onChange({ end })}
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
                {dayLabel(end, end.slice(0, 4) !== today.slice(0, 4))}
              </ButtonBase>
            );
          })}
        </Box>
      )}

      {when.kind === 'own' && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.25 }}>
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
