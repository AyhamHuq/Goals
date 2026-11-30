import React, { useState } from 'react';
import { Box, ButtonBase, Collapse, Skeleton, Typography } from '@mui/material';
import { format, getDaysInMonth, parseISO } from 'date-fns';
import { useGroupDashboard, usePersonalDashboard } from '../../hooks/useDashboard';
import { usePeriodContext } from '../../context/PeriodContext';
import { useUserContext } from '../../context/UserContext';
import { GoalWithProgress, UserGoalSummary } from '../../types';
import { formatPercentage, getMonthlyLabel } from '../../utils/frequency';
import { PACE_LABEL, paceColor, paceStatus } from '../../utils/pace';
import { CARD_SX, COLORS, FONTS, SECTION_LABEL_SX } from '../../theme/tokens';
import BottomSheet from '../shared/BottomSheet';
import { Figure, InitialAvatar, PaceBar, SegmentedControl } from '../shared/ui';
import GoalDetail from '../progress/GoalDetail';
import ChallengeCard from './ChallengeCard';
import { useIsDesktop } from '../shell/shell';

type View = 'people' | 'type';

interface OpenGoal {
  goal: GoalWithProgress;
  ownerName: string;
}

function avgPercentage(goals: GoalWithProgress[]): number {
  if (!goals.length) return 0;
  return Math.round(goals.reduce((sum, g) => sum + Math.min(g.percentage, 100), 0) / goals.length);
}

const goalTitle = (goal: GoalWithProgress) => goal.title || getMonthlyLabel(goal);

interface CategorySection {
  key: string;
  name: string;
  entries: { user: UserGoalSummary['user']; goal: GoalWithProgress; rank: number }[];
}

/** Everyone's goals grouped by category, best first within each. */
function buildCategoryView(users: UserGoalSummary[]): CategorySection[] {
  const map = new Map<string, { name: string; entries: { user: UserGoalSummary['user']; goal: GoalWithProgress }[] }>();
  for (const { user, goals } of users) {
    for (const goal of goals) {
      const key = goal.category?.id ?? '__none__';
      if (!map.has(key)) map.set(key, { name: goal.category?.name ?? 'Other', entries: [] });
      map.get(key)!.entries.push({ user, goal });
    }
  }
  const sections: CategorySection[] = [];
  for (const [key, section] of map) {
    const sorted = [...section.entries].sort((a, b) => b.goal.percentage - a.goal.percentage);
    let rank = 1;
    sections.push({
      key,
      name: section.name,
      entries: sorted.map((e, i) => {
        if (i > 0 && e.goal.percentage < sorted[i - 1].goal.percentage) rank = i + 1;
        return { ...e, rank };
      }),
    });
  }
  return sections.sort((a, b) => (a.key === '__none__' ? 1 : b.key === '__none__' ? -1 : a.name.localeCompare(b.name)));
}

/** One goal as a labelled bar; opens the goal. */
function GoalRow({ goal, onOpen }: { goal: GoalWithProgress; onOpen: () => void }) {
  const status = paceStatus(goal);
  const color = paceColor(goal);
  return (
    <ButtonBase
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
        <Box component="span" sx={{ fontWeight: 600, color, flexShrink: 0 }}>
          {status ? PACE_LABEL[status] : formatPercentage(goal.percentage)}
        </Box>
      </Box>
      <PaceBar pct={goal.percentage} color={color} height={6} />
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
  isToday,
  onOpenGoal,
}: {
  users: UserGoalSummary[];
  currentUserId: string;
  isToday: boolean;
  onOpenGoal: (o: OpenGoal) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <>
      <Box component="ul" sx={{ ...CARD_SX, listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
        {users.map(({ user, goals }) => {
          const isMe = user.id === currentUserId;
          const name = isMe ? `${user.display_name} (you)` : user.display_name;
          const status = personStatus(goals, isToday);
          const onCount = goals.filter((g) => paceStatus(g) === 'on').length;
          const open = expanded === user.id;
          return (
            <Box component="li" key={user.id}>
              <ButtonBase
                onClick={() => goals.length > 0 && setExpanded(open ? null : user.id)}
                aria-expanded={goals.length > 0 ? open : undefined}
                disabled={goals.length === 0}
                sx={{ width: '100%', display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5, textAlign: 'left', fontFamily: FONTS.body }}
              >
                <InitialAvatar name={user.display_name} color={user.avatar_color} size={40} />
                <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                  <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
                    <Box component="span" sx={{ fontSize: 15, fontWeight: 600, color: COLORS.ink }}>{name}</Box>
                    <Box component="span" sx={{ fontSize: 12, fontWeight: 600, color: status.color }}>{status.text}</Box>
                  </Box>
                  {goals.length > 0 ? (
                    <Box component="span" role="img" aria-label={`${user.display_name}: ${onCount} of ${goals.length} goals on pace`} sx={{ display: 'flex', gap: 0.5 }}>
                      {goals.map((g) => (
                        <Box component="span" key={g.id} sx={{ flex: 1 }}>
                          <PaceBar pct={g.percentage} color={paceColor(g)} height={6} />
                        </Box>
                      ))}
                    </Box>
                  ) : (
                    <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>No goals this month</Box>
                  )}
                </Box>
                <Figure size={18} sx={{ width: 48, textAlign: 'right', color: COLORS.ink }}>
                  {avgPercentage(goals)}%
                </Figure>
              </ButtonBase>
              <Collapse in={open} unmountOnExit>
                <Box sx={{ px: 2, pb: 1.5, pl: 9, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {goals.map((g) => (
                    <GoalRow key={g.id} goal={g} onOpen={() => onOpenGoal({ goal: g, ownerName: user.display_name })} />
                  ))}
                </Box>
              </Collapse>
            </Box>
          );
        })}
      </Box>
      <Typography sx={{ mx: 0.5, fontSize: 12, color: COLORS.muted }}>
        Each bar is one goal. Tap a person to see their goals, then a goal to cheer them on.
      </Typography>
    </>
  );
}

function PeopleGrid({
  users,
  currentUserId,
  isToday,
  onOpenGoal,
}: {
  users: UserGoalSummary[];
  currentUserId: string;
  isToday: boolean;
  onOpenGoal: (o: OpenGoal) => void;
}) {
  return (
    <Box component="section" aria-label="People" sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 2 }}>
      {users.map(({ user, goals }) => {
        const isMe = user.id === currentUserId;
        const status = personStatus(goals, isToday);
        return (
          <Box
            component="article"
            key={user.id}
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
              <Figure size={22}>{avgPercentage(goals)}%</Figure>
            </Box>
            {goals.length > 0 ? (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                {goals.map((g) => (
                  <GoalRow key={g.id} goal={g} onOpen={() => onOpenGoal({ goal: g, ownerName: user.display_name })} />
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

function ByGoalType({ users, onOpenGoal }: { users: UserGoalSummary[]; onOpenGoal: (o: OpenGoal) => void }) {
  const sections = buildCategoryView(users);
  if (sections.length === 0) {
    return <Typography sx={{ py: 4, textAlign: 'center', color: COLORS.muted }}>No goals to compare yet.</Typography>;
  }
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(auto-fill, minmax(380px, 1fr))' }, gap: 3 }}>
      {sections.map((section) => (
        <Box component="section" key={section.key} aria-label={section.name} sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
            {section.name}
          </Typography>
          <Box sx={{ ...CARD_SX, display: 'flex', flexDirection: 'column', '& > * + *': { borderTop: `1px solid ${COLORS.divider}` } }}>
            {section.entries.map(({ user, goal, rank }) => (
              <ButtonBase
                key={goal.id}
                onClick={() => onOpenGoal({ goal, ownerName: user.display_name })}
                sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5, textAlign: 'left', fontFamily: FONTS.body }}
              >
                <Box component="span" sx={{ width: 20, fontSize: 13, fontWeight: 700, color: COLORS.muted, textAlign: 'center' }}>
                  {rank}
                </Box>
                <InitialAvatar name={user.display_name} color={user.avatar_color} size={32} />
                <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                  <Box component="span" sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
                    <Box component="span" sx={{ minWidth: 0 }}>
                      <Box component="span" sx={{ fontSize: 14, fontWeight: 600, color: COLORS.ink, display: 'block' }}>{user.display_name}</Box>
                      <Box component="span" sx={{ fontSize: 12, color: COLORS.muted, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {goalTitle(goal)}
                      </Box>
                    </Box>
                    <Figure size={16} sx={{ color: paceColor(goal), flexShrink: 0 }}>{formatPercentage(goal.percentage)}</Figure>
                  </Box>
                  <PaceBar pct={goal.percentage} color={paceColor(goal)} height={6} />
                </Box>
              </ButtonBase>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export default function GroupDashboard() {
  const { selectedUser } = useUserContext();
  const { periodKey, selectedDay, isToday } = usePeriodContext();
  const isDesktop = useIsDesktop();
  const [view, setView] = useState<View>('people');
  const [openGoal, setOpenGoal] = useState<OpenGoal | null>(null);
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
        { value: 'type', label: 'By goal type' },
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
  } else if (!users.some((u) => u.goals.length > 0)) {
    content = <Typography sx={{ py: 4, textAlign: 'center', color: COLORS.muted }}>No one has set goals for this month yet.</Typography>;
  } else if (view === 'type') {
    content = <ByGoalType users={users} onOpenGoal={setOpenGoal} />;
  } else if (isDesktop) {
    content = <PeopleGrid users={users} currentUserId={currentUserId} isToday={isToday} onOpenGoal={setOpenGoal} />;
  } else {
    content = <PeopleList users={users} currentUserId={currentUserId} isToday={isToday} onOpenGoal={setOpenGoal} />;
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: isDesktop ? 3 : 2, pt: isDesktop ? 0 : 1.5 }}>
      <Box component="header" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Typography component="span" sx={{ fontSize: isDesktop ? 14 : 13, fontWeight: 600, color: COLORS.muted }}>
            {format(monthStart, 'MMMM')} · day {dayNum} of {daysInMonth}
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

      <BottomSheet open={!!openGoal} onClose={() => setOpenGoal(null)} maxWidth="sm" ariaLabel={openGoal ? goalTitle(openGoal.goal) : undefined}>
        {openGoal && (
          <GoalDetail
            goal={openGoal.goal}
            variant="sheet"
            readOnly={openGoal.goal.user_id !== currentUserId}
            ownerName={openGoal.goal.user_id === currentUserId ? undefined : openGoal.ownerName}
            daysElapsed={Math.min(dayNum, daysInMonth)}
            selectedDay={selectedDay}
            onClose={() => setOpenGoal(null)}
          />
        )}
      </BottomSheet>
    </Box>
  );
}
