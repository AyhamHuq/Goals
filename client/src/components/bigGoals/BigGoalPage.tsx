import React, { useState } from 'react';
import { Box, Button, IconButton, Skeleton, Typography } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { useUserContext } from '../../context/UserContext';
import { usePeriodContext } from '../../context/PeriodContext';
import { useBigGoal, useUpdateBigGoal } from '../../hooks/useBigGoals';
import { CARD_SX, COLORS, EYEBROW_SX, FONTS, SECTION_LABEL_SX } from '../../theme/tokens';
import { BackIcon, CheckIcon, EditIcon, EyeIcon, TrashIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';
import { useToast } from '../Toast';
import Celebration from '../shared/Celebration';
import GoalCard from '../dashboard/GoalCard';
import { ComingUp, EndedThisMonth } from '../dashboard/GoalLists';
import GoalDetail from '../progress/GoalDetail';
import { MoveGoalPanel } from '../goals/MoveGoal';
import GoalFormDialog from '../goals/GoalFormDialog';
import { DashedButton } from '../goals/fields';
import { paceStatus } from '../../utils/pace';
import { isActive } from '../../utils/goalStatus';
import { formatLongDate, formatShortDate } from '../../utils/dates';
import { errorMessage } from '../../utils/apiError';
import BigGoalDialog from './BigGoalDialog';
import { DeleteBigGoalDialog, EditBigGoalDialog } from './BigGoalDialogs';

/** "110 days left", "Due today", "Was due May 31". */
function timeLeft(targetDate: string, today: string): string {
  const days = differenceInCalendarDays(parseISO(targetDate), parseISO(today));
  if (days < 0) return `Was due ${formatShortDate(targetDate)}`;
  if (days === 0) return 'Due today';
  return `${days} ${days === 1 ? 'day' : 'days'} left`;
}

/**
 * One big goal (?big=<id>): why, by when, and its smaller goals with their usual cards (?goal= opens
 * one). Nothing adds the smaller goals up: the person says when it is achieved. Someone else's is
 * read only.
 */
export default function BigGoalPage({ id }: { id: string }) {
  const { selectedUser } = useUserContext();
  const { selectedDay, periodKey, isToday, isFuture } = usePeriodContext();
  const desktop = useIsDesktop();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, isLoading, isError } = useBigGoal(id, selectedDay);
  const update = useUpdateBigGoal();
  const [dialog, setDialog] = useState<'edit' | 'delete' | 'add' | 'split' | null>(null);
  const [celebrating, setCelebrating] = useState(false);

  const back = () => setSearchParams({});
  const openGoal = (goalId: string) => setSearchParams({ big: id, goal: goalId });
  const closeGoal = () => setSearchParams({ big: id });
  const closeDialog = () => setDialog(null);
  const backButton = (
    <IconButton aria-label="Back to Today" onClick={back} sx={{ width: 44, height: 44, ml: -1 }}>
      <BackIcon />
    </IconButton>
  );

  if (isError || isLoading || !data) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, alignItems: 'flex-start' }}>
        {backButton}
        {isError ? (
          <Typography sx={{ fontWeight: 600 }}>Could not load this big goal.</Typography>
        ) : (
          <Skeleton variant="rounded" height={120} sx={{ alignSelf: 'stretch', borderRadius: '20px' }} />
        )}
      </Box>
    );
  }

  const { goals, ...bigGoal } = data;
  const mine = bigGoal.user_id === selectedUser?.id;
  const today = format(new Date(), 'yyyy-MM-dd');
  const running = goals.filter((g) => g.start_date <= selectedDay && g.end_date >= selectedDay);
  const upcoming = goals.filter((g) => g.start_date > selectedDay);
  const ended = goals.filter((g) => g.end_date < selectedDay);
  const paced = running.filter(isActive).map((g) => paceStatus(g, selectedDay)).filter((s) => s !== null);
  const onPace = paced.filter((s) => s === 'on').length;
  const openedGoal = goals.find((g) => g.id === searchParams.get('goal'));
  const achieved = bigGoal.achieved_on;

  if (!desktop && openedGoal) {
    return (
      <GoalDetail
        goal={openedGoal}
        variant="page"
        readOnly={!mine}
        selectedDay={selectedDay}
        future={isFuture}
        onBack={closeGoal}
        backLabel="Back to the big goal"
      />
    );
  }

  const setAchieved = async (day: string | null) => {
    try {
      await update.mutateAsync({ id, data: { achieved_on: day } });
      if (day) {
        setCelebrating(true);
        setTimeout(() => setCelebrating(false), 1000);
      }
    } catch (err) {
      showToast({ message: errorMessage(err, 'Could not save that.'), severity: 'error' });
    }
  };

  const lists = { groupId: selectedUser?.group_id, onOpen: openGoal, selectedId: desktop ? openedGoal?.id : undefined };

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: desktop ? 'flex-start' : 'stretch', gap: 3, pt: desktop ? 0 : 1 }}>
      <Celebration trigger={celebrating} />
      <Box
        sx={{
          flex: '3 1 320px',
          maxWidth: 640,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          // Phones: "Mark as achieved" rests at the bottom of a short page
          ...(!desktop && { minHeight: 'calc(100dvh - 60px - var(--app-top, 0px) - env(safe-area-inset-top, 0px))' }),
        }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          {backButton}
          {mine && (
            <Box sx={{ display: 'flex', gap: 0.5, mr: -1 }}>
              <IconButton aria-label="Edit big goal" onClick={() => setDialog('edit')} sx={{ width: 44, height: 44 }}>
                <EditIcon size={20} />
              </IconButton>
              <IconButton aria-label="Delete big goal" onClick={() => setDialog('delete')} sx={{ width: 44, height: 44 }}>
                <TrashIcon size={20} />
              </IconButton>
            </Box>
          )}
        </Box>

        <Box component="header" data-tour="big-goal-head" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
          <Box component="span" sx={EYEBROW_SX}>
            {bigGoal.target_date ? `Big goal · by ${formatShortDate(bigGoal.target_date)}` : 'Big goal'}
          </Box>
          <Typography component="h1" sx={{ fontFamily: FONTS.display, fontSize: 30, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.15, overflowWrap: 'anywhere' }}>
            {bigGoal.title}
          </Typography>
          {bigGoal.note && <Typography sx={{ fontSize: 15, color: COLORS.muted, overflowWrap: 'anywhere' }}>{bigGoal.note}</Typography>}
        </Box>

        {achieved ? (
          <Box
            sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: '14px 16px', borderRadius: '18px', bgcolor: COLORS.successTint.bg, border: `1px solid ${COLORS.successTint.border}`, color: COLORS.successTint.fg, fontSize: 15, fontWeight: 600 }}
          >
            <CheckIcon size={20} />
            Achieved on {formatLongDate(achieved)}
          </Box>
        ) : (
          (bigGoal.target_date || paced.length > 0) && (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 1, fontSize: 14 }}>
              <Box component="span" sx={{ fontWeight: 600 }}>
                {bigGoal.target_date ? timeLeft(bigGoal.target_date, today) : ''}
              </Box>
              {paced.length > 0 && (
                <Box component="span" sx={{ color: COLORS.muted }}>
                  {onPace} of {paced.length} smaller {paced.length === 1 ? 'goal' : 'goals'} on pace
                  {isFuture ? ` by ${formatShortDate(selectedDay)}` : ''}
                </Box>
              )}
            </Box>
          )
        )}

        {goals.length === 0 ? (
          !achieved && (
            <Box sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
                <Box component="span" sx={{ width: 40, height: 40, flexShrink: 0, borderRadius: '13px', bgcolor: COLORS.segBg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  <EyeIcon size={20} />
                </Box>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <Typography component="h2" sx={{ fontSize: 16, fontWeight: 600 }}>
                    Keeping it in sight
                  </Typography>
                  <Typography sx={{ fontSize: 14, color: COLORS.muted, lineHeight: 1.45 }}>
                    Nothing to log, no reminders, and it doesn&apos;t count in {mine ? 'your' : 'their'} pace.
                  </Typography>
                </Box>
              </Box>
              {mine && (
                <Button variant="outlined" onClick={() => setDialog('split')} sx={{ minHeight: 44 }}>
                  Split it into smaller goals
                </Button>
              )}
            </Box>
          )
        ) : running.length > 0 ? (
          <Box component="section" data-tour="smaller-goals" aria-label="Smaller goals" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
              Smaller goals
            </Typography>
            {running.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                day={selectedDay}
                isToday={isToday}
                future={isFuture}
                onOpen={openGoal}
                readOnly={!mine}
                selected={desktop && openedGoal?.id === goal.id}
                hideBigGoal
              />
            ))}
          </Box>
        ) : (
          mine &&
          !achieved &&
          upcoming.length === 0 && (
            <Typography sx={{ fontSize: 14, color: COLORS.muted, lineHeight: 1.45 }}>
              Its smaller goals have ended. Add the next one, or mark it achieved if you got there.
            </Typography>
          )
        )}
        <ComingUp goals={upcoming} day={selectedDay} {...lists} />
        <EndedThisMonth goals={ended} title="Ended" {...lists} />
        {mine && goals.length > 0 && (
          <Box>
            <DashedButton onClick={() => setDialog('add')}>+ Add a smaller goal</DashedButton>
          </Box>
        )}

        {mine && (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, mt: 'auto', pt: 2 }}>
            <Button data-tour="big-goal-achieved" variant="outlined" size="large" fullWidth disabled={update.isPending} onClick={() => void setAchieved(achieved ? null : today)}>
              {achieved ? 'Undo' : 'Mark as achieved'}
            </Button>
            {!achieved && <Typography sx={{ fontSize: 13, color: COLORS.muted }}>You decide when it&apos;s done.</Typography>}
          </Box>
        )}
      </Box>

      {desktop && openedGoal && (
        <Box sx={{ flex: '2 1 360px', minWidth: 0 }}>
          {mine && openedGoal.status === 'rejected' ? (
            <MoveGoalPanel key={openedGoal.id} goal={openedGoal} />
          ) : (
            <GoalDetail goal={openedGoal} variant="panel" readOnly={!mine} selectedDay={selectedDay} future={isFuture} />
          )}
        </Box>
      )}

      {dialog === 'edit' && <EditBigGoalDialog goal={bigGoal} onClose={closeDialog} />}
      {dialog === 'delete' && <DeleteBigGoalDialog goal={bigGoal} onClose={closeDialog} onDeleted={back} />}
      {dialog === 'split' && (
        <BigGoalDialog userId={bigGoal.user_id} existing={bigGoal} onClose={closeDialog} onSaved={closeDialog} />
      )}
      {dialog === 'add' && (
        <GoalFormDialog
          open
          onClose={closeDialog}
          userId={bigGoal.user_id}
          periodKey={periodKey}
          prefill={{ bigGoalId: id, end: bigGoal.target_date }}
        />
      )}
    </Box>
  );
}
