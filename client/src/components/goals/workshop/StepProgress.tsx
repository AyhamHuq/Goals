import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import { COLORS, FONTS } from '../../../theme/tokens';
import { STEPS, Step } from './useWorkshop';

const LABELS: Record<Step, string> = {
  what: 'What',
  amount: 'How much, by when',
  schedule: 'Schedule',
  review: 'Check your plan',
};

/** Phones: a bar filled up to the current step. */
export function ProgressBar({ step }: { step: Step }) {
  const at = STEPS.indexOf(step);
  return (
    <Box
      role="img"
      aria-label={`Step ${at + 1} of ${STEPS.length}`}
      sx={{
        display: 'grid',
        gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))`,
        gap: '6px',
        width: '100%',
        maxWidth: 560,
        mx: 'auto',
        px: 2.5,
        pt: 0.5,
        boxSizing: 'border-box',
        flexShrink: 0,
      }}
    >
      {STEPS.map((s, i) => (
        <Box key={s} component="span" sx={{ height: 4, borderRadius: '2px', bgcolor: i <= at ? COLORS.ink : COLORS.control }} />
      ))}
    </Box>
  );
}

/** Desktop: the steps down the side, each with what is chosen so far. */
export function StepRail({
  step,
  reached,
  summaries,
  onStep,
}: {
  step: Step;
  /** The furthest step reached: it and those before it can be opened */
  reached: number;
  summaries: Partial<Record<Step, (string | null)[]>>;
  onStep: (step: Step) => void;
}) {
  const at = STEPS.indexOf(step);
  return (
    <Box
      component="nav"
      aria-label="Steps"
      sx={{
        width: 256,
        flexShrink: 0,
        p: '20px 14px',
        boxSizing: 'border-box',
        borderRight: `1px solid ${COLORS.border}`,
        bgcolor: '#F0EEE8',
        display: 'flex',
        flexDirection: 'column',
        gap: 0.5,
      }}
    >
      {STEPS.map((s, i) => {
        const current = i === at;
        const done = i < reached && !current;
        return (
          <ButtonBase
            key={s}
            disabled={i > reached}
            onClick={() => onStep(s)}
            aria-current={current ? 'step' : undefined}
            sx={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'flex-start',
              gap: 1.5,
              p: 1.5,
              borderRadius: '14px',
              border: current ? `2px solid ${COLORS.ink}` : '2px solid transparent',
              bgcolor: current ? COLORS.surface : 'transparent',
              textAlign: 'left',
              color: COLORS.ink,
              fontFamily: FONTS.body,
              '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
            }}
          >
            <Box
              component="span"
              aria-hidden="true"
              sx={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                boxSizing: 'border-box',
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 13,
                fontWeight: 600,
                ...(done
                  ? { bgcolor: COLORS.ink, color: '#FFFFFF' }
                  : { border: `2px solid ${current ? COLORS.ink : '#B9B4AA'}` }),
              }}
            >
              {done ? '✓' : i + 1}
            </Box>
            <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
              <Box component="span" sx={{ fontSize: 14, fontWeight: 600 }}>
                {LABELS[s]}
              </Box>
              {summaries[s]?.map(
                (line) =>
                  line && (
                    <Box key={line} component="span" sx={{ fontSize: 13, color: COLORS.muted, overflowWrap: 'anywhere' }}>
                      {line}
                    </Box>
                  ),
              )}
            </Box>
          </ButtonBase>
        );
      })}
    </Box>
  );
}
