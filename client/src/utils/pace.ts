import { addDays, format, parseISO } from 'date-fns';
import { GoalWithProgress } from '../types';
import { COLORS } from '../theme/tokens';
import { convertibleUnits, convertUnit } from '../constants/unitConversions';
import { fmtPlanned, fmtValue, getMonthlyDisplay, MonthlyDisplay } from './frequency';
import { changeUnitOf } from './readingChanges';
import { dayOfGoal, goalLength, isRestDay, nextWorkDay, phaseOn, plannedOn, planTotal, progressOf, workDaysBetween } from './goalPlan';
import type { PhaseInfo } from './goalPlan';

// Pace helpers for the redesign: where a goal should be by the selected day and how it compares.
// The server supplies expected_value (from the goal's plan); these turn it into the tick, colour
// and copy the cards show.

export type PaceStatus = 'on' | 'close' | 'behind';

/** Below the expected amount but at least this share of it counts as "close", not "behind". */
const CLOSE_RATIO = 0.8;

export const PACE_COLOR: Record<PaceStatus, string> = {
  on: COLORS.pace.on,
  close: COLORS.pace.close,
  behind: COLORS.pace.behind,
};

export const PACE_LABEL: Record<PaceStatus, string> = {
  on: 'On pace',
  close: 'Close',
  behind: 'Behind',
};

/**
 * The figures a goal is shown with: the monthly view from getMonthlyDisplay, but kept in the
 * goal's own unit when its category can convert units (300 pages, not 15 juz). Goals without
 * a conversion keep the readable scaling (900 minutes shown as 15 hours).
 */
export function goalFigures(goal: GoalWithProgress): MonthlyDisplay {
  const m = getMonthlyDisplay(goal);
  const units = goal.category?.units;
  if (m.unit === goal.unit || !convertibleUnits(goal.unit, units).some((u) => u.toLowerCase() === m.unit.toLowerCase())) return m;
  const back = (v: number) => convertUnit(v, m.unit, goal.unit, units);
  return {
    ...m,
    target: Math.round(back(m.target) * 100) / 100,
    current: back(m.current),
    expected: m.expected !== null ? back(m.expected) : null,
    unit: goal.unit,
  };
}

/** An amount of the goal (in its own unit) as goalFigures would show it. */
export function shownAmount(goal: GoalWithProgress, amount: number): number {
  return goalFigures({ ...goal, current_value: amount }).current;
}

/** Whether `day` is one the schedule leaves free, for a goal that is not done yet. Nothing is behind then. */
export function isResting(goal: GoalWithProgress, day: string): boolean {
  return goal.percentage < 100 && isRestDay(goal, day);
}

/** "Next: Thursday" (a date from a week out), or null when no working day is left. */
export function nextDayText(goal: GoalWithProgress, day: string): string | null {
  const next = nextWorkDay(goal, day);
  if (!next) return null;
  const soon = parseISO(next).getTime() < addDays(parseISO(day), 7).getTime();
  return `Next: ${format(parseISO(next), soon ? 'EEEE' : 'MMM d')}`;
}

/** The part of a reading goal with turning points that `day` falls in; null for any other goal. */
export function currentPart(goal: GoalWithProgress, day: string): PhaseInfo | null {
  const phase = phaseOn(goal, day);
  return phase && phase.count > 1 ? phase : null;
}

/** How far reading `value` is through a part, 0–100. */
export function partPct(part: PhaseInfo, value: number): number {
  const length = Math.abs(part.to - part.from);
  return length === 0 ? 0 : clampPct((((value - part.from) * part.direction) / length) * 100);
}

/**
 * Colour for a goal's bar and delta text; ink when the goal has no pace, grey on a rest day. On a day
 * ahead (`future`) nothing is behind yet, so only the good news is coloured.
 */
export function paceColor(goal: GoalWithProgress, day: string, { future = false }: { future?: boolean } = {}): string {
  if (isResting(goal, day)) return COLORS.faint;
  const status = paceStatus(goal, day);
  if (!status || (future && status !== 'on')) return COLORS.ink;
  return PACE_COLOR[status];
}

/**
 * The stretch a measurement goal is in on `day`: the reading it started from, the one it heads for,
 * which way that is (+1 up, -1 down, e.g. weight loss) and its dates.
 */
export function legOn(goal: GoalWithProgress, day: string) {
  const phase = phaseOn(goal, day);
  if (phase) return phase;
  // Without a start reading there is no plan; measure from where the goal is now
  const from = goal.current_value;
  const direction = goal.target_value >= from ? 1 : -1;
  return { from, to: goal.target_value, direction, from_date: goal.start_date, until: goal.end_date } as const;
}

export function paceStatus(goal: GoalWithProgress, day: string): PaceStatus | null {
  if (goal.on_track === null || goal.expected_value === null || isResting(goal, day)) return null;
  // A gap too small to show ("Right on pace") is not one to be behind by
  if (goal.on_track || shownDelta(goal, day).amount === 0) return 'on';
  if (goal.goal_type === 'measurement') {
    const { from, direction } = legOn(goal, day);
    const expectedMove = (goal.expected_value - from) * direction;
    if (expectedMove <= 0) return 'behind';
    return ((goal.current_value - from) * direction) / expectedMove >= CLOSE_RATIO ? 'close' : 'behind';
  }
  if (goal.expected_value <= 0) return 'behind';
  return goal.current_value / goal.expected_value >= CLOSE_RATIO ? 'close' : 'behind';
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * How far from the plan the goal is, as its card shows it: to one decimal, in the unit it is shown
 * in. A weight logged in calories is so many calories off: a tenth of a pound would be 350 of them.
 */
export function shownDelta(goal: GoalWithProgress, day: string): { amount: number; ahead: boolean; unit: string } {
  let delta: number;
  let unit: string;
  if (goal.goal_type === 'measurement') {
    delta = (goal.current_value - goal.expected_value!) * (legOn(goal, day).direction || 1);
    unit = changeUnitOf(goal) ?? goal.unit;
    if (unit !== goal.unit) {
      delta = convertUnit(delta, goal.unit, unit, goal.category?.units);
      if (Math.abs(delta) >= 10 || Math.abs(delta) < 0.5) delta = Math.round(delta);
    }
  } else {
    // Same unit the card shows (goalFigures), e.g. minutes as hours
    const display = goalFigures(goal);
    delta = display.current - (display.expected ?? 0);
    unit = display.unit;
  }
  return { amount: round1(Math.abs(delta)), ahead: delta > 0, unit };
}

const clampPct = (n: number) => Math.max(0, Math.min(100, n));

/** Where the "you should be here today" tick sits on the bar, 0–100, or null without a pace. */
export function paceTickPct(goal: GoalWithProgress, day: string): number | null {
  if (goal.expected_value === null) return null;
  const part = currentPart(goal, day);
  if (part) return partPct(part, goal.expected_value);
  if (goal.goal_type === 'measurement') {
    // The distance along the plan's path, as the server's percentage measures it
    if (goal.start_value === null || goal.start_value === goal.target_value && !goal.schedule?.phases.length) return null;
    return clampPct(progressOf(goal, goal.expected_value, day));
  }
  const total = planTotal(goal);
  if (total <= 0) return null;
  return clampPct((goal.expected_value / total) * 100);
}

/**
 * "12 pages ahead of pace" / "0.4 lbs behind pace" ("12 pages ahead" with short), or null. On a day
 * ahead (`future`) what is short is still to do: "12 pages to be on pace".
 */
export function paceDeltaText(goal: GoalWithProgress, day: string, opts: { short?: boolean; future?: boolean } = {}): string | null {
  if (goal.expected_value === null || goal.on_track === null || isResting(goal, day)) return null;
  const { amount, ahead, unit } = shownDelta(goal, day);
  if (amount === 0) return 'Right on pace';
  if (opts.future && !ahead) return `${fmtValue(amount)} ${unit} to be on pace`;
  const word = ahead ? 'ahead' : 'behind';
  const suffix = opts.short ? '' : ahead ? ' of pace' : ' pace';
  return `${fmtValue(amount)} ${unit} ${word}${suffix}`;
}

export interface FinishProjection {
  /** Projected finish day at the current rate, YYYY-MM-DD. */
  finishDate: string;
  /** Average progress per day so far, in the goal's unit. */
  perDay: number;
  /** Per-day amount still needed to finish by the goal's end (the phase's, for a reading with phases). */
  requiredPerDay: number;
  /** The same two amounts for each day worked on, for a goal with rest days; null for any other. */
  workDay: { made: number; required: number } | null;
  onTime: boolean;
  done: boolean;
}

const tomorrow = (day: string) => format(addDays(parseISO(day), 1), 'yyyy-MM-dd');

/** How many days of the goal are worked on after `day` (at least 1), when it has rest days; null otherwise. */
export function workDaysLeft(goal: GoalWithProgress, day: string): number | null {
  if (goal.goal_type === 'measurement' || workDaysBetween(goal, goal.start_date, goal.end_date) === goalLength(goal)) return null;
  return Math.max(workDaysBetween(goal, tomorrow(day), goal.end_date), 1);
}

/** Projects when the goal is reached if the average daily rate so far continues. Null before it starts. */
export function projectFinish(goal: GoalWithProgress, selectedDay: string): FinishProjection | null {
  if (selectedDay < goal.start_date) return null;

  let made: number;
  let remaining: number;
  let elapsed: number;
  let days: number;
  let endDate = goal.end_date;
  if (goal.goal_type === 'measurement') {
    const leg = legOn(goal, selectedDay);
    const span = { start_date: leg.from_date, end_date: leg.until };
    elapsed = dayOfGoal(span, selectedDay);
    days = goalLength(span);
    endDate = leg.until;
    made = (goal.current_value - leg.from) * (leg.direction || 1);
    remaining = (leg.to - leg.from) * (leg.direction || 1) - made;
  } else {
    elapsed = dayOfGoal(goal, selectedDay);
    days = goalLength(goal);
    made = goal.current_value;
    remaining = planTotal(goal) - made;
  }

  if (remaining <= 0) {
    return { finishDate: selectedDay, perDay: made / elapsed, requiredPerDay: 0, workDay: null, onTime: true, done: true };
  }
  if (made <= 0) return null;

  const perDay = made / elapsed;
  const finishDate = format(addDays(parseISO(selectedDay), Math.ceil(remaining / perDay)), 'yyyy-MM-dd');
  const daysLeft = days - elapsed;
  const workLeft = workDaysLeft(goal, selectedDay);
  return {
    finishDate,
    perDay,
    requiredPerDay: daysLeft > 0 ? remaining / daysLeft : remaining,
    workDay: workLeft === null ? null : {
      made: made / Math.max(workDaysBetween(goal, goal.start_date, selectedDay), 1),
      required: remaining / workLeft,
    },
    onTime: finishDate <= endDate,
    done: false,
  };
}

/** Rounds an amount to something people would type: steps of 5 from 10, whole numbers from 1, quarters below. */
export function niceAmount(x: number): number {
  if (x >= 10) return Math.round(x / 5) * 5;
  if (x >= 1) return Math.round(x);
  return Math.max(0.25, Math.round(x * 4) / 4);
}

/**
 * Preset chips for the log sheet. Accumulation goals get half, one and two days of pace
 * (amounts to log); measurement goals get a small step down and up (nudges to the value).
 */
export function quickAmounts(goal: GoalWithProgress, day: string = goal.start_date): number[] {
  const days = goalLength(goal);
  if (goal.goal_type === 'measurement') {
    const leg = legOn(goal, day);
    const span = Math.abs(leg.to - leg.from);
    if (span === 0) return [];
    const step = niceAmount(span / goalLength({ start_date: leg.from_date, end_date: leg.until }));
    return [-step, step];
  }

  const steady =
    goal.frequency_type === 'daily'
      ? goal.target_value
      : goal.frequency_type === 'weekly'
        ? goal.target_value / 7
        : goal.target_value / days;
  // A schedule says what the day asks for; on a rest day, what the next working one will
  const next = () => nextWorkDay(goal, day);
  const perDay = goal.schedule ? plannedOn(goal, day) || (next() ? plannedOn(goal, next()!) : 0) : steady;
  if (perDay <= 0) return [];
  if (perDay < 1 && Number.isInteger(goal.target_value)) return [1, 2, 3];

  const base = niceAmount(perDay);
  return Array.from(new Set([niceAmount(base / 2), base, niceAmount(base * 2)]));
}

export interface SeriesPoint {
  /** Day of the goal the value is at the end of, 1 on its first (0 = before it starts). */
  day: number;
  value: number;
}

/**
 * The goal's line for the pace chart, up to selectedDay or the goal's end: a running total for
 * accumulation goals, the latest reading of each day for measurement goals. Starts at day 0
 * with 0 (or the start value). Entries dated outside the goal (its dates can move) still count,
 * as they do in its total: on the first or the last day.
 */
export function progressSeries(
  goal: GoalWithProgress,
  entries: { value: number | string; logged_for: string; created_at?: string }[],
  selectedDay: string,
): SeriesPoint[] {
  const isMeasurement = goal.goal_type === 'measurement';
  const start = isMeasurement ? (goal.start_value ?? goal.current_value) : 0;
  const lastDay = selectedDay < goal.start_date ? 0 : dayOfGoal(goal, selectedDay);

  const byDay = new Map<number, number>();
  // Oldest first, so a later reading on the same day wins for measurements
  const sorted = [...entries].sort(
    (a, b) => a.logged_for.localeCompare(b.logged_for) || (a.created_at ?? '').localeCompare(b.created_at ?? ''),
  );
  for (const e of sorted) {
    const date = e.logged_for.slice(0, 10);
    if (date > selectedDay) continue;
    const day = dayOfGoal(goal, date);
    const v = Number(e.value);
    byDay.set(day, isMeasurement ? v : (byDay.get(day) ?? 0) + v);
  }

  const points: SeriesPoint[] = [{ day: 0, value: start }];
  let running = start;
  for (let day = 1; day <= lastDay; day++) {
    if (byDay.has(day)) running = isMeasurement ? byDay.get(day)! : running + byDay.get(day)!;
    points.push({ day, value: Math.round(running * 100) / 100 });
  }
  return points;
}

/**
 * The line on a goal's card for a day ahead: what has been logged for it already, or what the plan
 * asks of it. Null when there is neither.
 */
export function aheadDayText(goal: GoalWithProgress, day: string): string | null {
  const entries = goal.day_entries ?? [];
  if (goal.goal_type === 'measurement') {
    if (entries.length > 0) return `Logged ahead: ${fmtValue(Number(entries[0].value))} ${goal.unit}`;
    return goal.expected_value === null ? null : `Plan: ${fmtValue(round1(goal.expected_value))} ${goal.unit}`;
  }
  const planned = plannedOn(goal, day);
  if (entries.length > 0) {
    const sum = round1(entries.reduce((s, e) => s + Number(e.value), 0));
    return `Logged ahead: ${fmtValue(sum)} ${goal.unit}${planned > 0 ? ` (plan ${fmtPlanned(planned)})` : ''}`;
  }
  return planned > 0 && goal.percentage < 100 ? `Plan for this day: ${fmtPlanned(planned)} ${goal.unit}` : null;
}

/** The small line under a goal card: what was logged on the selected day. */
export function todayLoggedText(goal: GoalWithProgress, isToday: boolean): string {
  const when = isToday ? 'today' : 'this day';
  const entries = goal.day_entries ?? [];
  if (entries.length === 0) return `Nothing logged ${when}`;
  if (goal.goal_type === 'measurement') {
    return `Logged ${fmtValue(Number(entries[0].value))} ${goal.unit} ${when}`;
  }
  const sum = round1(entries.reduce((s, e) => s + Number(e.value), 0));
  return `${isToday ? 'Today' : 'This day'} +${fmtValue(sum)} ${goal.unit}`;
}
