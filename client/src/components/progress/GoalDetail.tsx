import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  TextField,
  Typography,
} from '@mui/material';
import { differenceInCalendarDays, format, isToday as isTodayDate, isTomorrow, isYesterday, parseISO } from 'date-fns';
import { GoalWithProgress, ProgressEntry } from '../../types';
import { fetchGoalLikes, likeGoal, unlikeGoal } from '../../api/likes';
import { UpdateProgressInput } from '../../api/progress';
import { useProgress, useUpdateProgress, useDeleteProgress } from '../../hooks/useProgress';
import { useUserContext } from '../../context/UserContext';
import { useToast } from '../Toast';
import { convertUnit, convertibleUnits } from '../../constants/unitConversions';
import { changeUnitOf, dayChangeText, entryChangeText, readingName, readingUnits } from '../../utils/readingChanges';
import { amountText } from '../../utils/units';
import { fmtPlanned, fmtValue, getMonthlyLabel } from '../../utils/frequency';
import {
  currentPart, goalFigures, isResting, legOn, paceColor, paceStatus, PaceStatus, progressSeries, projectFinish, shownAmount, shownDelta,
} from '../../utils/pace';
import PhaseList from './PhaseList';
import { formatLongDate, formatShortDate } from '../../utils/dates';
import { canLogOn, goalMonths, localToday } from '../../utils/goalMonth';
import { dayOfGoal, goalLength, isMonthGoal, phaseOn, planCurve, plannedOn, planTotal } from '../../utils/goalPlan';
import { seasonBaseName } from '../../utils/seasons';
import MonthByMonth from './MonthByMonth';
import { COLORS, EYEBROW_SX, SECTION_LABEL_SX } from '../../theme/tokens';
import DeleteGoalDialog from '../goals/DeleteGoalDialog';
import GoalFormDialog from '../goals/GoalFormDialog';
import { decisionAttribution, isActive, reviewSubject, statusEyebrow, toEditableGoal } from '../../utils/goalStatus';
import PaceChart from '../shared/PaceChart';
import { Figure, InitialAvatar, Pill, SegmentedControl } from '../shared/ui';
import { BackIcon, CloseIcon, EditIcon, HeartIcon, PlusIcon, TrashIcon } from '../shell/icons';
import ProgressLogDialog from './ProgressLogDialog';

export interface GoalDetailProps {
  goal: GoalWithProgress & { id: string };
  /** page: full screen on phones; panel: beside the list on desktop; sheet: someone else's goal */
  variant: 'page' | 'panel' | 'sheet';
  /** True for someone else's goal: no editing, but entries can be cheered */
  readOnly?: boolean;
  selectedDay: string;
  /** The selected day is ahead of today: show where the plan has the goal by then */
  future?: boolean;
  /** Owner's name, shown in the sheet header */
  ownerName?: string;
  onBack?: () => void;
  /** The page's back button, when it does not go to Today */
  backLabel?: string;
  onClose?: () => void;
}

const STATUS_PILL: Record<PaceStatus, { bg: string; fg: string }> = {
  on: { bg: COLORS.successTint.bg, fg: COLORS.successTint.fg },
  close: { bg: COLORS.streak.bg, fg: COLORS.pace.close },
  behind: { bg: COLORS.cheer.bg, fg: COLORS.pace.behind },
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function entryDay(loggedFor: string): string {
  const d = parseISO(loggedFor.slice(0, 10));
  if (isTodayDate(d)) return 'Today';
  if (isTomorrow(d)) return 'Tomorrow';
  if (isYesterday(d)) return 'Yesterday';
  return format(d, 'EEE, MMM d');
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function EditEntryRow({
  entry,
  goal,
  onSave,
  onCancel,
}: {
  entry: ProgressEntry;
  goal: GoalWithProgress;
  onSave: (id: string, data: UpdateProgressInput) => void;
  onCancel: () => void;
}) {
  const goalUnit = goal.unit;
  const categoryUnits = goal.category?.units;
  const units = entry.is_change ? convertibleUnits(goalUnit, categoryUnits) : readingUnits(goal);
  // Open in the unit the entry was logged in, when it can still be shown in it
  const named = (name: string) => units.find((u) => u.toLowerCase() === name.toLowerCase());
  const loggedUnit = entry.logged_unit !== null && entry.logged_value !== null ? named(entry.logged_unit) : undefined;
  const isChange = entry.is_change;
  const [unit, setUnit] = useState(loggedUnit ?? (isChange ? entry.logged_unit! : (named(goalUnit) ?? goalUnit)));
  const [direction, setDirection] = useState<'up' | 'down'>(Number(entry.logged_value) < 0 ? 'down' : 'up');
  const [val, setVal] = useState(
    String(round2(isChange ? Math.abs(Number(entry.logged_value)) : Number(loggedUnit ? entry.logged_value : entry.value))),
  );
  const [note, setNote] = useState(entry.note ?? '');
  const inGoalUnit = unit.toLowerCase() === goalUnit.toLowerCase();

  const changeUnit = (next: string) => {
    const n = parseFloat(val);
    setVal(isNaN(n) ? '' : String(round2(convertUnit(n, unit, next, categoryUnits))));
    setUnit(next);
  };

  const save = () => {
    const n = parseFloat(val);
    if (isChange) {
      if (!(n > 0)) return;
      onSave(entry.id, { change: direction === 'down' ? -n : n, logged_unit: unit, note: note.trim() || undefined });
      return;
    }
    onSave(entry.id, {
      value: inGoalUnit ? n : round2(convertUnit(n, unit, goalUnit, categoryUnits)),
      note: note.trim() || undefined,
      logged_unit: inGoalUnit ? null : unit,
      logged_value: inGoalUnit ? null : n,
    });
  };

  return (
    <Box data-tour="entry-form" sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', py: 1 }}>
      {units.length > 1 && (
        <SegmentedControl
          ariaLabel="Unit"
          size="small"
          options={units.map((u) => ({ value: u, label: u }))}
          value={unit}
          onChange={changeUnit}
          sx={{ flexBasis: '100%' }}
        />
      )}
      {isChange && (
        <SegmentedControl
          ariaLabel="Direction"
          size="small"
          options={[{ value: 'down', label: 'Down' }, { value: 'up', label: 'Up' }]}
          value={direction}
          onChange={setDirection}
          sx={{ alignSelf: 'center' }}
        />
      )}
      <TextField
        data-tour="entry-amount"
        size="small"
        type="number"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        label={unit}
        sx={{ width: 104 }}
        inputProps={{ step: 'any', 'aria-label': `Amount (${unit})` }}
      />
      <TextField size="small" value={note} onChange={(e) => setNote(e.target.value)} label="Note" sx={{ flex: 1, minWidth: 120 }} />
      <Button data-tour="entry-save" size="small" variant="contained" onClick={save}>
        Save
      </Button>
      <Button size="small" variant="text" onClick={onCancel}>
        Cancel
      </Button>
    </Box>
  );
}

export default function GoalDetail({
  goal,
  variant,
  readOnly = false,
  selectedDay,
  future = false,
  ownerName,
  onBack,
  backLabel = 'Back to Today',
  onClose,
}: GoalDetailProps) {
  const { selectedUser, users } = useUserContext();
  const currentUserId = selectedUser?.id;
  const { showToast } = useToast();
  const { data: entries = [], isLoading } = useProgress(goal.id);
  const updateProgress = useUpdateProgress();
  const deleteProgress = useDeleteProgress();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteEntryId, setDeleteEntryId] = useState<string | null>(null);
  // null when the edit form is closed; 'schedule' opens it on that step
  const [editGoal, setEditGoal] = useState<'review' | 'schedule' | null>(null);
  const [deleteGoalOpen, setDeleteGoalOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const active = isActive(goal);

  // Cheers ("likes") are stored per goal per day
  const [likesByDate, setLikesByDate] = useState<Record<string, string[]>>({});
  useEffect(() => {
    let cancelled = false;
    setLikesByDate({});
    fetchGoalLikes(goal.id)
      .then((res) => !cancelled && setLikesByDate(res.likes_by_date))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [goal.id]);

  const people = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const nameOf = (id: string) => (id === currentUserId ? 'you' : (people.get(id)?.display_name ?? 'someone'));

  // ── Figures ────────────────────────────────────────────────────────────────
  const isMeasurement = goal.goal_type === 'measurement';
  const categoryUnits = goal.category?.units;
  const base = isMeasurement
    ? { current: goal.current_value, target: goal.target_value, expected: goal.expected_value, unit: goal.unit, isApprox: false }
    : goalFigures(goal);
  const unitOptions = isMeasurement ? readingUnits(goal) : convertibleUnits(base.unit, categoryUnits);
  const canToggleUnit = unitOptions.length > 1;
  const changeUnit = changeUnitOf(goal);
  const [displayUnit, setDisplayUnit] = useState(base.unit);
  useEffect(() => setDisplayUnit(base.unit), [goal.id, base.unit]);
  const conv = (v: number) => convertUnit(v, base.unit, displayUnit, categoryUnits);

  const oneMonth = isMonthGoal(goal);
  const notStarted = selectedDay < goal.start_date;
  const over = selectedDay > goal.end_date;
  const canLog = !readOnly && canLogOn(goal, selectedDay);
  const status = notStarted ? null : paceStatus(goal, selectedDay);
  const color = paceColor(goal, selectedDay, { future });
  const leg = isMeasurement ? legOn(goal, selectedDay) : null;
  const part = currentPart(goal, selectedDay);
  const resting = isResting(goal, selectedDay);
  // The turning points a goal keeps, for the chart
  const turns = [];
  for (let at = part && phaseOn(goal, goal.start_date); at && at.until < goal.end_date; at = phaseOn(goal, nextDay(at.until))) {
    turns.push({ day: dayOfGoal(goal, at.until), value: at.to, label: formatShortDate(at.until) });
  }
  let statusText: string | null = null;
  if (status && base.expected !== null) {
    // Measurement goals that count down (weight loss) are ahead when below the expected value
    const raw = (conv(base.current) - conv(base.expected)) * (leg?.direction === -1 ? -1 : 1);
    const amount = round1(Math.abs(raw));
    // On a day ahead what is short is still to do, not behind
    const short = future ? 'to be on pace' : 'behind';
    statusText = amount === 0 ? 'On pace' : `${fmtValue(amount)} ${raw > 0 ? 'ahead' : short}`;
    if (changeUnit) {
      const delta = shownDelta(goal, selectedDay);
      statusText = delta.amount === 0 ? 'On pace' : `${amountText(delta.amount, delta.unit)} ${delta.ahead ? 'ahead' : short}`;
    }
  }

  const length = goalLength(goal);
  const points = progressSeries(goal, entries, selectedDay);
  // A rate worked out over days that have not happened would mislead
  const projection = over || future ? null : projectFinish(goal, selectedDay);
  const monthName = format(parseISO(goal.start_date), 'MMMM');
  const title = goal.title || getMonthlyLabel(goal);
  const dayLabel = isTodayDate(parseISO(selectedDay)) ? 'Today' : format(parseISO(selectedDay), 'MMM d');

  let caption = 'Log progress to see where this is heading';
  let captionRight = '';
  if (notStarted) {
    const days = differenceInCalendarDays(parseISO(goal.start_date), parseISO(selectedDay));
    caption = days === 1 ? 'Starts tomorrow' : `Starts in ${days} days`;
  } else if (projection?.done || ((over || future) && goal.percentage >= 100)) caption = 'Target reached';
  else if (over) caption = `Ended ${formatLongDate(goal.end_date)}`;
  else if (future && goal.expected_value !== null) {
    caption = `Plan by ${formatShortDate(selectedDay)}: ${fmtValue(round1(goal.expected_value))} ${goal.unit}`;
    const due = isMeasurement ? 0 : plannedOn(goal, selectedDay);
    captionRight = dayChangeText(goal, selectedDay, false) ?? (due > 0 ? `${fmtPlanned(due)} ${goal.unit} that day` : '');
  } else if (part) {
    caption = `${part.direction < 0 ? 'Lower' : 'Higher'} is better until ${formatShortDate(part.until)}`;
    const span = goalLength({ start_date: part.from_date, end_date: part.until });
    captionRight =
      dayChangeText(goal, selectedDay, dayLabel === 'Today') ??
      `${fmtValue(round1((Math.abs(part.to - part.from) / span) * 7))} ${goal.unit} a week`;
  } else if (!oneMonth && goal.on_track) {
    caption = `On course to finish by ${formatShortDate(goal.end_date)}`;
    const due = isMeasurement ? 0 : plannedOn(goal, selectedDay);
    if (due > 0) captionRight = `${fmtPlanned(due)} ${goal.unit} ${dayLabel === 'Today' ? 'today' : `on ${dayLabel}`}`;
  } else if (projection?.onTime) {
    caption = `Finishes around ${formatShortDate(projection.finishDate)}`;
    captionRight = projection.workDay
      ? `at ${fmtValue(round1(projection.workDay.made))} ${goal.unit} each planned day`
      : `at ${fmtValue(round1(projection.perDay))} ${goal.unit} a day`;
  } else if (projection) {
    const { workDay } = projection;
    caption = workDay
      ? `Needs ${fmtValue(round1(workDay.required))} ${goal.unit} each planned day`
      : `Needs ${fmtValue(round1(projection.requiredPerDay))} ${goal.unit} a day to finish`;
    captionRight = workDay ? `now ${fmtValue(round1(workDay.made))}` : `now ${fmtValue(round1(projection.perDay))} a day`;
  }
  const ownPlan = !oneMonth || !!goal.schedule;
  // Someone else's goal carries their name; not every screen that opens one passes it
  const owner = readOnly ? (ownerName ?? people.get(goal.user_id)?.display_name) : undefined;
  const whosePlan = !readOnly ? 'Your plan' : owner ? `${owner}'s plan` : 'Their plan';
  const chartTarget = part ? `${turns.map((t) => fmtValue(t.value)).join(', then ')}, then ` : '';
  const chartLabel =
    `${isMeasurement ? 'Readings' : 'Running total'} by day for ${title}, compared with ` +
    `${!ownPlan ? 'the steady pace' : owner ? whosePlan : whosePlan.toLowerCase()} to reach ${chartTarget}${fmtValue(goal.target_value)} ${goal.unit} by ` +
    `${oneMonth ? `the end of ${monthName}` : formatShortDate(goal.end_date)}. ${caption}.`;
  // A one-month steady goal is a straight line; the rest follow the plan day by day
  const plan = useMemo(() => (ownPlan ? planCurve(goal) : undefined), [goal, ownPlan]);
  const months = goalMonths(goal);
  // A line at the start of each later month, fewer on goals of more than a year
  const monthStep = Math.ceil(months.length / 12);
  const monthLines = months
    .slice(1)
    .filter((_, i) => i % monthStep === 0)
    .map((m) => dayOfGoal(goal, `${m}-01`) - 1);

  // What the eyebrow says about when the goal is
  let when = monthName;
  if (!oneMonth && notStarted) when = `${formatLongDate(goal.start_date)} to ${formatLongDate(goal.end_date)}`;
  else if (!oneMonth && over) when = `ended ${formatLongDate(goal.end_date)}`;
  else if (!oneMonth) when = `day ${dayOfGoal(goal, selectedDay)} of ${length}`;
  if (goal.season && !notStarted && !over) when = seasonBaseName(goal.season.name);

  // ── Actions ────────────────────────────────────────────────────────────────
  const handleCheer = async (date: string) => {
    if (!currentUserId) return;
    const current = likesByDate[date] ?? [];
    const liked = current.includes(currentUserId);
    setLikesByDate((prev) => ({
      ...prev,
      [date]: liked ? current.filter((id) => id !== currentUserId) : [...current, currentUserId],
    }));
    try {
      const result = liked ? await unlikeGoal(goal.id, date) : await likeGoal(goal.id, date);
      setLikesByDate((prev) => ({ ...prev, [date]: result.liked_by }));
    } catch {
      setLikesByDate((prev) => ({ ...prev, [date]: current }));
    }
  };

  const handleSaveEntry = async (id: string, data: UpdateProgressInput) => {
    if (data.change === undefined && !(data.value !== undefined && data.value > 0)) return;
    try {
      await updateProgress.mutateAsync({ id, data });
      showToast({ message: 'Entry updated', severity: 'success' });
    } catch {
      showToast({ message: 'Could not update the entry.', severity: 'error' });
    }
    setEditingId(null);
  };

  const handleDeleteEntry = async (id: string) => {
    try {
      await deleteProgress.mutateAsync(id);
      showToast({ message: 'Entry deleted', severity: 'info' });
    } catch {
      showToast({ message: 'Could not delete the entry.', severity: 'error' });
    }
    setDeleteEntryId(null);
  };

  // ── Pieces ─────────────────────────────────────────────────────────────────
  const unitToggle = canToggleUnit ? (
    <SegmentedControl
      ariaLabel="Show in"
      size="small"
      options={unitOptions.map((u) => ({ value: u, label: u[0].toUpperCase() + u.slice(1) }))}
      value={displayUnit}
      onChange={setDisplayUnit}
      // More units than fit on a line go on to the next
      sx={{ maxWidth: '100%', boxSizing: 'border-box', flexWrap: 'wrap', borderRadius: '19px', '& > button': { whiteSpace: 'nowrap' } }}
    />
  ) : null;
  // Two short names fit between Back and Edit on a 360px phone; more would push Delete off the screen
  const toggleInBar = variant === 'page' && unitOptions.length === 2 && unitOptions.join('').length <= 16;

  const ownerActions = !readOnly ? (
    <Box sx={{ display: 'flex', gap: 0.5 }}>
      {active && (
        <IconButton aria-label="Edit goal" onClick={() => setEditGoal('review')} sx={{ width: 44, height: 44 }}>
          <EditIcon size={20} />
        </IconButton>
      )}
      <IconButton aria-label="Delete goal" onClick={() => setDeleteGoalOpen(true)} sx={{ width: 44, height: 44 }}>
        <TrashIcon size={20} />
      </IconButton>
    </Box>
  ) : null;

  const heading = (level: 'h1' | 'h2') => (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0 }}>
      <Box component="span" sx={EYEBROW_SX}>
        {[ownerName, active ? goal.category?.name : statusEyebrow(goal), when].filter(Boolean).join(' · ')}
      </Box>
      <Typography component={level} sx={{ m: 0, fontSize: variant === 'page' ? 22 : 20, fontWeight: 600, lineHeight: 1.25 }}>
        {title}
      </Typography>
      {!active && (
        <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted, lineHeight: 1.4 }}>
          {goal.status === 'pending'
            ? `An admin is reviewing ${reviewSubject(goal)}. You can log once it's approved.`
            : `Not approved. ${goal.status_note ? `“${goal.status_note}” · ` : ''}${decisionAttribution(goal)}`}
        </Typography>
      )}
    </Box>
  );

  const figures = (
    <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
        <Figure size={variant === 'page' ? 56 : 44} sx={{ lineHeight: 1 }}>
          {fmtValue(round1(conv(base.current)))}
        </Figure>
        <Typography component="span" sx={{ fontSize: 16, fontWeight: 500, color: COLORS.muted }}>
          {/* A goal that changes direction has no single target to be "of" */}
          {part ? displayUnit : `of ${base.isApprox ? '~' : ''}${fmtValue(round1(conv(base.target)))} ${displayUnit}`}
        </Typography>
      </Box>
      {resting && (
        <Pill bg={COLORS.track} fg={COLORS.muted}>
          Rest day
        </Pill>
      )}
      {status && statusText && (
        <Pill
          bg={future && status !== 'on' ? COLORS.track : STATUS_PILL[status].bg}
          fg={future && status !== 'on' ? COLORS.muted : STATUS_PILL[status].fg}
        >
          {statusText}
        </Pill>
      )}
    </Box>
  );

  const chart = (
    <Box
      component="figure"
      data-tour="goal-chart"
      data-tour-id={goal.id}
      sx={{
        m: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 1.25,
        ...(variant === 'panel' ? {} : { bgcolor: COLORS.surface, border: `1px solid ${COLORS.border}`, borderRadius: '20px', p: '16px 16px 12px' }),
      }}
    >
      <Box component="figcaption" sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, fontSize: 13, fontWeight: 600 }}>
        <span>{caption}</span>
        {captionRight && <Box component="span" sx={{ color: COLORS.muted, fontWeight: 500, textAlign: 'right' }}>{captionRight}</Box>}
      </Box>
      <PaceChart
        points={points}
        days={length}
        start={isMeasurement ? (goal.start_value ?? goal.current_value) : 0}
        target={isMeasurement ? goal.target_value : planTotal(goal)}
        plan={plan}
        planLabel={ownPlan ? whosePlan : 'Steady pace'}
        lineLabel={!readOnly ? 'You' : (owner ?? 'Progress')}
        monthLines={oneMonth || part ? [] : monthLines}
        turns={turns}
        color={color}
        // On a longer goal that is on track the plan line already says where it is heading
        projection={!oneMonth && goal.on_track ? null : projection}
        aim={leg ? { value: leg.to, day: dayOfGoal(goal, leg.until) } : undefined}
        ariaLabel={chartLabel}
        labels={{
          start: formatShortDate(goal.start_date),
          today: notStarted || over ? null : dayLabel,
          end: formatShortDate(goal.end_date),
        }}
      />
    </Box>
  );

  // A goal that changes direction is followed part by part, any other long one month by month
  const breakdown = (part || months.length > 1) && (
    <Box
      sx={
        variant === 'panel'
          ? { borderTop: `1px solid ${COLORS.divider}`, pt: 2 }
          : { bgcolor: COLORS.surface, border: `1px solid ${COLORS.border}`, borderRadius: '20px', p: 2 }
      }
    >
      {part ? <PhaseList goal={goal} day={selectedDay} /> : <MonthByMonth
        goal={goal}
        entries={entries}
        day={selectedDay}
        future={future}
        unit={displayUnit}
        show={(v) => fmtValue(round1(conv(isMeasurement ? v : shownAmount(goal, v))))}
        showPlanned={(v) => fmtPlanned(conv(isMeasurement ? v : shownAmount(goal, v)))}
        onSchedule={!readOnly && active ? () => setEditGoal('schedule') : undefined}
      />}
    </Box>
  );

  // The first entry of each day carries that day's cheers
  const seenDates = new Set<string>();
  const today = localToday();
  const entryRows = entries.map((entry) => {
    const date = entry.logged_for.slice(0, 10);
    const showCheers = !seenDates.has(date);
    seenDates.add(date);
    const likers = showCheers ? (likesByDate[date] ?? []) : [];
    const iCheered = !!currentUserId && likers.includes(currentUserId);
    const loggedAhead = date > today;
    const names = likers.map(nameOf).join(', ');
    const converted = entry.logged_unit && entry.logged_unit !== goal.unit && entry.logged_value !== null;
    const reading = `${fmtValue(Number(entry.value))} ${goal.unit}`;
    const amount = entry.is_change
      ? entryChangeText(entry)
      : converted
      ? `${isMeasurement ? '' : '+'}${fmtValue(Number(entry.logged_value))} ${entry.logged_unit}`
      : `${isMeasurement ? '' : '+'}${fmtValue(Number(entry.value))} ${goal.unit}`;
    let meta = ` · ${entryDay(entry.logged_for)}`;
    if (converted || entry.is_change) meta += ` · ${reading}`;
    else if (changeUnit) meta += ` · ${readingName(goal.unit)}`;
    if (loggedAhead) meta += ' · logged ahead';

    if (editingId === entry.id) {
      return (
        <Box key={entry.id} sx={{ px: variant === 'panel' ? 0 : 2 }}>
          <EditEntryRow entry={entry} goal={goal} onSave={handleSaveEntry} onCancel={() => setEditingId(null)} />
        </Box>
      );
    }

    return (
      <Box key={entry.id} data-tour="entry" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: variant === 'panel' ? 0 : 2, py: 1.5 }}>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
            {amount}
            <Box component="span" sx={{ fontWeight: 500, color: COLORS.muted, fontSize: 13 }}>
              {meta}
            </Box>
          </Typography>
          <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
            {entry.note || 'No note'}
          </Typography>
        </Box>

        {showCheers && readOnly && currentUserId && !loggedAhead && (
          <ButtonBase
            data-tour="cheer"
            onClick={() => handleCheer(date)}
            aria-pressed={iCheered}
            aria-label={
              iCheered
                ? 'Remove your cheer'
                : likers.length > 0
                  ? `Cheered by ${names}. Add your cheer`
                  : 'Add a cheer'
            }
            sx={{
              height: 44,
              minWidth: 44,
              px: likers.length > 0 ? 1.25 : 0,
              gap: 0.5,
              borderRadius: '22px',
              border: `1px solid ${likers.length > 0 ? COLORS.cheer.border : COLORS.border}`,
              bgcolor: likers.length > 0 ? COLORS.cheer.bg : COLORS.surface,
              color: likers.length > 0 ? COLORS.cheer.fg : COLORS.muted,
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <HeartIcon filled={iCheered || likers.length > 0} />
            {likers.length > 0 && likers.length}
          </ButtonBase>
        )}

        {showCheers && !readOnly && likers.length > 0 && (
          <Box role="img" aria-label={`Cheered by ${names}`} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
            {/* Faces only where there is room; phones show just the count */}
            <Box sx={{ display: { xs: 'none', sm: 'flex' } }}>
              {likers.slice(0, 3).map((id, i) => (
                <Box key={id} sx={{ ml: i === 0 ? 0 : '-8px' }}>
                  <InitialAvatar name={people.get(id)?.display_name ?? '?'} color={people.get(id)?.avatar_color ?? COLORS.faint} size={24} ring />
                </Box>
              ))}
            </Box>
            <Pill bg={COLORS.cheer.bg} fg={COLORS.cheer.fg} icon={<HeartIcon filled size={14} />} sx={{ height: 28, px: 1 }}>
              {likers.length}
            </Pill>
          </Box>
        )}

        {!readOnly && (
          <Box sx={{ display: 'flex', flexShrink: 0, mr: -1 }}>
            <IconButton data-tour="entry-edit" aria-label="Edit entry" onClick={() => setEditingId(entry.id)} sx={{ width: 36, height: 44, color: COLORS.muted }}>
              <EditIcon size={16} />
            </IconButton>
            <IconButton aria-label="Delete entry" onClick={() => setDeleteEntryId(entry.id)} sx={{ width: 36, height: 44, color: COLORS.muted }}>
              <TrashIcon size={16} />
            </IconButton>
          </Box>
        )}
      </Box>
    );
  });

  const entriesSection = (
    <Box component="section" aria-label="Entries" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Typography component="h3" sx={{ ...SECTION_LABEL_SX, mb: 0.5 }}>
        Entries
      </Typography>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          '& > * + *': { borderTop: `1px solid ${COLORS.divider}` },
          ...(variant === 'panel' ? { borderTop: `1px solid ${COLORS.divider}` } : { bgcolor: COLORS.surface, border: `1px solid ${COLORS.border}`, borderRadius: '20px' }),
        }}
      >
        {isLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
            <CircularProgress size={24} />
          </Box>
        ) : entries.length === 0 ? (
          <Typography sx={{ px: variant === 'panel' ? 0 : 2, py: 2.5, fontSize: 14, color: COLORS.muted }}>
            No entries yet{canLog ? '. Log your first progress to start the line.' : '.'}
          </Typography>
        ) : (
          entryRows
        )}
      </Box>
    </Box>
  );

  // ── Layout per variant ─────────────────────────────────────────────────────
  let body: React.ReactNode;
  if (variant === 'page') {
    body = (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pb: 'calc(96px + env(safe-area-inset-bottom, 0px))' }}>
        <Box data-testid="detail-top" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mx: -1 }}>
          <IconButton aria-label={backLabel} onClick={onBack} sx={{ width: 44, height: 44 }}>
            <BackIcon />
          </IconButton>
          {toggleInBar && unitToggle}
          {ownerActions ?? <Box sx={{ width: 44 }} />}
        </Box>
        {heading('h1')}
        {!toggleInBar && unitToggle}
        {figures}
        {chart}
        {breakdown}
        {entriesSection}
        {canLog && (
          <Box
            data-tour-bar
            sx={{
              position: 'fixed',
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 1100,
              bgcolor: COLORS.bg,
              pt: 1.5,
              pb: 'calc(20px + env(safe-area-inset-bottom, 0px))',
            }}
          >
            <Box sx={{ maxWidth: 560, mx: 'auto', px: 2.5 }}>
              <Button variant="contained" size="large" fullWidth startIcon={<PlusIcon size={18} />} onClick={() => setLogOpen(true)}>
                Log {changeUnit ?? goal.unit}
              </Button>
            </Box>
          </Box>
        )}
      </Box>
    );
  } else if (variant === 'panel') {
    body = (
      <Box
        component="section"
        aria-label={`Selected goal: ${title}`}
        sx={{ bgcolor: COLORS.surface, border: `1px solid ${COLORS.border}`, borderRadius: '22px', p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}
      >
        <Box data-testid="detail-top" sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5 }}>
          {heading('h2')}
          <Box sx={{ flexShrink: 0 }}>{ownerActions}</Box>
        </Box>
        {unitToggle}
        {figures}
        {chart}
        {breakdown}
        {entriesSection}
      </Box>
    );
  } else {
    body = (
      <Box sx={{ px: 2.5, pt: { xs: 1, md: 3 }, pb: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box data-testid="detail-top" sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
          {heading('h2')}
          {onClose && (
            <IconButton aria-label="Close" onClick={onClose} sx={{ mr: -1, flexShrink: 0 }}>
              <CloseIcon size={20} />
            </IconButton>
          )}
        </Box>
        {unitToggle}
        {figures}
        {chart}
        {breakdown}
        {entriesSection}
      </Box>
    );
  }

  return (
    <>
      {body}

      {!readOnly && (
        <>
          <ProgressLogDialog open={logOpen} onClose={() => setLogOpen(false)} goal={goal} />
          <GoalFormDialog
            open={editGoal !== null}
            startAtSchedule={editGoal === 'schedule'}
            onClose={() => setEditGoal(null)}
            goal={toEditableGoal(goal)}
            userId={goal.user_id}
            periodKey={goal.period_key}
          />
          <DeleteGoalDialog open={deleteGoalOpen} goalId={goal.id} onClose={() => setDeleteGoalOpen(false)} onDeleted={() => (onBack ?? onClose)?.()} />
          <Dialog open={!!deleteEntryId} onClose={() => setDeleteEntryId(null)} maxWidth="xs">
            <DialogTitle>Delete this entry?</DialogTitle>
            <DialogContent>
              <Typography variant="body2">It will be removed from this goal's progress.</Typography>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2.5 }}>
              <Button variant="outlined" onClick={() => setDeleteEntryId(null)}>
                Cancel
              </Button>
              <Button
                variant="contained"
                color="error"
                disabled={deleteProgress.isPending}
                onClick={() => deleteEntryId && handleDeleteEntry(deleteEntryId)}
              >
                Delete
              </Button>
            </DialogActions>
          </Dialog>
        </>
      )}
    </>
  );
}
