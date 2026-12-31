import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Button, ButtonBase, CircularProgress, IconButton, Skeleton, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { useUserContext } from '../../context/UserContext';
import { usePeriodContext } from '../../context/PeriodContext';
import { usePersonalDashboard } from '../../hooks/useDashboard';
import { useSeasons } from '../../hooks/useSeasons';
import { runningSeason } from '../../utils/seasons';
import { useMarkDayComplete, useUnmarkDayComplete } from '../../hooks/useDailyCompletions';
import { CARD_SX, COLORS, FONTS, SECTION_LABEL_SX } from '../../theme/tokens';
import { useNewMonth, useWelcomeBack } from '../../hooks/useTodayScreens';
import GoalCard from './GoalCard';
import WelcomeBack from './WelcomeBack';
import NewHere from '../tour/NewHere';
import NewMonth from './NewMonth';
import WeekStrip from './WeekStrip';
import { MonthSummaryCard, MonthSummaryTiles } from './MonthSummary';
import GoalDetail from '../progress/GoalDetail';
import DeepLinkLog from './DeepLinkLog';
import BigGoalsStrip from '../bigGoals/BigGoalsStrip';
import { ComingUp, EndedThisMonth } from './GoalLists';
import DeleteGoalDialog from '../goals/DeleteGoalDialog';
import { MoveGoalPanel, MoveSuggestionCard } from '../goals/MoveGoal';
import { isActive } from '../../utils/goalStatus';
import Celebration from '../shared/Celebration';
import { InitialAvatar } from '../shared/ui';
import { CheckIcon, PlusIcon } from '../shell/icons';
import { BOTTOM_TABS_HEIGHT } from '../shell/BottomTabs';
import { useIsDesktop, useShell } from '../shell/shell';

function CardSkeleton() {
  return (
    <Box sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Skeleton variant="text" width="35%" height={16} />
      <Skeleton variant="text" width="65%" height={22} />
      <Skeleton variant="rounded" height={8} />
    </Box>
  );
}

/** "Close out Tuesday" (daily completion); once done it turns green and taps to undo. */
function CloseOutButton({
  weekday,
  done,
  busy,
  onToggle,
  fullWidth,
}: {
  weekday: string;
  done: boolean;
  busy: boolean;
  onToggle: () => void;
  fullWidth?: boolean;
}) {
  return (
    <ButtonBase
      data-tour="close-out"
      onClick={onToggle}
      disabled={busy}
      sx={{
        width: fullWidth ? '100%' : 'auto',
        height: fullWidth ? 52 : 44,
        px: fullWidth ? 2 : 2.25,
        gap: 1,
        borderRadius: '999px',
        fontFamily: FONTS.body,
        fontSize: fullWidth ? 15 : 14,
        fontWeight: 600,
        border: done ? `1px solid ${COLORS.successTint.border}` : 'none',
        bgcolor: done ? COLORS.successTint.bg : COLORS.ink,
        color: done ? COLORS.successTint.fg : '#FFFFFF',
        '&:hover': { bgcolor: done ? COLORS.successTint.bg : COLORS.inkHover },
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
      }}
    >
      {busy ? <CircularProgress size={16} color="inherit" /> : <CheckIcon size={18} />}
      {done ? `${weekday} closed out · tap to undo` : `Close out ${weekday}`}
    </ButtonBase>
  );
}

export default function PersonalDashboard() {
  const { selectedUser } = useUserContext();
  const { selectedDay, setSelectedDay, periodKey, isCurrentPeriod, isToday, isFuture, goToToday } = usePeriodContext();
  const isDesktop = useIsDesktop();
  const shell = useShell();
  const [searchParams, setSearchParams] = useSearchParams();
  const [celebrating, setCelebrating] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const markComplete = useMarkDayComplete();
  const unmarkComplete = useUnmarkDayComplete();

  const { data, isLoading, isError } = usePersonalDashboard(selectedUser?.id, periodKey, selectedDay);
  const goals = data?.goals ?? [];
  const { data: seasons } = useSeasons();
  const season = runningSeason(seasons ?? [], selectedDay);
  const upcoming = data?.upcoming ?? [];
  // A long goal to the 31st is still worth seeing on the 1st
  const justEnded = data?.just_ended ?? [];
  const ended = [...(data?.ended ?? []), ...justEnded];
  const today = format(new Date(), 'yyyy-MM-dd');
  const day = parseISO(selectedDay);
  const weekday = format(day, 'EEEE');
  const dayCompleted = data?.day_completed ?? false;
  // A notification's "Log 12 pages" link: /dashboard?log=<goalId>&amount=<n>
  const deepLinkLog = <DeepLinkLog goals={goals} day={selectedDay} loaded={!!data} future={isFuture} onBackToToday={goToToday} />;

  // DeepLinkLog strips ?log= as it opens the sheet, but the visit still came from that link
  const [fromLogLink, setFromLogLink] = useState(() => searchParams.has('log'));
  if (searchParams.has('log') && !fromLogLink) setFromLogLink(true);

  // The two screens that can come before Today. A notification deep link (?log=) or an open
  // goal is the point of the visit, so neither screen gets in its way.
  const screenContext = {
    meId: selectedUser?.id,
    viewedUserId: selectedUser?.id,
    data,
    day: selectedDay,
    viewingToday: isCurrentPeriod && isToday,
    suppressed: fromLogLink || searchParams.has('goal'),
  };
  const welcomeBack = useWelcomeBack(screenContext);
  const newMonth = useNewMonth(screenContext);
  // New month comes first: a member back after a lapse is setting up the month, and goals made a
  // moment ago need no "Welcome back" plan. Leaving New month also settles this lapse's Welcome back.
  const leaveNewMonth = () => {
    newMonth.dismiss();
    welcomeBack.dismiss();
  };

  const goalParam = searchParams.get('goal');
  const openGoal = (id: string) => setSearchParams({ goal: id });
  const closeGoal = () => setSearchParams({});
  const detailGoal =
    [...goals, ...upcoming, ...ended].find((g) => g.id === goalParam) ?? (isDesktop ? goals[0] : undefined);

  const toggleDone = () => {
    if (!selectedUser) return;
    if (dayCompleted) {
      unmarkComplete.mutate({ userId: selectedUser.id, completedDate: selectedDay });
      return;
    }
    markComplete.mutate(
      { userId: selectedUser.id, completedDate: selectedDay },
      {
        onSuccess: () => {
          setCelebrating(true);
          setTimeout(() => setCelebrating(false), 1000);
        },
      },
    );
  };
  const closeOutBusy = markComplete.isPending || unmarkComplete.isPending;

  if (isError) {
    return (
      <Box sx={{ ...CARD_SX, p: 3, textAlign: 'center' }}>
        <Typography sx={{ fontWeight: 600 }}>Could not load today's goals.</Typography>
        <Typography variant="body2">Check your connection and try again.</Typography>
      </Box>
    );
  }

  if (data && selectedUser && newMonth.show) {
    return (
      <NewMonth
        userId={selectedUser.id}
        groupId={selectedUser.group_id}
        periodKey={newMonth.periodKey}
        day={selectedDay}
        lastMonthGoals={newMonth.lastMonthGoals}
        candidates={newMonth.candidates}
        covered={newMonth.covered}
        onAddGoal={shell.openNewGoal}
        onDismiss={leaveNewMonth}
        onDone={welcomeBack.dismiss}
      />
    );
  }
  if (data && selectedUser && welcomeBack.show) {
    return <WelcomeBack name={selectedUser.display_name} data={data} day={selectedDay} onDismiss={welcomeBack.dismiss} />;
  }

  // Phones show the goal full screen in place of the list
  if (!isDesktop && detailGoal && data) {
    return (
      <>
        <GoalDetail
          goal={detailGoal}
          variant="page"
          selectedDay={selectedDay}
          future={isFuture}
          onBack={closeGoal}
        />
        {deepLinkLog}
      </>
    );
  }

  const weekStrip = (
    <WeekStrip
      userId={selectedUser?.id}
      selectedDay={selectedDay}
      today={today}
      onSelect={setSelectedDay}
      variant={isDesktop ? 'desktop' : 'mobile'}
    />
  );

  // A goal can be set for this month, or for one looked ahead to
  const canAddGoal = isCurrentPeriod || isFuture;
  // Today itself needs no way back to it
  const backToToday = !isToday && (
    <Button data-tour="back-to-today" variant="text" size="small" onClick={goToToday} sx={{ minHeight: 32, my: -0.75, px: 1 }}>
      Back to today
    </Button>
  );

  // Goals that start later or have ended are listed below, so this is only about today
  const hasOtherGoals = upcoming.length > 0 || ended.length > 0;
  const emptyState = (
    <Box sx={{ ...CARD_SX, p: 4, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5, textAlign: 'center' }}>
      <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600 }}>
        {hasOtherGoals ? `No goals running ${isToday ? 'today' : 'that day'}` : `No goals for ${format(day, 'MMMM')} yet`}
      </Typography>
      <Typography variant="body2" sx={{ maxWidth: 300 }}>
        {hasOtherGoals ? 'Set one for the month, or see your other goals below.' : 'Set a goal for the month, then log a little each day.'}
      </Typography>
      {canAddGoal && (
        <Button variant="contained" startIcon={<PlusIcon size={16} />} onClick={shell.openNewGoal} sx={{ mt: 1 }}>
          {hasOtherGoals || data?.last_logged_on ? 'New goal' : 'Create your first goal'}
        </Button>
      )}
    </Box>
  );

  const goalList = (
    <Box component="section" aria-label="Your goals" data-tour="goal-list" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
      <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
        Your goals
      </Typography>
      {isLoading || newMonth.loading ? (
        <>
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </>
      ) : goals.length === 0 ? (
        <>
          {emptyState}
          {isToday && !hasOtherGoals && !data?.last_logged_on && <NewHere />}
        </>
      ) : (
        <>
          {goals.map((goal) => (
            <React.Fragment key={goal.id}>
              <GoalCard
                goal={goal}
                onOpen={openGoal}
                day={selectedDay}
                isToday={isToday}
                future={isFuture}
                variant={isDesktop ? 'desktop' : 'mobile'}
                selected={isDesktop && detailGoal?.id === goal.id}
                onMove={(id) => setMovingId((current) => (current === id ? null : id))}
                onDelete={setDeletingId}
              />
              {!isDesktop && goal.status === 'rejected' && movingId === goal.id && <MoveSuggestionCard goal={goal} />}
            </React.Fragment>
          ))}
          {goals.some(isActive) && (
            <Typography sx={{ mx: 0.5, mt: 0.5, fontSize: 12, color: COLORS.muted, display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box component="span" sx={{ display: 'inline-block', width: 2, height: 14, bgcolor: COLORS.ink, borderRadius: 1 }} />
              The tick marks where you should be by {isToday ? 'today' : format(day, 'MMM d')}.
            </Typography>
          )}
        </>
      )}
    </Box>
  );

  const listProps = {
    day: selectedDay,
    groupId: selectedUser?.group_id,
    onOpen: openGoal,
    selectedId: isDesktop ? detailGoal?.id : undefined,
  };
  const otherGoals = hasOtherGoals && (
    <Box data-tour="other-goals" sx={{ display: 'flex', flexDirection: 'column', gap: isDesktop ? 3 : 2.5, minWidth: 0 }}>
      <ComingUp goals={upcoming} {...listProps} />
      <EndedThisMonth goals={ended} title={justEnded.length > 0 ? 'Recently ended' : undefined} {...listProps} />
    </Box>
  );

  const deleteDialog = deletingId && <DeleteGoalDialog open goalId={deletingId} onClose={() => setDeletingId(null)} onDeleted={() => setMovingId(null)} />;
  const hasActiveGoals = goals.some(isActive);
  // A day that has not happened cannot be closed out
  const showCloseOut = !isLoading && hasActiveGoals && !!selectedUser && !isFuture;
  const closeOut = (
    <CloseOutButton weekday={weekday} done={dayCompleted} busy={closeOutBusy} onToggle={toggleDone} fullWidth={!isDesktop} />
  );

  if (isDesktop) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <Celebration trigger={celebrating} />
        {deleteDialog}
        {deepLinkLog}
        <Box component="header" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2 }}>
          <Box data-tour="day" data-tour-id={selectedDay} sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography data-tour={isFuture ? 'day-ahead' : undefined} component="span" sx={{ fontSize: 14, fontWeight: 600, color: COLORS.muted }}>
                {weekday}
                {data ? ` · day ${data.days_elapsed} of ${data.days_in_month}` : ''}
                {isFuture ? ' · planning ahead' : ''}
              </Typography>
              {backToToday}
            </Box>
            <Typography component="h1" variant="h4" sx={{ fontSize: 34 }}>
              {format(day, 'MMMM d')}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
            {weekStrip}
            {canAddGoal && (
              <Button data-tour="new-goal" variant="outlined" startIcon={<PlusIcon size={16} />} onClick={shell.openNewGoal}>
                New goal
              </Button>
            )}
            {showCloseOut && closeOut}
          </Box>
        </Box>

        {data && hasActiveGoals && <MonthSummaryTiles data={data} season={season} future={isFuture} />}

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3, alignItems: 'flex-start' }}>
          <Box sx={{ flex: '3 1 440px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
            {goalList}
            {otherGoals}
          </Box>
          <Box sx={{ flex: '2 1 360px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, '&:empty': { display: 'none' } }}>
            <BigGoalsStrip userId={selectedUser?.id} />
            {detailGoal &&
              data &&
              (detailGoal.status === 'rejected' ? (
                <MoveGoalPanel key={detailGoal.id} goal={detailGoal} />
              ) : (
                <GoalDetail goal={detailGoal} variant="panel" selectedDay={selectedDay} future={isFuture} />
              ))}
          </Box>
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pb: showCloseOut ? '84px' : 0 }}>
      <Celebration trigger={celebrating} />
      {deleteDialog}
      {deepLinkLog}
      <Box component="header" sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 1.5, pt: 1.5 }}>
        <Box data-tour="day" data-tour-id={selectedDay} sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Typography data-tour={isFuture ? 'day-ahead' : undefined} component="span" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.muted, letterSpacing: '0.02em' }}>
            {weekday}
            {isFuture ? ' · planning ahead' : ''}
          </Typography>
          <Typography component="h1" variant="h4">
            {format(day, 'MMMM d')}
          </Typography>
          {/* Under the date: beside the weekday there is no room for it on a phone */}
          {backToToday && <Box sx={{ alignSelf: 'flex-start', ml: -1, mt: 0.5 }}>{backToToday}</Box>}
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          {canAddGoal && (
            <IconButton
              data-tour="new-goal"
              aria-label="New goal"
              onClick={shell.openNewGoal}
              sx={{ width: 44, height: 44, border: `1px solid ${COLORS.control}`, bgcolor: COLORS.surface, '&:hover': { bgcolor: COLORS.surface } }}
            >
              <PlusIcon size={20} />
            </IconButton>
          )}
          {selectedUser && (
            <ButtonBase
              data-tour="profile"
              aria-label={`Profile and settings for ${selectedUser.display_name}`}
              onClick={shell.openProfile}
              sx={{ borderRadius: '50%' }}
            >
              <InitialAvatar name={selectedUser.display_name} color={selectedUser.avatar_color} size={44} />
            </ButtonBase>
          )}
        </Box>
      </Box>

      {weekStrip}
      {data && hasActiveGoals && <MonthSummaryCard data={data} season={season} future={isFuture} />}
      <BigGoalsStrip userId={selectedUser?.id} />
      {goalList}
      {otherGoals}

      {showCloseOut && (
        <Box
          data-tour-bar
          sx={{
            position: 'fixed',
            left: 0,
            right: 0,
            bottom: `calc(${BOTTOM_TABS_HEIGHT}px + env(safe-area-inset-bottom, 0px))`,
            zIndex: 1099,
            background: `linear-gradient(to bottom, rgba(244,244,240,0) 0px, ${COLORS.bg} 24px)`,
            pt: 3,
            pb: 1.25,
          }}
        >
          <Box sx={{ maxWidth: 560, mx: 'auto', px: 2.5 }}>{closeOut}</Box>
        </Box>
      )}
    </Box>
  );
}
