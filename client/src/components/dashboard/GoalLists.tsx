import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { GoalWithProgress } from '../../types';
import { useCategories } from '../../hooks/useCategories';
import { CARD_SX, COLORS, FONTS, REJECTED, SECTION_LABEL_SX, WAITING } from '../../theme/tokens';
import { formatLongDate } from '../../utils/dates';
import { formatPercentage, getMonthlyLabel } from '../../utils/frequency';
import { Pill } from '../shared/ui';
import { TypeBadge } from '../shell/icons';

interface GoalListProps {
  goals: GoalWithProgress[];
  /** The day on screen, YYYY-MM-DD */
  day: string;
  groupId: string | undefined;
  onOpen: (goalId: string) => void;
  /** The goal shown in the desktop detail panel */
  selectedId?: string;
}

/** How a finished goal went, or where an admin's review of it stands. */
function Outcome({ goal }: { goal: GoalWithProgress }) {
  if (goal.status === 'pending') return <Pill bg={WAITING.bg} fg={WAITING.fg}>Waiting</Pill>;
  if (goal.status === 'rejected') return <Pill bg={REJECTED.bg} fg={REJECTED.fg}>Not approved</Pill>;
  if (goal.percentage >= 100) return <Pill bg={COLORS.successTint.bg} fg={COLORS.successTint.fg}>Done</Pill>;
  return <>{formatPercentage(goal.percentage)}</>;
}

function startsIn(goal: GoalWithProgress, day: string): string {
  const days = differenceInCalendarDays(parseISO(goal.start_date), parseISO(day));
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

function GoalList({
  title,
  goals,
  groupId,
  onOpen,
  selectedId,
  when,
  side,
}: Omit<GoalListProps, 'day'> & {
  title: string;
  when: (goal: GoalWithProgress) => string;
  side: (goal: GoalWithProgress) => React.ReactNode;
}) {
  const { data: categories = [] } = useCategories(groupId);
  return (
    <Box component="section" aria-label={title} sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
      <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
        {title}
      </Typography>
      <Box component="ul" sx={{ ...CARD_SX, listStyle: 'none', m: 0, p: 0, overflow: 'hidden', '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
        {goals.map((goal) => (
          <li key={goal.id}>
            <ButtonBase
              onClick={() => onOpen(goal.id)}
              aria-current={goal.id === selectedId ? 'true' : undefined}
              sx={{
                width: '100%',
                minHeight: 64,
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                px: 2,
                py: 1.5,
                textAlign: 'left',
                fontFamily: FONTS.body,
                color: COLORS.ink,
                bgcolor: goal.id === selectedId ? COLORS.heroBg : 'transparent',
                '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: -2 },
              }}
            >
              <TypeBadge icon={categories.find((c) => c.id === goal.category_id)?.icon} size={32} />
              <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                  {goal.title || getMonthlyLabel(goal)}
                </Box>
                <Box component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
                  {[goal.category?.name, when(goal)].filter(Boolean).join(' · ')}
                </Box>
              </Box>
              <Box component="span" sx={{ flexShrink: 0, fontSize: 13, fontWeight: 600, color: COLORS.muted }}>
                {side(goal)}
              </Box>
            </ButtonBase>
          </li>
        ))}
      </Box>
    </Box>
  );
}

/** Goals that start after the day on screen. */
export function ComingUp({ day, ...props }: GoalListProps) {
  // Nothing to list, nothing to fetch
  if (props.goals.length === 0) return null;
  return (
    <GoalList
      {...props}
      title="Coming up"
      when={(g) => `${formatLongDate(g.start_date)} to ${formatLongDate(g.end_date)}`}
      side={(g) => startsIn(g, day)}
    />
  );
}

/** Goals that ended earlier in the month on screen. */
export function EndedThisMonth({ title = 'Ended this month', ...props }: Omit<GoalListProps, 'day'> & { title?: string }) {
  if (props.goals.length === 0) return null;
  return (
    <GoalList
      {...props}
      title={title}
      when={(g) => `ended ${formatLongDate(g.end_date)}`}
      side={(g) => <Outcome goal={g} />}
    />
  );
}
