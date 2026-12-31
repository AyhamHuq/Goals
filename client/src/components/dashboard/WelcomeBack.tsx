import React, { useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import type { PersonalDashboardResponse } from '../../types';
import { useUpdateGoal } from '../../hooks/useGoals';
import { CARD_SX, COLORS, FONTS } from '../../theme/tokens';
import { fmtValue } from '../../utils/frequency';
import { amountText } from '../../utils/units';
import { PlanRow, buildPlan, daysLeftIn, focusOf } from '../../utils/welcomeBack';
import { isMonthGoal } from '../../utils/goalPlan';
import ProgressLogDialog from '../progress/ProgressLogDialog';
import { useToast } from '../Toast';
import { CheckIcon, ChevronRightIcon } from '../shell/icons';

interface WelcomeBackProps {
  name: string;
  data: PersonalDashboardResponse;
  /** The day on screen (today), YYYY-MM-DD */
  day: string;
  onDismiss: () => void;
}

const NOW_COLOR: Record<PlanRow['kind'], string> = {
  daily: COLORS.pace.on,
  done: COLORS.pace.on,
  reachable: COLORS.ink,
  stretch: COLORS.pace.close,
};

/**
 * Shown before Today after 3 or more days without a log: a fresh plan for the days left in the
 * month, one row per goal (the old daily amount struck through, then the new one), an offer to
 * lower a goal that is out of reach, and one small thing to log. Never blocks: "Keep my plan"
 * goes to Today.
 */
export default function WelcomeBack({ name, data, day, onDismiss }: WelcomeBackProps) {
  const updateGoal = useUpdateGoal();
  const { showToast } = useToast();
  const [logOpen, setLogOpen] = useState(false);
  const [lowered, setLowered] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const ctx = { daysElapsed: data.days_elapsed, daysInMonth: data.days_in_month };
  const daysLeft = daysLeftIn(ctx);
  const month = format(parseISO(`${data.period_key}-01`), 'MMMM');
  const plan = buildPlan(data.goals, day);
  // Longer goals have their own days left, so the month's count would not be theirs
  const oneMonthOnly = data.goals.every(isMonthGoal);
  // The old daily amounts as they were when the screen opened, so a lowered goal still shows them
  const [opening] = useState(() => plan);
  const focus = focusOf(plan, data.goals, day);

  const lower = (row: PlanRow) => {
    if (!row.lowerTo) return;
    setSavingId(row.goalId);
    updateGoal.mutate(
      { id: row.goalId, data: { target_value: row.lowerTo } },
      {
        onSuccess: () => setLowered((l) => ({ ...l, [row.goalId]: true })),
        onError: () => showToast({ message: "Couldn't lower that goal. Try again.", severity: 'error' }),
        onSettled: () => setSavingId(null),
      },
    );
  };

  return (
    <Box sx={{ maxWidth: 560, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 2.5, pt: { xs: 1.5, md: 4 }, pb: 3 }}>
      <Box component="header" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.muted }}>
          {format(parseISO(day), 'EEEE, MMMM d')}
        </Typography>
        <Typography component="h1" sx={{ m: 0, fontFamily: FONTS.display, fontSize: 30, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.15, color: COLORS.ink }}>
          Welcome back, {name}.
        </Typography>
        <Typography sx={{ m: 0, fontSize: 15, lineHeight: 1.5, color: COLORS.muted }}>
          {oneMonthOnly
            ? `Life happens. Here's a fresh plan for the ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left in ${month}, based on where you are now.`
            : "Life happens. Here's a fresh plan, based on where you are now."}
        </Typography>
      </Box>

      <Box component="ul" aria-label="Your plan" data-tour="plan" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        {plan.map((row) => {
          const before = opening.find((r) => r.goalId === row.goalId);
          const wasLowered = lowered[row.goalId];
          const was = wasLowered ? (before?.was ?? row.was) : row.was;
          const showLower = row.kind === 'stretch' && row.lowerTo !== null && !wasLowered;
          return (
            <Box component="li" key={row.goalId} data-tour="plan-row" data-tour-id={row.goalId} sx={{ ...CARD_SX, borderRadius: '18px', p: 1.75, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                <Typography component="span" sx={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 600, color: COLORS.ink }}>
                  {row.name}
                </Typography>
                <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
                  {row.progress}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                {was && (
                  <>
                    <Typography component="s" sx={{ fontSize: 13, color: COLORS.muted }}>
                      {was}
                    </Typography>
                    <Box component="span" sx={{ display: 'inline-flex', color: COLORS.muted }}>
                      <ChevronRightIcon size={14} />
                    </Box>
                  </>
                )}
                <Typography component="span" sx={{ fontFamily: FONTS.display, fontSize: 15, fontWeight: 600, color: NOW_COLOR[row.kind] }}>
                  {row.now}
                </Typography>
              </Box>
              <Typography sx={{ fontSize: 12, color: COLORS.muted }}>
                {wasLowered ? `Lowered. ${row.now === 'Already done' ? 'Already done.' : `${row.now} from here.`}` : row.note}
              </Typography>
              {showLower && (
                <Button
                  size="small"
                  variant="outlined"
                  disabled={savingId === row.goalId}
                  onClick={() => lower(row)}
                  startIcon={savingId === row.goalId ? <CircularProgress size={14} color="inherit" /> : undefined}
                  sx={{ alignSelf: 'flex-start', height: 36 }}
                >
                  Lower to {fmtValue(row.lowerTo!)} {data.goals.find((g) => g.id === row.goalId)?.unit}?
                </Button>
              )}
              {wasLowered && (
                <Typography component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: 13, fontWeight: 600, color: COLORS.successTint.fg }}>
                  <CheckIcon size={14} /> Target lowered
                </Typography>
              )}
            </Box>
          );
        })}
      </Box>

      <Box sx={{ bgcolor: COLORS.successTint.bg, border: `1px solid ${COLORS.successTint.border}`, borderRadius: '18px', p: 1.75, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 700, color: COLORS.successTint.fg }}>Start small today</Typography>
        <Typography sx={{ fontSize: 14, lineHeight: 1.45, color: COLORS.ink }}>
          {focus?.amount ? `${amountText(focus.amount, focus.goal.unit)} counts.` : 'A little today counts.'} The plan above adjusts as you log.
        </Typography>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {focus && (
          <Button variant="contained" fullWidth onClick={() => setLogOpen(true)} sx={{ height: 52, fontSize: 16 }}>
            {focus.amount ? `Log ${amountText(focus.amount, focus.goal.unit)}` : 'Log progress'}
          </Button>
        )}
        <Button variant="outlined" fullWidth onClick={onDismiss} sx={{ height: 44 }}>
          Keep my plan, go to Today
        </Button>
      </Box>

      {focus && (
        <ProgressLogDialog open={logOpen} onClose={() => setLogOpen(false)} goal={focus.goal} initialAmount={focus.amount} />
      )}
    </Box>
  );
}
