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
import { niceAmount, quickAmounts } from '../../utils/pace';
import { changeDirection, changeText, changeUnitOf, firstChangeUnit, plannedChange, readingName, readingUnits } from '../../utils/readingChanges';
import { formatShortDate } from '../../utils/dates';
import { usePractice } from '../../practice/PracticeContext';
import { COLORS, EYEBROW_SX, FONTS } from '../../theme/tokens';
import BottomSheet from '../shared/BottomSheet';
import { SegmentedControl } from '../shared/ui';
import { CloseIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';

interface ProgressLogDialogProps {
  open: boolean;
  onClose: () => void;
  goal: GoalWithProgress & { id: string };
  /** The amount the sheet opens with (a notification's or Welcome back's suggestion); default: the goal's usual preset */
  initialAmount?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const DIRECTIONS = [
  { value: 'down' as const, label: 'Down', tour: 'log-down' },
  { value: 'up' as const, label: 'Up' },
];

/**
 * Log sheet: a big amount, preset chips, an optional note and one clear action. A latest-reading
 * goal is logged by its reading (a weigh-in) or by a change from the last one (500 calories down).
 */
export default function ProgressLogDialog({ open, onClose, goal, initialAmount }: ProgressLogDialogProps) {
  const { showToast } = useToast();
  const { selectedDay, isFuture } = usePeriodContext();
  const { on: practising } = usePractice();
  const isDesktop = useIsDesktop();
  const isMeasurement = goal.goal_type === 'measurement';
  const categoryUnits = goal.category?.units;
  // How the goal is logged: by its changes once one of its recent entries is one
  const usualChangeUnit = changeUnitOf(goal);
  // A change counts from the start value, so a goal without one takes readings only
  const canChange = isMeasurement && goal.start_value !== null;

  /** What the plan asks for the day in `unit`, as something people would type; 0 when nothing */
  const plannedAmount = (unit: string): number => {
    const amount = Math.abs(plannedChange(goal, selectedDay, unit));
    return amount >= 1 ? niceAmount(amount) : amount > 0 ? Math.max(0.1, Math.round(amount * 10) / 10) : 0;
  };
  /** Half, one and two days of it */
  const changePresets = (unit: string): number[] => {
    const day = plannedAmount(unit);
    if (day < 1) return day > 0 ? [day, round2(day * 2)] : [];
    return Array.from(new Set([niceAmount(day / 2), day, niceAmount(day * 2)]));
  };
  const changeValue = (unit: string) => String(plannedAmount(unit) || '');
  const readingValue = () => (isMeasurement ? String(round2(goal.current_value)) : '');

  const initial = () => {
    if (initialAmount !== undefined) return { byChange: false, unit: goal.unit, value: String(initialAmount) };
    if (canChange && usualChangeUnit) {
      return { byChange: true, unit: usualChangeUnit, value: changeValue(usualChangeUnit) };
    }
    const usual = quickAmounts(goal, selectedDay)[1];
    return { byChange: false, unit: goal.unit, value: isMeasurement ? readingValue() : usual !== undefined ? String(usual) : '' };
  };

  const [byChange, setByChange] = useState(() => initial().byChange);
  const [direction, setDirection] = useState<'up' | 'down'>(() => (changeDirection(goal, selectedDay) < 0 ? 'down' : 'up'));
  const [value, setValue] = useState<string>(() => initial().value);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [logUnit, setLogUnit] = useState(() => initial().unit);
  // The value is a reading to be corrected, not an amount
  const byReading = isMeasurement && !byChange;
  const availableUnits = byChange ? convertibleUnits(goal.unit, categoryUnits) : readingUnits(goal);
  const presets = byChange ? changePresets(logUnit) : quickAmounts(goal, selectedDay);
  const createProgress = useCreateProgress();

  useEffect(() => {
    if (open) {
      const start = initial();
      setByChange(start.byChange);
      setDirection(changeDirection(goal, selectedDay) < 0 ? 'down' : 'up');
      setValue(start.value);
      setLogUnit(start.unit);
      setNote('');
      setError('');
    }
    // Reset only when the sheet opens or the goal changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal.id]);

  const logBy = (mode: 'reading' | 'change') => {
    const unit = mode === 'change' ? (usualChangeUnit ?? firstChangeUnit(goal)) : goal.unit;
    setByChange(mode === 'change');
    setLogUnit(unit);
    setValue(mode === 'change' ? changeValue(unit) : readingValue());
    setError('');
  };

  const num = parseFloat(value);
  const valid = !isNaN(num) && num > 0;
  // Other presets are in the goal's unit; only offer them while logging in that unit
  const showPresets = presets.length > 0 && (byChange || logUnit === goal.unit);
  const change = direction === 'down' ? -num : num;

  const handleSubmit = async () => {
    if (!valid) {
      setError('Enter a positive number');
      return;
    }
    setError('');

    const converted = logUnit !== goal.unit;
    const amount = byChange
      ? { change, logged_unit: logUnit }
      : {
          value: converted ? convertUnit(num, logUnit, goal.unit, categoryUnits) : num,
          logged_unit: converted ? logUnit : undefined,
          logged_value: converted ? num : undefined,
        };

    try {
      await createProgress.mutateAsync({
        goal_id: goal.id,
        ...amount,
        logged_for: selectedDay,
        note: note.trim() || undefined,
      });
      const saved = byReading ? 'Measurement saved' : 'Progress logged';
      showToast({ message: isFuture ? `Logged ahead for ${dayLabel}` : saved, severity: 'success' });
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
  const cta = byChange
    ? `Log ${valid ? changeText(round2(change), logUnit) : `0 ${logUnit}`}`
    : byReading
      ? `Save ${shown} ${logUnit}`
      : `Log ${shown} ${logUnit}`;

  return (
    <BottomSheet open={open} onClose={onClose} maxWidth="xs" tour="log-sheet" ariaLabel={`${isMeasurement ? 'Log measurement' : 'Log progress'} for ${title}`}>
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

        {canChange && (
          <SegmentedControl
            ariaLabel="Log by"
            options={[
              { value: 'reading', label: readingName(goal.unit), tour: 'log-by-reading' },
              { value: 'change', label: 'Change', tour: 'log-by-change' },
            ]}
            value={byChange ? 'change' : 'reading'}
            onChange={logBy}
            sx={{ alignSelf: 'center' }}
          />
        )}

        {availableUnits.length > 1 && (
          <SegmentedControl
            ariaLabel="Unit"
            size="small"
            options={availableUnits.map((u) => ({ value: u, label: u, tour: `log-unit-${u}` }))}
            value={logUnit}
            onChange={(u) => {
              setLogUnit(u);
              setValue(byChange ? changeValue(u) : '');
            }}
            sx={{ alignSelf: 'center' }}
          />
        )}

        {byChange && (
          <SegmentedControl ariaLabel="Direction" options={DIRECTIONS} value={direction} onChange={setDirection} sx={{ alignSelf: 'center' }} />
        )}

        <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 1 }}>
          {!byReading && (
            <Box component="span" aria-hidden="true" sx={{ fontFamily: FONTS.display, fontSize: 56, fontWeight: 600, lineHeight: 1 }}>
              {byChange && direction === 'down' ? '−' : '+'}
            </Box>
          )}
          <InputBase
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError('');
            }}
            data-tour="log-amount"
            inputProps={{
              'aria-label': byReading ? `Current ${logUnit}` : `Amount (${logUnit})`,
              inputMode: 'decimal',
              type: 'number',
              step: 'any',
              min: 0,
            }}
            // On a phone this can bring up the keyboard, over the amounts the tour is talking about
            autoFocus={!practising || isDesktop}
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
        {byChange && valid && (
          <Typography aria-live="polite" sx={{ mt: -1.5, textAlign: 'center', fontSize: 13, color: COLORS.muted }}>
            {round2(goal.current_value)} → {round2(goal.current_value + convertUnit(change, logUnit, goal.unit, categoryUnits))} {goal.unit}
          </Typography>
        )}
        {!byChange && logUnit !== goal.unit && valid && (
          <Typography data-tour="log-converted" sx={{ mt: -1.5, textAlign: 'center', fontSize: 12, color: COLORS.muted }}>
            Saved as {fmtValue(round2(convertUnit(num, logUnit, goal.unit, categoryUnits)))} {goal.unit}
          </Typography>
        )}

        {showPresets && (
          <Box data-tour="log-amounts" sx={{ display: 'flex', gap: 1, justifyContent: 'center', flexWrap: 'wrap' }}>
            {presets.map((p) => {
              const selected = !byReading && valid && round2(num) === p;
              const sign = byReading ? p > 0 : !byChange || direction === 'up';
              const label = `${sign ? '+' : '−'}${fmtValue(Math.abs(p))}`;
              return (
                <ButtonBase
                  key={p}
                  aria-label={byReading ? `${p > 0 ? 'Up' : 'Down'} ${fmtValue(Math.abs(p))} ${goal.unit}` : `${fmtValue(p)} ${logUnit}`}
                  aria-pressed={byReading ? undefined : selected}
                  onClick={() =>
                    setValue(String(byReading ? round2((valid ? num : goal.current_value) + p) : p))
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
          data-tour="log-note"
          label="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Surah Al-Kahf after Fajr"
          fullWidth
          InputLabelProps={{ shrink: true }}
          sx={{ '& .MuiOutlinedInput-root': { bgcolor: COLORS.inputBg } }}
        />

        {isFuture && (
          <Typography sx={{ mb: -1.5, textAlign: 'center', fontSize: 12, color: COLORS.muted }}>
            Logging ahead: this counts on {dayLabel}, not before.
          </Typography>
        )}

        <Button
          data-tour="log-save"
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
