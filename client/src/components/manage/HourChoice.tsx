import React, { useState } from 'react';
import { Box, ButtonBase, MenuItem, TextField } from '@mui/material';
import { COLORS } from '../../theme/tokens';
import { formatHour } from './format';

const PRESETS = [7, 12, 20];

/** Pick an hour of the day: 7 AM / 12 PM / 8 PM, or Other for any hour. */
export default function HourChoice({
  value,
  onChange,
  disabled = false,
  ariaLabel = 'Reminder time',
}: {
  value: number;
  onChange: (hour: number) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [other, setOther] = useState(!PRESETS.includes(value));
  const chip = (selected: boolean) => ({
    height: 40,
    px: 2,
    flex: '1 1 0',
    minWidth: 64,
    borderRadius: '12px',
    border: selected ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.control}`,
    bgcolor: COLORS.surface,
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: 600,
    opacity: disabled ? 0.5 : 1,
  });

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box role="group" aria-label={ariaLabel} sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
        {PRESETS.map((h) => (
          <ButtonBase
            key={h}
            disabled={disabled}
            aria-pressed={!other && value === h}
            onClick={() => {
              setOther(false);
              onChange(h);
            }}
            sx={chip(!other && value === h)}
          >
            {formatHour(h)}
          </ButtonBase>
        ))}
        <ButtonBase disabled={disabled} aria-pressed={other} onClick={() => setOther(true)} sx={chip(other)}>
          Other
        </ButtonBase>
      </Box>
      {other && (
        <TextField
          select
          size="small"
          label="Hour"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          sx={{ maxWidth: 160 }}
        >
          {Array.from({ length: 24 }, (_, h) => (
            <MenuItem key={h} value={h}>
              {formatHour(h)}
            </MenuItem>
          ))}
        </TextField>
      )}
    </Box>
  );
}
