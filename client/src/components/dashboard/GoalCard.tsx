import React from 'react';
import { Box, ButtonBase, Card, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { GoalWithProgress } from '../../types';
import { COLORS, EYEBROW_SX, FONTS, REJECTED, WAITING } from '../../theme/tokens';
import { fmtValue, getMonthlyLabel } from '../../utils/frequency';
import { decisionAttribution, reviewSubject, statusEyebrow } from '../../utils/goalStatus';
import {
  aheadDayText, currentPart, goalFigures, isResting, nextDayText, paceColor, paceDeltaText, paceTickPct, partPct, todayLoggedText,
} from '../../utils/pace';
import { dayChangeText } from '../../utils/readingChanges';
import { monthShareText } from '../../utils/goalMonth';
import { dayOfGoal, goalLength, isMonthGoal } from '../../utils/goalPlan';
import { seasonBaseName } from '../../utils/seasons';
import { Figure, PaceBar, Pill } from '../shared/ui';
import { ClockIcon, LockIcon } from '../shell/icons';
import QuickLogButton from '../progress/QuickLogButton';

interface GoalCardProps {
  goal: GoalWithProgress & { id: string };
  /** Opens the goal's detail (full screen on phones, the side panel on desktop). */
  onOpen: (goalId: string) => void;
  /** The day on screen, YYYY-MM-DD */
  day: string;
  readOnly?: boolean;
  /** Whether the selected day is today (changes "today" wording). */
  isToday?: boolean;
  /** The selected day is ahead of today: show its plan, and call nothing behind */
  future?: boolean;
  /** Highlighted as the goal shown in the desktop detail panel. */
  selected?: boolean;
  variant?: 'mobile' | 'desktop';
  /** Phone, not-approved goals: "Move to a type" */
  onMove?: (goalId: string) => void;
  /** Phone, not-approved goals: "Delete goal" */
  onDelete?: (goalId: string) => void;
  /** On a big goal's own page, where naming it on every card says nothing */
  hideBigGoal?: boolean;
}

/** The disabled "Log" pill of a goal that cannot be logged until an admin approves it. */
function LockedLogButton({ compact }: { compact: boolean }) {
  return (
    <ButtonBase
      disabled
      aria-label="Logging opens after approval"
      onClick={(e) => e.stopPropagation()}
      sx={{
        height: compact ? 40 : 44,
        px: compact ? 1.75 : 1.75,
        gap: 0.75,
        flexShrink: 0,
        borderRadius: '999px',
        border: `1px solid ${COLORS.border}`,
        bgcolor: COLORS.bg,
        color: COLORS.faint,
        fontFamily: FONTS.body,
        fontSize: compact ? 13 : 14,
        fontWeight: 600,
        cursor: 'not-allowed',
      }}
    >
      <LockIcon size={14} />
      Log
    </ButtonBase>
  );
}

/** Empty progress track with diagonal stripes: nothing to measure until the goal is approved. */
function StripedTrack() {
  return (
    <Box
      aria-hidden="true"
      sx={{ height: 8, borderRadius: '4px', background: `repeating-linear-gradient(135deg, ${COLORS.track} 0px, ${COLORS.track} 6px, ${WAITING.stripe} 6px, ${WAITING.stripe} 12px)` }}
    />
  );
}

/** "182" and "/ 300 pages" (or "/ ~900 min" for daily and weekly goals). A reading heads for its part's end. */
function valueParts(goal: GoalWithProgress, day: string): { value: string; target: string } {
  if (goal.goal_type === 'measurement') {
    const target = currentPart(goal, day)?.to ?? goal.target_value;
    return { value: fmtValue(goal.current_value), target: `/ ${fmtValue(target)} ${goal.unit}` };
  }
  const m = goalFigures(goal);
  return {
    value: fmtValue(Math.round(m.current * 10) / 10),
    target: `/ ${m.isApprox ? '~' : ''}${fmtValue(m.target)} ${m.unit}`,
  };
}

const BIG_GOAL_CHARS = 24;

/** A big goal's name, short enough for the line above a title. */
const shortName = (name: string) =>
  name.length > BIG_GOAL_CHARS ? `${name.slice(0, BIG_GOAL_CHARS - 1).trimEnd()}…` : name;

const PARTS = ['First', 'Second', 'Third', 'Last'];

/** "First part, day 41 of 90", for a goal that changes direction. */
function partText(goal: GoalWithProgress, day: string): string | null {
  const part = currentPart(goal, day);
  if (!part) return null;
  const span = { start_date: part.from_date, end_date: part.until };
  const name = part.index === part.count - 1 ? 'Last' : PARTS[part.index];
  return `${name} part, day ${dayOfGoal(span, day)} of ${goalLength(span)}`;
}

/**
 * "Quran", plus the big goal it belongs to ("Running · Sub-20 5K"), until when the part it is in runs
 * ("Weight · until Mar 31"), its season, or for a longer goal where in it the day is ("day 41 of 90").
 */
function eyebrow(goal: GoalWithProgress, day: string, hideBigGoal: boolean): string {
  if (goal.big_goal && !hideBigGoal) {
    return [goal.category?.name, shortName(goal.big_goal.title)].filter(Boolean).join(' · ');
  }
  const part = currentPart(goal, day);
  if (isMonthGoal(goal) && !part && !goal.season) return goal.category?.name ?? '';
  const where = part
    ? `until ${format(parseISO(part.until), 'MMM d')}`
    : goal.season
      ? seasonBaseName(goal.season.name)
      : `day ${dayOfGoal(goal, day)} of ${goalLength(goal)}`;
  return goal.category ? `${goal.category.name} · ${where}` : where[0].toUpperCase() + where.slice(1);
}

function ActiveGoalCard({
  goal,
  onOpen,
  day,
  readOnly = false,
  isToday = true,
  future = false,
  selected = false,
  variant = 'mobile',
  hideBigGoal = false,
}: GoalCardProps) {
  const desktop = variant === 'desktop';
  const color = paceColor(goal, day, { future });
  const tick = paceTickPct(goal, day);
  const delta = paceDeltaText(goal, day, { short: desktop, future });
  const resting = isResting(goal, day);
  const part = currentPart(goal, day);
  const pct = part ? partPct(part, goal.current_value) : goal.percentage;
  // A season goal says where in the season the day is
  const where = goal.season ? `Day ${dayOfGoal(goal, day)} of ${goalLength(goal)}` : monthShareText(goal, day);
  // A goal logged as changes says what the day asks for, or what was logged; so does any goal on a day ahead
  const share = resting
    ? nextDayText(goal, day)
    : (dayChangeText(goal, day, isToday) ?? (future ? aheadDayText(goal, day) : null) ?? partText(goal, day) ?? where);
  const restPill = (
    <Pill bg={COLORS.track} fg={COLORS.muted} sx={{ height: 28, alignSelf: 'flex-start' }}>
      Rest day
    </Pill>
  );
  const above = eyebrow(goal, day, hideBigGoal);
  const title = goal.title || getMonthlyLabel(goal);
  const { value, target } = valueParts(goal, day);

  const heading = (
    <ButtonBase
      aria-pressed={desktop ? selected : undefined}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(goal.id);
      }}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: '2px',
        textAlign: 'left',
        minWidth: 0,
        borderRadius: '8px',
        fontFamily: FONTS.body,
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
      }}
    >
      {above && (
        <Box component="span" sx={EYEBROW_SX}>
          {above}
        </Box>
      )}
      <Box component="span" sx={{ fontSize: desktop ? 15 : 16, fontWeight: 600, lineHeight: 1.3, color: COLORS.ink }}>
        {title}
      </Box>
    </ButtonBase>
  );

  const figure = (
    <Box component="span" sx={{ textAlign: 'right', flexShrink: 0, whiteSpace: 'nowrap' }}>
      <Figure size={desktop ? 20 : 22}>{value}</Figure>
      <Box component="span" sx={{ fontSize: 13, color: COLORS.muted, fontWeight: 500, ml: 0.5 }}>
        {target}
      </Box>
    </Box>
  );

  return (
    <Card
      data-tour="goal-card"
      data-tour-id={goal.id}
      onClick={() => onOpen(goal.id)}
      sx={{
        cursor: 'pointer',
        p: desktop ? '14px 16px' : 2,
        border: selected ? `2px solid ${COLORS.ink}` : undefined,
        display: 'flex',
        flexDirection: 'column',
        gap: desktop ? 1.25 : 1.5,
        '&:hover': { borderColor: selected ? COLORS.ink : COLORS.control },
      }}
    >
      {desktop ? (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
            {heading}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75 }}>
              {figure}
              {!readOnly && <QuickLogButton goal={goal} day={day} compact />}
            </Box>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75 }}>
            <Box sx={{ flex: 1 }}>
              <PaceBar pct={pct} color={color} tickPct={tick} />
            </Box>
            {resting && restPill}
            {delta && (
              <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, color, minWidth: 128, textAlign: 'right', whiteSpace: 'nowrap' }}>
                {delta}
              </Typography>
            )}
          </Box>
          {share && (
            <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
              {share}
            </Typography>
          )}
        </>
      ) : (
        <>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5 }}>
            {heading}
            {figure}
          </Box>
          <PaceBar pct={pct} color={color} tickPct={tick} />
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
              {resting && restPill}
              {delta && (
                <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, color }}>
                  {delta}
                </Typography>
              )}
              <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                {share ?? todayLoggedText(goal, isToday)}
              </Typography>
            </Box>
            {!readOnly && <QuickLogButton goal={goal} day={day} />}
          </Box>
        </>
      )}
    </Card>
  );
}

/** Eyebrow and title of a goal that is waiting or not approved; tapping opens the goal. */
function StatusHeading({ goal, onOpen, desktop, selected }: Pick<GoalCardProps, 'goal' | 'onOpen'> & { desktop: boolean; selected: boolean }) {
  return (
    <ButtonBase
      aria-pressed={desktop ? selected : undefined}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(goal.id);
      }}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: '2px',
        textAlign: 'left',
        minWidth: 0,
        borderRadius: '8px',
        fontFamily: FONTS.body,
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
      }}
    >
      <Box component="span" sx={EYEBROW_SX}>
        {statusEyebrow(goal)}
      </Box>
      <Box component="span" sx={{ fontSize: desktop ? 15 : 16, fontWeight: 600, lineHeight: 1.3, color: COLORS.ink }}>
        {goal.title || getMonthlyLabel(goal)}
      </Box>
    </ButtonBase>
  );
}

/** A goal whose type or unit an admin has not reviewed yet: dashed amber, striped track, Log locked. */
function WaitingGoalCard({ goal, onOpen, selected = false, variant = 'mobile' }: GoalCardProps) {
  const desktop = variant === 'desktop';
  const title = goal.title || getMonthlyLabel(goal);
  return (
    <Card
      component="article"
      data-tour="goal-waiting"
      aria-label={`${title}, waiting for approval`}
      onClick={() => onOpen(goal.id)}
      sx={{
        cursor: 'pointer',
        p: desktop ? '14px 16px' : 2,
        border: selected ? `2px solid ${COLORS.ink}` : `1.5px dashed ${WAITING.border}`,
        display: 'flex',
        flexDirection: 'column',
        gap: desktop ? 1.25 : 1.5,
      }}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: desktop ? 'center' : 'flex-start', gap: 1.5 }}>
        <StatusHeading goal={goal} onOpen={onOpen} desktop={desktop} selected={selected} />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexShrink: 0 }}>
          <Pill bg={WAITING.bg} fg={WAITING.fg} icon={desktop ? undefined : <ClockIcon size={13} />} sx={{ height: 26, px: 1.25, fontSize: 12 }}>
            {desktop ? 'Waiting for approval' : 'Waiting'}
          </Pill>
          {desktop && <LockedLogButton compact />}
        </Box>
      </Box>
      <StripedTrack />
      {!desktop && (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5 }}>
          <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted, lineHeight: 1.4 }}>
            An admin is reviewing {reviewSubject(goal)}. You can log once it&apos;s approved.
          </Typography>
          <LockedLogButton compact={false} />
        </Box>
      )}
    </Card>
  );
}

/** A goal an admin did not approve: rose, with their note, and (on phones) Move / Delete. */
function RejectedGoalCard({ goal, onOpen, readOnly = false, selected = false, variant = 'mobile', onMove, onDelete }: GoalCardProps) {
  const desktop = variant === 'desktop';
  const attribution = decisionAttribution(goal);
  return (
    <Card
      component="article"
      data-tour="goal-not-approved"
      aria-label={`${goal.title || getMonthlyLabel(goal)}, not approved`}
      onClick={() => onOpen(goal.id)}
      sx={{
        cursor: 'pointer',
        p: desktop ? '14px 16px' : 2,
        border: selected ? `2px solid ${COLORS.ink}` : `1px solid ${REJECTED.border}`,
        display: 'flex',
        flexDirection: 'column',
        gap: desktop ? 1.25 : 1.5,
      }}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: desktop ? 'center' : 'flex-start', gap: 1.5 }}>
        <StatusHeading goal={goal} onOpen={onOpen} desktop={desktop} selected={selected} />
        <Pill bg={REJECTED.bg} fg={REJECTED.fg} sx={{ height: 26, px: 1.25, fontSize: 12, flexShrink: 0 }}>
          Not approved
        </Pill>
      </Box>

      {desktop ? (
        <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
          Choose an approved type to keep this goal, or delete it.
        </Typography>
      ) : goal.status_note ? (
        <Box component="blockquote" sx={{ m: 0, p: '10px 12px', borderRadius: '12px', bgcolor: REJECTED.quote, fontSize: 14, lineHeight: 1.45 }}>
          &ldquo;{goal.status_note}&rdquo;
          <Box component="span" sx={{ display: 'block', mt: 0.5, fontSize: 12, color: COLORS.muted }}>
            {attribution}
          </Box>
        </Box>
      ) : (
        <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted, lineHeight: 1.4 }}>
          {goal.status_decided_by ? `${goal.status_decided_by}, admin didn't approve this.` : "An admin didn't approve this."}
        </Typography>
      )}

      {!desktop && !readOnly && (onMove || onDelete) && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
          <ButtonBase
            data-tour="move-start"
            onClick={(e) => {
              e.stopPropagation();
              onMove?.(goal.id);
            }}
            sx={{ height: 44, borderRadius: '22px', bgcolor: COLORS.ink, color: '#FFFFFF', fontSize: 14, fontWeight: 600, fontFamily: FONTS.body, '&:hover': { bgcolor: COLORS.inkHover } }}
          >
            Move to a type
          </ButtonBase>
          <ButtonBase
            onClick={(e) => {
              e.stopPropagation();
              onDelete?.(goal.id);
            }}
            sx={{ height: 44, borderRadius: '22px', border: `1px solid ${COLORS.control}`, bgcolor: COLORS.surface, color: REJECTED.fg, fontSize: 14, fontWeight: 600, fontFamily: FONTS.body }}
          >
            Delete goal
          </ButtonBase>
        </Box>
      )}
    </Card>
  );
}

export default function GoalCard(props: GoalCardProps) {
  if (props.goal.status === 'pending') return <WaitingGoalCard {...props} />;
  if (props.goal.status === 'rejected') return <RejectedGoalCard {...props} />;
  return <ActiveGoalCard {...props} />;
}
