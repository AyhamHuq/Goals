import React, { useState } from 'react';
import { Box, ButtonBase, TextField, Typography } from '@mui/material';
import { COLORS, FONTS } from '../../theme/tokens';
import { formatHour } from '../manage/format';

function hourOptions() {
  return Array.from({ length: 24 }, (_, h) => (
    <option key={h} value={h}>
      {formatHour(h)}
    </option>
  ));
}

/** "Quiet hours" row: the range as a button ("10 PM – 7 AM") that opens a start and an end picker. */
export default function QuietHoursField({
  start,
  end,
  hint,
  disabled = false,
  onChangeStart,
  onChangeEnd,
}: {
  start: number;
  end: number;
  hint?: string;
  disabled?: boolean;
  onChangeStart: (hour: number) => void;
  onChangeEnd: (hour: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <Box data-tour="quiet-hours" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
      <Box sx={{ flex: 1, minWidth: 140 }}>
        <Typography sx={{ fontSize: 15, fontWeight: 600 }}>Quiet hours</Typography>
        {hint && <Typography sx={{ fontSize: 12, color: COLORS.muted }}>{hint}</Typography>}
      </Box>
      <ButtonBase
        data-tour="quiet-hours-edit"
        onClick={() => setEditing((v) => !v)}
        aria-expanded={editing}
        sx={{
          height: 36,
          px: 1.5,
          borderRadius: '12px',
          border: `1px solid ${COLORS.control}`,
          bgcolor: COLORS.surface,
          fontFamily: FONTS.display,
          fontSize: 13,
          fontWeight: 600,
        }}
      >
        {formatHour(start)} – {formatHour(end)}
      </ButtonBase>
      {editing && (
        <Box sx={{ display: 'flex', gap: 1.5, width: '100%' }}>
          <TextField
            data-tour="quiet-hours-start"
            select
            size="small"
            label="Quiet hours start"
            value={start}
            disabled={disabled}
            onChange={(e) => onChangeStart(Number(e.target.value))}
            SelectProps={{ native: true }}
            sx={{ flex: 1 }}
          >
            {hourOptions()}
          </TextField>
          <TextField
            select
            size="small"
            label="Quiet hours end"
            value={end}
            disabled={disabled}
            onChange={(e) => onChangeEnd(Number(e.target.value))}
            SelectProps={{ native: true }}
            sx={{ flex: 1 }}
          >
            {hourOptions()}
          </TextField>
        </Box>
      )}
    </Box>
  );
}
