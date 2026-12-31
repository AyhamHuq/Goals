import React, { useEffect, useRef } from 'react';
import { Box, Slider, Typography } from '@mui/material';
import type { RecentPace } from '../../../../api/goals';
import { CARD_SX, COLORS, FONTS, WAITING } from '../../../../theme/tokens';
import type { PlanGoal } from '../../../../utils/goalPlan';
import Advanced from './Advanced';
import ScheduleCurve from './ScheduleCurve';
import { averageNote, scheduleWords, sliderName } from './describe';
import type { ScheduleDraft } from './scheduleDraft';

const SLIDER_SX = {
  height: 8,
  py: '18px',
  '& .MuiSlider-rail': { opacity: 1, background: `linear-gradient(to right, ${COLORS.faint}, ${COLORS.ink})` },
  '& .MuiSlider-thumb': {
    width: 28,
    height: 28,
    bgcolor: COLORS.surface,
    border: `2px solid ${COLORS.ink}`,
    '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
  },
};

/** "How do you want to get there?": the slider with its curve, and Advanced under it. */
export default function ScheduleStep({
  goal,
  draft,
  unit,
  toBase,
  average,
  error,
  desktop,
  onChange,
}: {
  /** The goal as the draft plans it */
  goal: PlanGoal;
  draft: ScheduleDraft;
  unit: string;
  toBase: number | null;
  average: RecentPace | undefined;
  /** A new object each time "Next" is refused */
  error: { text: string } | null;
  desktop: boolean;
  onChange: (patch: Partial<ScheduleDraft>) => void;
}) {
  const reading = goal.goal_type === 'measurement';
  const slides = reading || goal.frequency_type === 'total';
  const words = scheduleWords(goal, unit);
  const errorRef = useRef<HTMLElement>(null);
  // It sits under everything: on a phone "Next" would seem to do nothing
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'center' });
  }, [error]);
  const note = averageNote(goal, unit, average, toBase);

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: desktop ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
        gap: desktop ? 3 : 2,
        alignItems: 'start',
      }}
    >
      <Box data-tour="schedule-pace" sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <Box sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box aria-live="polite">
            <Typography component="h3" sx={{ m: 0, fontFamily: FONTS.display, fontSize: 20, fontWeight: 600 }}>
              {words.name}
            </Typography>
            <Typography sx={{ fontSize: 14, color: COLORS.muted }}>{words.line}</Typography>
          </Box>
          <ScheduleCurve goal={goal} typed={slides && !reading ? draft.months : null} />
        </Box>
        {slides && (
          <Box data-tour="schedule-slider" sx={{ px: 1.75, borderRadius: '12px' }}>
            <Slider
              min={0}
              max={1}
              step={0.05}
              track={false}
              value={draft.frontLoad}
              // Moving it hands the months back to the slider
              onChange={(_, value) => onChange({ frontLoad: value as number, months: null })}
              getAriaLabel={() => 'How early to do the work, from steady to aggressive'}
              getAriaValueText={(value) => sliderName(value)}
              sx={SLIDER_SX}
            />
            <Box
              data-tour={draft.frontLoad > 0 ? 'schedule-early' : undefined}
              sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 600, mx: -1.75 }}
            >
              <span>Steady</span>
              <span>Aggressive</span>
            </Box>
          </Box>
        )}
        {note && (
          <Typography
            aria-live="polite"
            sx={{
              p: '12px 14px',
              borderRadius: '14px',
              fontSize: 13,
              lineHeight: 1.45,
              bgcolor: note.tone === 'ok' ? COLORS.successTint.bg : WAITING.bg,
              color: note.tone === 'ok' ? COLORS.successTint.fg : WAITING.noticeFg,
            }}
          >
            {note.text}
          </Typography>
        )}
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
        <Advanced goal={goal} draft={draft} unit={unit} onChange={onChange} desktop={desktop} />
        {error && (
          <Typography ref={errorRef} role="alert" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.danger }}>
            {error.text}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
