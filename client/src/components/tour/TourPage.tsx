import React, { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Box, Button, ButtonBase, CircularProgress, Typography } from '@mui/material';
import { useUserContext } from '../../context/UserContext';
import { usePersonalDashboard } from '../../hooks/useDashboard';
import { usePractice } from '../../practice/PracticeContext';
import { CARD_SX, COLORS, FONTS, RADII } from '../../theme/tokens';
import type { PersonalDashboardResponse } from '../../types';
import { localToday } from '../../utils/goalMonth';
import { BackIcon, CheckIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';
import { readFinished } from './finished';
import { chapters } from './registry';
import type { Chapter } from './types';
import { TOUR_FAILED } from './useOpenTour';

const stepCount = (chapter: Chapter) => `${chapter.steps.length} step${chapter.steps.length === 1 ? '' : 's'}`;

/** Set a goal before, even if it is over: then none of this is their first. */
const hadGoals = (d: PersonalDashboardResponse) =>
  d.last_logged_on !== null || [d.goals, d.upcoming, d.ended, d.just_ended ?? []].some((goals) => goals.length > 0);

interface RowProps {
  chapter: Chapter;
  done: boolean;
  busy: boolean;
  onStart: () => void;
  /** Its own card (desktop) rather than a row in a list */
  boxed?: boolean;
}

function ChapterRow({ chapter, done, busy, onStart, boxed }: RowProps) {
  return (
    <ButtonBase
      onClick={onStart}
      sx={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        p: boxed ? '14px 16px' : '12px 16px',
        textAlign: 'left',
        fontFamily: FONTS.body,
        color: COLORS.ink,
        ...(boxed && { ...CARD_SX, borderRadius: '18px', '&:hover': { borderColor: COLORS.control } }),
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: boxed ? 2 : -3 },
      }}
    >
      <Box
        component="span"
        aria-hidden="true"
        sx={{
          width: 36,
          height: 36,
          flexShrink: 0,
          borderRadius: '12px',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: FONTS.display,
          fontSize: 15,
          fontWeight: 600,
          bgcolor: done ? COLORS.successTint.bg : COLORS.bg,
          color: done ? COLORS.successTint.fg : COLORS.ink,
        }}
      >
        {busy ? <CircularProgress size={16} color="inherit" /> : done ? <CheckIcon size={18} /> : chapter.order}
      </Box>
      <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
        <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
          {chapter.name}
        </Box>
        <Box component="span" sx={{ fontSize: 13, lineHeight: 1.4, color: COLORS.muted }}>
          {chapter.line}
        </Box>
      </Box>
      <Box component="span" sx={{ fontSize: 13, fontWeight: 500, color: COLORS.muted, whiteSpace: 'nowrap' }}>
        {done ? 'Done' : stepCount(chapter)}
      </Box>
    </ButtonBase>
  );
}

/** /tour: the chapters, each played in the practice family. */
export default function TourPage() {
  const isDesktop = useIsDesktop();
  const navigate = useNavigate();
  const { selectedUser } = useUserContext();
  const { enter } = usePractice();
  const today = localToday();
  const { data } = usePersonalDashboard(selectedUser?.id, today.slice(0, 7), today);
  const hasGoals = !!data && hadGoals(data);
  const [finished] = useState(() => (selectedUser ? readFinished(selectedUser.id) : []));
  const [starting, setStarting] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const start = async (chapter: Chapter) => {
    if (starting) return;
    setStarting(chapter.id);
    setFailed(null);
    try {
      // The overlay first: practice without it would have a bar and no guide
      await import('./TourOverlay');
      await enter(chapter.id, chapter.path, hasGoals);
    } catch {
      setFailed(chapter.id);
      setStarting(null);
    }
  };

  const row = (chapter: Chapter, boxed = false) => (
    <Box key={chapter.id} component="li" sx={{ listStyle: 'none', ...(!boxed && { '&:not(:last-of-type)': { borderBottom: `1px solid ${COLORS.divider}` } }) }}>
      <ChapterRow chapter={chapter} done={finished.includes(chapter.id)} busy={starting === chapter.id} onStart={() => void start(chapter)} boxed={boxed} />
      {failed === chapter.id && <Box sx={{ px: 2, py: 1.5 }}>{failure}</Box>}
    </Box>
  );
  const failure = (
    <Typography role="alert" sx={{ fontSize: 14, color: COLORS.danger }}>
      {TOUR_FAILED}
    </Typography>
  );

  const toGoals = hasGoals ? '/dashboard' : '/dashboard?new=goal';
  const goalButton = hasGoals ? 'Back to my goals' : 'Set your first real goal';
  const seenEnough = data && (
    <>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <Typography component="h2" sx={{ fontSize: isDesktop ? 16 : 15, fontWeight: 600 }}>
          Seen enough?
        </Typography>
        <Typography sx={{ fontSize: 14, color: isDesktop ? COLORS.heroText : COLORS.muted }}>
          {hasGoals ? 'Your own goals are on Today.' : 'Set a goal of your own and log your first day.'}
        </Typography>
      </Box>
      <Button variant={isDesktop ? 'contained' : 'outlined'} size={isDesktop ? 'medium' : 'large'} onClick={() => navigate(toGoals)}>
        {goalButton}
      </Button>
    </>
  );
  const heading = (
    <>
      <Typography component="h1" variant="h4" sx={{ fontSize: isDesktop ? 34 : 30 }}>
        Take the tour
      </Typography>
      <Typography sx={{ fontSize: 15, lineHeight: 1.5, color: COLORS.muted, maxWidth: '60ch' }}>
        Try every part of the app with a made-up family. Nothing you do there is saved.
      </Typography>
    </>
  );

  if (isDesktop) {
    return (
      <Box sx={{ maxWidth: 920, display: 'flex', flexDirection: 'column', gap: 3.5 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>{heading}</Box>
        <Box component="ul" aria-label="Chapters" sx={{ m: 0, p: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(360px, 100%), 1fr))', gap: 1.5 }}>
          {chapters.map((chapter) => row(chapter, true))}
        </Box>
        {seenEnough && (
          <Box component="section" aria-label="Your own goal" sx={{ bgcolor: COLORS.heroBg, borderRadius: RADII.card, p: '20px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
            {seenEnough}
          </Box>
        )}
      </Box>
    );
  }

  // The first one still to do stands out; the rest can be taken in any order
  const first = chapters.find((c) => !finished.includes(c.id));
  const rest = chapters.filter((c) => c !== first);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Button component={RouterLink} to="/dashboard" variant="text" startIcon={<BackIcon size={20} />} sx={{ alignSelf: 'flex-start', ml: -0.75, px: 0.75, fontSize: 15, '& .MuiButton-startIcon': { ml: 0, mr: 0.5 } }}>
          Today
        </Button>
        {heading}
      </Box>
      {first && (
        <Box component="section" aria-label={first.name} sx={{ bgcolor: COLORS.heroBg, borderRadius: RADII.card, p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.75 }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.heroText }}>
              {first === chapters[0] ? 'Start here' : 'Next'}, {stepCount(first)}
            </Typography>
            <Typography component="h2" sx={{ fontFamily: FONTS.display, fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em' }}>
              {first.name}
            </Typography>
            <Typography sx={{ fontSize: 14, lineHeight: 1.5, color: COLORS.heroText }}>{first.intro ?? `${first.line}.`}</Typography>
          </Box>
          <Button
            variant="contained"
            size="large"
            onClick={() => void start(first)}
            startIcon={starting === first.id ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            Start
          </Button>
          {failed === first.id && failure}
        </Box>
      )}
      {rest.length > 0 && (
        <Box component="section" aria-label="More chapters" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Typography component="h2" sx={{ fontSize: 15, fontWeight: 600 }}>
            {first ? 'Then, in any order' : 'All chapters'}
          </Typography>
          <Box component="ul" sx={{ ...CARD_SX, m: 0, p: 0, overflow: 'hidden' }}>
            {rest.map((chapter) => row(chapter))}
          </Box>
        </Box>
      )}
      {seenEnough && (
        <Box component="section" aria-label="Your own goal" sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {seenEnough}
        </Box>
      )}
    </Box>
  );
}
