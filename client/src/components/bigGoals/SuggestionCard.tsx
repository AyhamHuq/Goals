import React, { useId } from 'react';
import { Box, Checkbox, Typography } from '@mui/material';
import { COLORS } from '../../theme/tokens';
import { TypeBadge } from '../shell/icons';
import { FieldError, TextInput } from '../goals/fields';
import { unitFor } from '../../utils/units';

/** A number box inside a suggestion card. */
function Amount({ label, value, tour, onChange }: { label: string; value: string; tour?: string; onChange: (v: string) => void }) {
  return (
    <TextInput
      data-tour={tour}
      figure
      height={44}
      inputMode="decimal"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      sx={{ width: 68, px: '6px', textAlign: 'center', fontSize: 18 }}
    />
  );
}

export interface SuggestionNumbers {
  amount: string;
  from: string;
  to: string;
}

/** One smaller goal to take or leave: its name, what it counts in, and (when ticked) its numbers. */
export default function SuggestionCard({
  icon,
  heading,
  detail,
  checked,
  onToggle,
  numbers,
  error,
}: {
  icon: string | null;
  heading: string;
  detail: string;
  checked: boolean;
  onToggle: () => void;
  /** Left out for a goal the person filled in themselves */
  numbers?: {
    reading: boolean;
    unit: string;
    /** "a week", "a day" or '' */
    per: string;
    values: SuggestionNumbers;
    onChange: (patch: Partial<SuggestionNumbers>) => void;
  };
  error?: string;
}) {
  const headingId = useId();
  const unit = (n: string) => unitFor(Number(n) || 2, numbers!.unit);
  return (
    <Box
      role="group"
      aria-labelledby={headingId}
      sx={{ bgcolor: COLORS.surface, border: `1px solid ${COLORS.border}`, borderRadius: '18px', p: 1.75 }}
    >
      <Box component="label" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'pointer' }}>
        <TypeBadge icon={icon} size={40} />
        <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Typography id={headingId} component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
            {heading}
          </Typography>
          <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
            {detail}
          </Typography>
        </Box>
        <Checkbox
          checked={checked}
          onChange={onToggle}
          inputProps={{ 'aria-label': heading }}
          sx={{ width: 44, height: 44, mr: -1, color: COLORS.faint, '&.Mui-checked': { color: COLORS.ink } }}
        />
      </Box>
      {checked && numbers && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 1,
            borderTop: `1px solid ${COLORS.divider}`,
            mt: 1.5,
            pt: 1.5,
            fontSize: 14,
            color: COLORS.muted,
          }}
        >
          {numbers.reading ? (
            <>
              <span>From</span>
              <Amount tour="suggestion-from" label={`${heading}: from`} value={numbers.values.from} onChange={(from) => numbers.onChange({ from })} />
              <span>to</span>
              <Amount label={`${heading}: to`} value={numbers.values.to} onChange={(to) => numbers.onChange({ to })} />
              <span>{unit(numbers.values.to)}</span>
            </>
          ) : (
            <>
              <Amount label={`${heading}: amount`} value={numbers.values.amount} onChange={(amount) => numbers.onChange({ amount })} />
              <span>
                {unit(numbers.values.amount)} {numbers.per}
              </span>
            </>
          )}
        </Box>
      )}
      <FieldError>{error}</FieldError>
    </Box>
  );
}
