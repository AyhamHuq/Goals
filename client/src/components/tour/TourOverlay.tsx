import React, { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { Box, ButtonBase, Typography } from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import { usePractice } from '../../practice/PracticeContext';
import type { Family } from '../../practice/family';
import type { PracticeStore } from '../../practice/store';
import { COLORS, FONTS, RADII } from '../../theme/tokens';
import { CheckIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';
import { markFinished } from './finished';
import type { Box as Rect } from './place';
import { chapters } from './registry';
import type { Chapter } from './types';
import { useTour } from './useTour';

/** Between the app (its sheets are at 1300) and the practice bar (1460) */
const Z = { light: 1350, card: 1450 };
const DIM = 'rgba(31, 29, 26, 0.52)';
/** Over a sheet the page is already behind MUI's own shade */
const DIM_OVER_SHEET = 'rgba(31, 29, 26, 0.3)';
const QUIET = '#D9D5CC';
const TEXT = '#EFEBE3';

const cardSx = { bgcolor: COLORS.ink, color: '#FFFFFF', boxShadow: '0 24px 64px rgba(31,29,26,0.35)', boxSizing: 'border-box', fontFamily: FONTS.body } as const;
const focusSx = { '&.Mui-focusVisible': { outline: '2px solid #FFFFFF', outlineOffset: 2 } } as const;
const quietSx = { height: 44, px: 1.75, borderRadius: RADII.pill, color: QUIET, fontFamily: FONTS.body, fontSize: 14, fontWeight: 600, ...focusSx } as const;
const at = (r: Rect) => ({ left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top });

/** Lights up one part of the screen and dims the rest. Only paint: useTour decides what can be tapped. */
function Light({ lit, radius, ring, ringRadius, compact }: { lit: Rect | null; radius: string; ring: Rect | null; ringRadius: string; compact: boolean }) {
  const dim = compact ? DIM_OVER_SHEET : DIM;
  const paint = { position: 'fixed', pointerEvents: 'none', zIndex: Z.light } as const;
  if (!lit) return <Box aria-hidden="true" sx={{ ...paint, inset: 0, bgcolor: dim }} />;
  const rim = `0 0 0 2px #FFFFFF, 0 0 0 4px ${COLORS.link}`;
  return (
    <>
      <Box aria-hidden="true" sx={paint} style={{ ...at(lit), borderRadius: radius, boxShadow: `${ring ? '' : `${rim}, `}0 0 0 200vmax ${dim}` }} />
      {ring && <Box aria-hidden="true" sx={paint} style={{ ...at(ring), borderRadius: ringRadius, boxShadow: `0 0 0 3px #FFFFFF, 0 0 0 6px ${COLORS.link}` }} />}
    </>
  );
}

function Segments({ done, of }: { done: number; of: number }) {
  return (
    <Box aria-hidden="true" sx={{ display: 'flex', gap: '4px' }}>
      {Array.from({ length: of }, (_, i) => (
        <Box key={i} component="span" sx={{ flex: 1, height: 3, borderRadius: '2px', bgcolor: i < done ? '#FFFFFF' : 'rgba(255,255,255,0.28)' }} />
      ))}
    </Box>
  );
}

function Ending({ chapter }: { chapter: Chapter }) {
  const { visitor, enter, leave } = usePractice();
  const next = chapters[chapters.indexOf(chapter) + 1];
  const memberId = visitor?.id;
  const hasGoals = visitor?.hasGoals ?? false;

  useEffect(() => {
    if (memberId) markFinished(memberId, chapter.id);
  }, [memberId, chapter.id]);

  const wide = { height: 52, borderRadius: RADII.pill, fontFamily: FONTS.body, fontSize: 16, fontWeight: 600, ...focusSx };
  return (
    <>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
        <Box component="span" aria-hidden="true" sx={{ width: 44, height: 44, borderRadius: '14px', bgcolor: COLORS.successTint.bg, color: COLORS.successTint.fg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <CheckIcon size={24} />
        </Box>
        <Typography component="h2" sx={{ fontFamily: FONTS.display, fontSize: 26, fontWeight: 600, lineHeight: 1.15, letterSpacing: '-0.02em' }}>
          {chapter.ending.title}
        </Typography>
        <Typography sx={{ fontSize: 15, lineHeight: 1.5, color: TEXT }}>
          {chapter.ending.text}
          {!hasGoals && ' Ready to do it for real?'}
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <ButtonBase onClick={() => void leave(hasGoals ? '/dashboard' : '/dashboard?new=goal')} sx={{ ...wide, bgcolor: '#FFFFFF', color: COLORS.ink }}>
          {hasGoals ? 'Back to my goals' : 'Set your first real goal'}
        </ButtonBase>
        {next && (
          <ButtonBase onClick={() => void enter(next.id, next.path)} sx={{ ...wide, border: '1px solid rgba(255,255,255,0.4)' }}>
            Next chapter: {next.name}
          </ButtonBase>
        )}
        <ButtonBase onClick={() => void leave('/tour')} sx={quietSx}>
          All chapters
        </ButtonBase>
      </Box>
    </>
  );
}

function Playing({ chapter, store, family }: { chapter: Chapter; store: PracticeStore; family: Family }) {
  const { leave } = usePractice();
  const { host, card, index, step, ended, light, layout, aside, said, next, back, doneBefore, visit } = useTour(chapter, { store, family, leave });
  const isDesktop = useIsDesktop();
  const about = useId();
  if (!host) return null;

  const { steps } = chapter;
  const compact = !!layout?.compact && !isDesktop;
  const forward = !step?.do || doneBefore || light === 'lost' ? 'Next' : 'Skip this step';

  return createPortal(
    <>
      {!aside && (
        <Light lit={layout?.lit ?? null} radius={layout?.radius ?? ''} ring={layout?.ring ?? null} ringRadius={layout?.ringRadius ?? ''} compact={!!layout?.compact} />
      )}
      <Box
        ref={card}
        role="group"
        aria-label="Tour"
        aria-describedby={about}
        tabIndex={-1}
        data-light={light}
        sx={{
          ...cardSx,
          position: 'fixed',
          zIndex: Z.card,
          outline: 'none',
          display: 'flex',
          flexDirection: 'column',
          '@keyframes tour-in': { from: { opacity: 0 }, to: { opacity: 1 } },
          animation: 'tour-in 180ms ease',
          '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
          ...(!ended
            ? { width: compact ? 'min(calc(100vw - 24px), 520px)' : isDesktop ? 380 : 'min(calc(100vw - 38px), 520px)', borderRadius: RADII.card, gap: 1.25, p: compact ? '14px 18px 6px' : '16px 18px 12px' }
            : isDesktop
              ? { width: 440, left: '50%', top: '50%', transform: 'translate(-50%, -50%)', borderRadius: '28px', gap: 2.5, p: '28px 24px 24px' }
              : { left: 0, right: 0, bottom: 0, maxWidth: 560, mx: 'auto', maxHeight: 'calc(100% - var(--app-top) - 8px)', overflowY: 'auto', borderRadius: '28px 28px 0 0', gap: 2.5, p: '28px 24px calc(24px + env(safe-area-inset-bottom, 0px))' }),
        }}
        style={ended ? undefined : { ...(layout?.card ?? { left: 19, bottom: 24 }), visibility: aside ? 'hidden' : undefined }}
      >
        {step ? (
          <>
            <Segments done={index + 1} of={steps.length} />
            <Box id={about} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              <Box component="span" sx={compact ? visuallyHidden : { fontSize: 12, fontWeight: 600, color: QUIET }}>
                {chapter.name}, step {index + 1} of {steps.length}
              </Box>
              <Typography component="h2" sx={{ fontSize: compact ? 16 : 17, fontWeight: 600, lineHeight: 1.3 }}>
                {step.title}
              </Typography>
              <Typography sx={{ fontSize: 14, lineHeight: 1.5, color: TEXT }}>{step.text}</Typography>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
              {index > 0 ? (
                <ButtonBase onClick={back} sx={{ ...quietSx, ml: -1.75 }}>
                  Back
                </ButtonBase>
              ) : (
                <span />
              )}
              {forward === 'Next' ? (
                <ButtonBase onClick={next} sx={{ ...quietSx, px: 2.75, bgcolor: '#FFFFFF', color: COLORS.ink }}>
                  Next
                </ButtonBase>
              ) : (
                <ButtonBase onClick={next} sx={{ ...quietSx, mr: -1.75 }}>
                  Skip this step
                </ButtonBase>
              )}
            </Box>
          </>
        ) : (
          <Box id={about} sx={{ display: 'contents' }} key={visit}>
            <Ending chapter={chapter} />
          </Box>
        )}
      </Box>
      <Box role="status" aria-label="Tour" sx={visuallyHidden}>
        {said}
      </Box>
    </>,
    host,
  );
}

/** The tour of the chapter practice was entered for, over the app. */
export default function TourOverlay() {
  const { chapter: id, store, family } = usePractice();
  const chapter = chapters.find((c) => c.id === id);
  if (!chapter || !store || !family) return null;
  return <Playing chapter={chapter} store={store} family={family} />;
}
