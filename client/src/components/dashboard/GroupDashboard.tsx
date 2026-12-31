import React, { useState } from 'react';
import { Box, ButtonBase, Collapse, Skeleton, Typography } from '@mui/material';
import { format, getDaysInMonth, parseISO } from 'date-fns';
import { useGroupDashboard, usePersonalDashboard } from '../../hooks/useDashboard';
import { useSoFarPeriod } from '../../hooks/useSoFarPeriod';
import { useUserContext } from '../../context/UserContext';
import { GoalWithProgress, UserGoalSummary } from '../../types';
import { formatPercentage, getMonthlyLabel } from '../../utils/frequency';
import { PACE_LABEL, isResting, paceColor, paceStatus } from '../../utils/pace';
import { monthPercentage, monthStats } from '../../utils/goalMonth';
import { CARD_SX, COLORS, FONTS } from '../../theme/tokens';
import BottomSheet from '../shared/BottomSheet';
import { Figure, InitialAvatar, PaceBar, SegmentedControl } from '../shared/ui';
import GoalDetail from '../progress/GoalDetail';
import ChallengeCard from './ChallengeCard';
import GoalTypeRace from './race/GoalTypeRace';
import { useIsDesktop } from '../shell/shell';

type View = 'people' | 'type';

interface OpenGoal {
  goal: GoalWithProgress;
  ownerName: string;
}

const goalTitle = (goal: GoalWithProgress) => goal.title || getMonthlyLabel(goal);

/** The bar of a goal: its share of the month, like the average beside it. */
const barPct = (goal: GoalWithProgress): number => monthPercentage(goal) ?? goal.percentage;

/** Its pace, or once it is over whether it got there. */
function barColor(goal: GoalWithProgress, day: string): string {
  if (goal.end_date >= day) return paceColor(goal, day);
  return barPct(goal) >= 100 ? COLORS.pace.on : COLORS.faint;
}

/** "Layla: 1 of 2 goals on pace, 1 ended" */
function barsLabel(name: string, running: number, onPace: number, ended: number): string {
  const parts = [];
  if (running > 0) parts.push(`${onPace} of ${running} goals on pace`);
  if (ended > 0) parts.push(`${ended} ended`);
  return `${name}: ${parts.join(', ')}`;
}

/** One goal as a labelled bar; opens the goal. */
function GoalRow({ goal, day, onOpen }: { goal: GoalWithProgress; day: string; onOpen: () => void }) {
  const status = paceStatus(goal, day);
  const resting = isResting(goal, day);
  const over = goal.end_date < day;
  const color = barColor(goal, day);
  return (
    <ButtonBase
      data-tour="person-goal"
      data-tour-id={goal.id}
      onClick={onOpen}
      sx={{
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        gap: '5px',
        textAlign: 'left',
        borderRadius: '8px',
        py: 0.5,
        fontFamily: FONTS.body,
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Box component="span" sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, fontSize: 13 }}>
        <Box component="span" sx={{ fontWeight: 500, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {goalTitle(goal)}
        </Box>
        <Box component="span" sx={{ fontWeight: 600, color: resting || over ? COLORS.muted : color, flexShrink: 0 }}>
          {over ? 'Ended' : resting ? 'Rest day' : status ? PACE_LABEL[status] : formatPercentage(goal.percentage)}
        </Box>
      </Box>
      <PaceBar pct={barPct(goal)} color={color} height={6} />
    </ButtonBase>
  );
}

function personStatus(goals: GoalWithProgress[], isToday: boolean) {
  const logged = goals.some((g) => g.day_entry_count > 0);
  return {
    text: logged ? (isToday ? 'Logged today' : 'Logged this day') : isToday ? 'Not yet today' : 'Nothing that day',
    color: logged ? COLORS.pace.on : COLORS.muted,
  };
}

function PeopleList({
  users,
  currentUserId,
  day,
  isToday,
  onOpenGoal,
}: {
  users: UserGoalSummary[];
  currentUserId: string;
  /** The day on screen, YYYY-MM-DD */
  day: string;
  isToday: boolean;
  onOpenGoal: (o: OpenGoal) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <>
      <Box component="ul" sx={{ ...CARD_SX, listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
        {users.map(({ user, goals, ended }) => {
          const isMe = user.id === currentUserId;
          const name = isMe ? `${user.display_name} (you)` : user.display_name;
          const status = personStatus(goals, isToday);
          const onCount = goals.filter((g) => isResting(g, day) || paceStatus(g, day) === 'on').length;
          const open = expanded === user.id;
          // Goals that ended this month count in the average, so they are shown with it
          const shown = [...goals, ...ended];
          return (
            <Box component="li" key={user.id}>
              <ButtonBase
                data-tour="person"
                data-tour-id={user.id}
                onClick={() => shown.length > 0 && setExpanded(open ? null : user.id)}
                aria-expanded={shown.length > 0 ? open : undefined}
                disabled={shown.length === 0}
                sx={{ width: '100%', display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5, textAlign: 'left', fontFamily: FONTS.body }}
              >
                <InitialAvatar name={user.display_name} color={user.avatar_color} size={40} />
                <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                  <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
                    <Box component="span" sx={{ fontSize: 15, fontWeight: 600, color: COLORS.ink }}>{name}</Box>
                    <Box component="span" sx={{ fontSize: 12, fontWeight: 600, color: status.color }}>{status.text}</Box>
                  </Box>
                  {shown.length > 0 ? (
                    <Box component="span" role="img" aria-label={barsLabel(user.display_name, goals.length, onCount, ended.length)} sx={{ display: 'flex', gap: 0.5 }}>
                      {shown.map((g) => (
                        <Box component="span" key={g.id} sx={{ flex: 1 }}>
                          <PaceBar pct={barPct(g)} color={barColor(g, day)} height={6} />
                        </Box>
                      ))}
                    </Box>
                  ) : (
                    <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>No goals this month</Box>
                  )}
                </Box>
                <Figure size={18} sx={{ width: 48, textAlign: 'right', color: COLORS.ink }}>
                  {monthStats(shown).avg}%
                </Figure>
              </ButtonBase>
              <Collapse in={open} unmountOnExit>
                <Box sx={{ px: 2, pb: 1.5, pl: 9, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {shown.map((g) => (
                    <GoalRow key={g.id} goal={g} day={day} onOpen={() => onOpenGoal({ goal: g, ownerName: user.display_name })} />
                  ))}
                </Box>
              </Collapse>
            </Box>
          );
        })}
      </Box>
      <Typography sx={{ mx: 0.5, fontSize: 12, color: COLORS.muted }}>
        Each bar is one goal this month. Tap a person to see their goals, then a goal to cheer them on.
      </Typography>
    </>
  );
}

function PeopleGrid({
  users,
  currentUserId,
  day,
  isToday,
  onOpenGoal,
}: {
  users: UserGoalSummary[];
  currentUserId: string;
  /** The day on screen, YYYY-MM-DD */
  day: string;
  isToday: boolean;
  onOpenGoal: (o: OpenGoal) => void;
}) {
  return (
    <Box component="section" aria-label="People" sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 2 }}>
      {users.map(({ user, goals, ended }) => {
        const isMe = user.id === currentUserId;
        const status = personStatus(goals, isToday);
        const shown = [...goals, ...ended];
        return (
          <Box
            component="article"
            key={user.id}
            data-tour="person"
            data-tour-id={user.id}
            sx={{ ...CARD_SX, border: isMe ? `2px solid ${COLORS.ink}` : CARD_SX.border, p: 2.25, display: 'flex', flexDirection: 'column', gap: 1.75 }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <InitialAvatar name={user.display_name} color={user.avatar_color} size={40} />
              <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                <Typography component="h2" sx={{ fontSize: 15, fontWeight: 600 }}>
                  {isMe ? `${user.display_name} (you)` : user.display_name}
                </Typography>
                <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: status.color }}>
                  {status.text}
                </Typography>
              </Box>
              <Figure size={22}>{monthStats(shown).avg}%</Figure>
            </Box>
            {shown.length > 0 ? (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                {shown.map((g) => (
                  <GoalRow key={g.id} goal={g} day={day} onOpen={() => onOpenGoal({ goal: g, ownerName: user.display_name })} />
                ))}
              </Box>
            ) : (
              <Typography sx={{ fontSize: 13, color: COLORS.muted }}>No goals this month</Typography>
            )}
          </Box>
        );
      })}
    </Box>
  );
}

export default function GroupDashboard() {
  const { selectedUser } = useUserContext();
  const { periodKey, selectedDay, isToday } = useSoFarPeriod();
  const isDesktop = useIsDesktop();
  const [view, setView] = useState<View>('people');
  const [openGoal, setOpenGoal] = useState<OpenGoal | null>(null);
  // Set by the race while it is over a season
  const [seasonEyebrow, setSeasonEyebrow] = useState<string | null>(null);
  const currentUserId = selectedUser?.id ?? '';

  const { data, isLoading, isError } = useGroupDashboard(selectedUser?.group_id, periodKey, selectedDay);
  // The challenge comes with my own dashboard (usually cached from Today)
  const { data: personal } = usePersonalDashboard(selectedUser?.id, periodKey, selectedDay);
  const users = data?.users ?? [];

  const monthStart = parseISO(`${periodKey}-01`);
  const dayNum = Number(selectedDay.slice(8, 10));
  const daysInMonth = getDaysInMonth(monthStart);

  const toggle = (
    <SegmentedControl<View>
      ariaLabel="Group by"
      options={[
        { value: 'people', label: 'People' },
        { value: 'type', label: 'By goal type', tour: 'by-goal-type' },
      ]}
      value={view}
      onChange={setView}
    />
  );

  let content: React.ReactNode;
  if (isError) {
    content = <Typography sx={{ py: 4, textAlign: 'center', color: COLORS.pace.behind, fontWeight: 600 }}>Could not load the family view.</Typography>;
  } else if (isLoading) {
    content = (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} variant="rounded" height={72} sx={{ borderRadius: '20px' }} />
        ))}
      </Box>
    );
  } else if (!users.some((u) => u.goals.length + u.ended.length > 0)) {
    content = <Typography sx={{ py: 4, textAlign: 'center', color: COLORS.muted }}>No one has set goals for this month yet.</Typography>;
  } else if (view === 'type') {
    content = <GoalTypeRace users={users} currentUserId={currentUserId} onSeason={setSeasonEyebrow} />;
  } else if (isDesktop) {
    content = <PeopleGrid users={users} currentUserId={currentUserId} day={selectedDay} isToday={isToday} onOpenGoal={setOpenGoal} />;
  } else {
    content = <PeopleList users={users} currentUserId={currentUserId} day={selectedDay} isToday={isToday} onOpenGoal={setOpenGoal} />;
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: isDesktop ? 3 : 2, pt: isDesktop ? 0 : 1.5 }}>
      <Box component="header" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Typography component="span" sx={{ fontSize: isDesktop ? 14 : 13, fontWeight: 600, color: COLORS.muted }}>
            {seasonEyebrow ?? `${format(monthStart, 'MMMM')} · day ${dayNum} of ${daysInMonth}`}
          </Typography>
          <Typography component="h1" variant="h4" sx={{ fontSize: isDesktop ? 34 : undefined }}>
            Family
          </Typography>
        </Box>
        {isDesktop && toggle}
      </Box>

      {personal?.active_challenge && (
        <ChallengeCard challenge={personal.active_challenge} currentUserId={currentUserId} variant={isDesktop ? 'desktop' : 'mobile'} />
      )}

      {!isDesktop && toggle}

      {content}

      <BottomSheet open={!!openGoal} onClose={() => setOpenGoal(null)} maxWidth="sm" tour="goal-sheet" ariaLabel={openGoal ? goalTitle(openGoal.goal) : undefined}>
        {openGoal && (
          <GoalDetail
            goal={openGoal.goal}
            variant="sheet"
            readOnly={openGoal.goal.user_id !== currentUserId}
            ownerName={openGoal.goal.user_id === currentUserId ? undefined : openGoal.ownerName}
            selectedDay={selectedDay}
            onClose={() => setOpenGoal(null)}
          />
        )}
      </BottomSheet>
    </Box>
  );
}
