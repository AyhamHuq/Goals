import React, { useState, useEffect } from 'react';
import { Box, Button, ButtonBase, CircularProgress, IconButton, InputBase, TextField, Typography } from '@mui/material';
import axios from 'axios';
import { format, parseISO } from 'date-fns';
import { GoalWithProgress } from '../../types';
import { useCreateProgress } from '../../hooks/useProgress';
import { useToast } from '../Toast';
import { convertibleUnits, convertUnit } from '../../constants/unitConversions';
import { usePeriodContext } from '../../context/PeriodContext';
import { fmtValue, getMonthlyLabel } from '../../utils/frequency';
import { quickAmounts } from '../../utils/pace';
import { formatShortDate } from '../../utils/dates';
import { COLORS, EYEBROW_SX, FONTS } from '../../theme/tokens';
import BottomSheet from '../shared/BottomSheet';
import { SegmentedControl } from '../shared/ui';
import { CloseIcon } from '../shell/icons';

interface ProgressLogDialogProps {
  open: boolean;
  onClose: () => void;
  goal: GoalWithProgress & { id: string };
  /** The amount the sheet opens with (a notification's or Welcome back's suggestion); default: the goal's usual preset */
  initialAmount?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Log sheet: a big amount, preset chips, an optional note and one clear action. */
export default function ProgressLogDialog({ open, onClose, goal, initialAmount }: ProgressLogDialogProps) {
  const { showToast } = useToast();
  const { selectedDay } = usePeriodContext();
  const isMeasurement = goal.goal_type === 'measurement';
  const categoryUnits = goal.category?.units;
  const availableUnits = convertibleUnits(goal.unit, categoryUnits);
  const presets = quickAmounts(goal, selectedDay);

  const initialValue = () => {
    if (initialAmount !== undefined) return String(initialAmount);
    return isMeasurement ? String(goal.current_value) : presets[1] !== undefined ? String(presets[1]) : '';
  };

  const [value, setValue] = useState<string>(initialValue);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [logUnit, setLogUnit] = useState(goal.unit);
  const createProgress = useCreateProgress();

  useEffect(() => {
    if (open) {
      setValue(initialValue());
      setNote('');
      setError('');
      setLogUnit(goal.unit);
    }
    // Reset only when the sheet opens or the goal changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal.id]);

  const num = parseFloat(value);
  const valid = !isNaN(num) && num > 0;
  // Presets are in the goal's unit; only offer them while logging in that unit
  const showPresets = presets.length > 0 && logUnit === goal.unit;

  const handleSubmit = async () => {
    if (!valid) {
      setError('Enter a positive number');
      return;
    }
    setError('');

    let submittedValue = num;
    let loggedUnit: string | undefined;
    let loggedValue: number | undefined;
    if (logUnit !== goal.unit) {
      submittedValue = convertUnit(num, logUnit, goal.unit, categoryUnits);
      loggedUnit = logUnit;
      loggedValue = num;
    }

    try {
      await createProgress.mutateAsync({
        goal_id: goal.id,
        value: submittedValue,
        logged_for: selectedDay,
        note: note.trim() || undefined,
        logged_unit: loggedUnit,
        logged_value: loggedValue,
      });
      showToast({ message: isMeasurement ? 'Measurement saved' : 'Progress logged', severity: 'success' });
      onClose();
    } catch (err) {
      // The goal's dates can move under an open sheet (another device, a season)
      const outside = axios.isAxiosError(err) && err.response?.data?.error === 'outside_goal_dates';
      const message = outside
        ? `That day is outside this goal's dates (${formatShortDate(goal.start_date)} to ${formatShortDate(goal.end_date)}).`
        : 'Could not save. Try again.';
      showToast({ message, severity: 'error' });
    }
  };

  const title = goal.title || getMonthlyLabel(goal);
  const dayLabel = format(parseISO(selectedDay), 'EEE, MMM d');
  const shown = valid ? fmtValue(round2(num)) : '0';
  const cta = isMeasurement ? `Save ${shown} ${logUnit}` : `Log ${shown} ${logUnit}`;

  return (
    <BottomSheet open={open} onClose={onClose} maxWidth="xs" ariaLabel={`${isMeasurement ? 'Log measurement' : 'Log progress'} for ${title}`}>
      <Box sx={{ px: 2.5, pt: { xs: 1, md: 3 }, pb: 3.5, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <Box component="span" sx={EYEBROW_SX}>
              {goal.category ? `${goal.category.name} · ` : ''}for {dayLabel}
            </Box>
            <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600 }}>
              {title}
            </Typography>
          </Box>
          <IconButton aria-label="Close" onClick={onClose} sx={{ mt: -0.5, mr: -1 }}>
            <CloseIcon size={20} />
          </IconButton>
        </Box>

        {availableUnits.length > 1 && (
          <SegmentedControl
            ariaLabel="Unit"
            size="small"
            options={availableUnits.map((u) => ({ value: u, label: u }))}
            value={logUnit}
            onChange={(u) => {
              setLogUnit(u);
              setValue('');
            }}
            sx={{ alignSelf: 'center' }}
          />
        )}

        <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 1 }}>
          {!isMeasurement && (
            <Box component="span" aria-hidden="true" sx={{ fontFamily: FONTS.display, fontSize: 56, fontWeight: 600, lineHeight: 1 }}>
              +
            </Box>
          )}
          <InputBase
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError('');
            }}
            inputProps={{
              'aria-label': isMeasurement ? `Current ${logUnit}` : `Amount (${logUnit})`,
              inputMode: 'decimal',
              type: 'number',
              step: 'any',
              min: 0,
            }}
            autoFocus
            placeholder="0"
            sx={{
              // The font is set here, on the element the width belongs to: ch is measured from it,
              // so on the inner input alone it came from body text and clipped "30" to "3"
              fontFamily: FONTS.display,
              fontSize: 56,
              fontWeight: 600,
              letterSpacing: '-0.03em',
              lineHeight: 1,
              width: `${Math.max(2, value.length + 1)}ch`,
              maxWidth: 220,
              '& input': {
                p: 0,
                textAlign: 'center',
                MozAppearance: 'textfield',
                '&::-webkit-outer-spin-button, &::-webkit-inner-spin-button': { WebkitAppearance: 'none', m: 0 },
              },
            }}
          />
          <Box component="span" sx={{ fontSize: 17, fontWeight: 600, color: COLORS.muted }}>
            {logUnit}
          </Box>
        </Box>
        {error && (
          <Typography role="alert" sx={{ mt: -1.5, textAlign: 'center', fontSize: 13, color: COLORS.pace.behind }}>
            {error}
          </Typography>
        )}
        {logUnit !== goal.unit && valid && (
          <Typography sx={{ mt: -1.5, textAlign: 'center', fontSize: 12, color: COLORS.muted }}>
            Saved as {fmtValue(round2(convertUnit(num, logUnit, goal.unit, categoryUnits)))} {goal.unit}
          </Typography>
        )}

        {showPresets && (
          <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', flexWrap: 'wrap' }}>
            {presets.map((p) => {
              const selected = !isMeasurement && valid && round2(num) === p;
              const label = isMeasurement ? `${p > 0 ? '+' : '−'}${fmtValue(Math.abs(p))}` : `+${fmtValue(p)}`;
              return (
                <ButtonBase
                  key={p}
                  aria-label={isMeasurement ? `${p > 0 ? 'Up' : 'Down'} ${fmtValue(Math.abs(p))} ${goal.unit}` : `${fmtValue(p)} ${goal.unit}`}
                  aria-pressed={isMeasurement ? undefined : selected}
                  onClick={() =>
                    setValue(String(isMeasurement ? round2((valid ? num : goal.current_value) + p) : p))
                  }
                  sx={{
                    minWidth: 72,
                    height: 44,
                    px: 2,
                    borderRadius: '999px',
                    border: `1px solid ${selected ? COLORS.ink : COLORS.control}`,
                    bgcolor: selected ? COLORS.ink : COLORS.surface,
                    color: selected ? '#FFFFFF' : COLORS.ink,
                    fontFamily: FONTS.body,
                    fontSize: 15,
                    fontWeight: 600,
                  }}
                >
                  {label}
                </ButtonBase>
              );
            })}
          </Box>
        )}

        {isMeasurement && goal.start_value != null && (
          <Typography sx={{ mt: -1, textAlign: 'center', fontSize: 12, color: COLORS.muted }}>
            Started at {fmtValue(goal.start_value)} {goal.unit} · goal {fmtValue(goal.target_value)} {goal.unit}
          </Typography>
        )}

        <TextField
          label="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Surah Al-Kahf after Fajr"
          fullWidth
          InputLabelProps={{ shrink: true }}
          sx={{ '& .MuiOutlinedInput-root': { bgcolor: COLORS.inputBg } }}
        />

        <Button
          variant="contained"
          size="large"
          fullWidth
          onClick={handleSubmit}
          disabled={createProgress.isPending}
          startIcon={createProgress.isPending ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {cta}
        </Button>
      </Box>
    </BottomSheet>
  );
}
