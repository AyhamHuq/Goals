import React, { useState } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import { COLORS } from '../../../../theme/tokens';
import { CloseIcon } from '../../../shell/icons';
import { DashedButton, Field, FieldError, TextInput } from '../../fields';
import { datesLabel } from '../draft';
import { DateRange, ScheduleDraft, addDaysOff } from './scheduleDraft';

/** The server takes this many ranges. */
const MAX_DAYS_OFF = 20;

/** Ranges of days with nothing planned: listed, removable, and one more from two dates. */
export default function DaysOff({
  daysOff,
  adding,
  start,
  end,
  hint,
  onChange,
}: {
  daysOff: DateRange[];
  /** The one being filled in: kept with the draft, so going on without "Add" does not lose it */
  adding: DateRange | null;
  start: string;
  end: string;
  hint: string;
  onChange: (patch: Partial<Pick<ScheduleDraft, 'daysOff' | 'addingOff'>>) => void;
}) {
  const setAdding = (addingOff: DateRange | null) => onChange({ addingOff });
  const [error, setError] = useState<string>();

  const add = () => {
    const added = addDaysOff({ daysOff, addingOff: adding }, { start_date: start, end_date: end });
    if ('problem' in added) return setError(added.problem);
    onChange({ daysOff: added.daysOff, addingOff: null });
    setError(undefined);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box>
        <Typography component="h3" sx={{ fontSize: 14, fontWeight: 600 }}>
          Dates off
        </Typography>
        <Typography sx={{ fontSize: 13, color: COLORS.muted }}>{hint}</Typography>
      </Box>
      {daysOff.map((o) => {
        const label = datesLabel(o.from, o.to);
        return (
          <Box
            key={o.from}
            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', border: `1px solid ${COLORS.control}`, borderRadius: '14px', pl: 1.75, pr: 0.5, py: 0.5, fontSize: 14 }}
          >
            <span>{label}</span>
            <IconButton aria-label={`Remove ${label}`} onClick={() => onChange({ daysOff: daysOff.filter((d) => d !== o) })} sx={{ width: 44, height: 44 }}>
              <CloseIcon size={18} />
            </IconButton>
          </Box>
        );
      })}
      {adding ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.25 }}>
            <Field label="First day off">
              <TextInput type="date" height={44} min={start} max={end} value={adding.from} onChange={(e) => setAdding({ ...adding, from: e.target.value })} />
            </Field>
            <Field label="Last day off">
              <TextInput type="date" height={44} min={adding.from || start} max={end} value={adding.to} onChange={(e) => setAdding({ ...adding, to: e.target.value })} />
            </Field>
          </Box>
          <FieldError>{error}</FieldError>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button variant="contained" onClick={add} sx={{ minHeight: 44 }}>
              Add
            </Button>
            <Button variant="text" onClick={() => { setAdding(null); setError(undefined); }} sx={{ minHeight: 44 }}>
              Cancel
            </Button>
          </Box>
        </Box>
      ) : (
        daysOff.length < MAX_DAYS_OFF && (
          <Box>
            <DashedButton onClick={() => setAdding({ from: '', to: '' })}>+ Add dates off</DashedButton>
          </Box>
        )
      )}
    </Box>
  );
}
