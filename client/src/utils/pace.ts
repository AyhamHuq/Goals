import { addDays, format, getDaysInMonth, parseISO } from 'date-fns';
import { GoalWithProgress } from '../types';
import { COLORS } from '../theme/tokens';
import { convertUnit, UNIT_CONVERSIONS } from '../constants/unitConversions';
import { fmtValue, getMonthlyDisplay, MonthlyDisplay } from './frequency';

// Pace helpers for the redesign: where a goal should be by the selected day and how it compares.
// The server supplies expected_value (linear pace for every goal type); these turn it into the
// tick, colour and copy the cards show.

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
 * a conversion map keep the readable scaling (900 minutes shown as 15 hours).
 */
export function goalFigures(goal: GoalWithProgress): MonthlyDisplay {
  const m = getMonthlyDisplay(goal);
  const category = goal.category?.name ?? '';
  const map = UNIT_CONVERSIONS[category];
  if (m.unit === goal.unit || !map || map.toBase[goal.unit] === undefined || map.toBase[m.unit] === undefined) return m;
  const back = (v: number) => convertUnit(v, m.unit, goal.unit, category);
  return {
    ...m,
    monthlyTarget: Math.round(back(m.monthlyTarget) * 100) / 100,
    current: back(m.current),
    expected: m.expected !== null ? back(m.expected) : null,
    unit: goal.unit,
  };
}

/** Colour for a goal's bar and delta text; ink when the goal has no pace. */
export function paceColor(goal: GoalWithProgress): string {
  const status = paceStatus(goal);
  return status ? PACE_COLOR[status] : COLORS.ink;
}

function daysInPeriod(periodKey: string): number {
  return getDaysInMonth(parseISO(`${periodKey}-01`));
}

/** +1 when a measurement goal counts up to its target, -1 when it counts down (e.g. weight loss). */
function direction(goal: GoalWithProgress): number {
  const start = goal.start_value ?? goal.current_value;
  return goal.target_value >= start ? 1 : -1;
}

/** Progress made from the start value, in the goal's direction (measurement goals). */
function movedSoFar(goal: GoalWithProgress, value: number): number {
  const start = goal.start_value ?? goal.current_value;
  return (value - start) * direction(goal);
}

export function paceStatus(goal: GoalWithProgress): PaceStatus | null {
  if (goal.on_track === null || goal.expected_value === null) return null;
  if (goal.on_track) return 'on';
  if (goal.goal_type === 'measurement') {
    const expectedMove = movedSoFar(goal, goal.expected_value);
    if (expectedMove <= 0) return 'behind';
    return movedSoFar(goal, goal.current_value) / expectedMove >= CLOSE_RATIO ? 'close' : 'behind';
  }
  if (goal.expected_value <= 0) return 'behind';
  return goal.current_value / goal.expected_value >= CLOSE_RATIO ? 'close' : 'behind';
}

/** The month's whole target in the goal's unit, matching the server's percentage maths. */
export function monthlyTarget(goal: GoalWithProgress): number {
  const days = daysInPeriod(goal.period_key);
  if (goal.frequency_type === 'daily') return goal.target_value * days;
  if (goal.frequency_type === 'weekly') return goal.target_value * Math.ceil(days / 7);
  return goal.target_value;
}

const clampPct = (n: number) => Math.max(0, Math.min(100, n));

/** Where the "you should be here today" tick sits on the bar, 0–100, or null without a pace. */
export function paceTickPct(goal: GoalWithProgress): number | null {
  if (goal.expected_value === null) return null;
  if (goal.goal_type === 'measurement') {
    const start = goal.start_value ?? goal.current_value;
    const span = Math.abs(goal.target_value - start);
    if (span === 0) return null;
    return clampPct((Math.abs(goal.expected_value - start) / span) * 100);
  }
  const total = monthlyTarget(goal);
  if (total <= 0) return null;
  return clampPct((goal.expected_value / total) * 100);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** "12 pages ahead of pace" / "0.4 lbs behind pace" ("12 pages ahead" with short), or null. */
export function paceDeltaText(goal: GoalWithProgress, opts: { short?: boolean } = {}): string | null {
  if (goal.expected_value === null || goal.on_track === null) return null;

  let delta: number;
  let unit: string;
  if (goal.goal_type === 'measurement') {
    delta = (goal.current_value - goal.expected_value) * direction(goal);
    unit = goal.unit;
  } else {
    // Same unit the card shows (goalFigures), e.g. minutes as hours
    const display = goalFigures(goal);
    delta = display.current - (display.expected ?? 0);
    unit = display.unit;
  }

  const amount = round1(Math.abs(delta));
  if (amount === 0) return 'Right on pace';
  const word = delta > 0 ? 'ahead' : 'behind';
  const suffix = opts.short ? '' : delta > 0 ? ' of pace' : ' pace';
  return `${fmtValue(amount)} ${unit} ${word}${suffix}`;
}

export interface FinishProjection {
  /** Projected finish day at the current rate, YYYY-MM-DD. */
  finishDate: string;
  /** Average progress per day so far, in the goal's unit. */
  perDay: number;
  /** Per-day amount still needed to finish by month end. */
  requiredPerDay: number;
  onTime: boolean;
  done: boolean;
}

/**
 * Projects when the goal is reached if the average daily rate so far continues.
 * daysElapsed counts the selected day (day 1 = 1); selectedDay is YYYY-MM-DD.
 */
export function projectFinish(
  goal: GoalWithProgress,
  daysElapsed: number,
  selectedDay: string,
): FinishProjection | null {
  const days = daysInPeriod(goal.period_key);
  const daysLeft = Math.max(days - daysElapsed, 0);

  let made: number;
  let remaining: number;
  if (goal.goal_type === 'measurement') {
    made = movedSoFar(goal, goal.current_value);
    remaining = movedSoFar(goal, goal.target_value) - made;
  } else {
    made = goal.current_value;
    remaining = monthlyTarget(goal) - made;
  }

  if (remaining <= 0) {
    return { finishDate: selectedDay, perDay: made / Math.max(daysElapsed, 1), requiredPerDay: 0, onTime: true, done: true };
  }
  if (made <= 0 || daysElapsed <= 0) return null;

  const perDay = made / daysElapsed;
  const finish = addDays(parseISO(selectedDay), Math.ceil(remaining / perDay));
  const monthEnd = `${goal.period_key}-${String(days).padStart(2, '0')}`;
  const finishDate = format(finish, 'yyyy-MM-dd');
  return {
    finishDate,
    perDay,
    requiredPerDay: daysLeft > 0 ? remaining / daysLeft : remaining,
    onTime: finishDate <= monthEnd,
    done: false,
  };
}

/** Rounds an amount to something people would type: steps of 5 from 10, whole numbers from 1, quarters below. */
function niceAmount(x: number): number {
  if (x >= 10) return Math.round(x / 5) * 5;
  if (x >= 1) return Math.round(x);
  return Math.max(0.25, Math.round(x * 4) / 4);
}

/**
 * Preset chips for the log sheet. Accumulation goals get half, one and two days of pace
 * (amounts to log); measurement goals get a small step down and up (nudges to the value).
 */
export function quickAmounts(goal: GoalWithProgress): number[] {
  const days = daysInPeriod(goal.period_key);
  if (goal.goal_type === 'measurement') {
    const start = goal.start_value ?? goal.current_value;
    const span = Math.abs(goal.target_value - start);
    if (span === 0) return [];
    const step = niceAmount(span / days);
    return [-step, step];
  }

  const perDay =
    goal.frequency_type === 'daily'
      ? goal.target_value
      : goal.frequency_type === 'weekly'
        ? goal.target_value / 7
        : goal.target_value / days;
  if (perDay <= 0) return [];
  if (perDay < 1 && Number.isInteger(goal.target_value)) return [1, 2, 3];

  const base = niceAmount(perDay);
  return Array.from(new Set([niceAmount(base / 2), base, niceAmount(base * 2)]));
}

export interface SeriesPoint {
  /** Day of the month the value is at the end of (0 = before the month starts). */
  day: number;
  value: number;
}

/**
 * The goal's line for the pace chart, up to and including selectedDay: a running total for
 * accumulation goals, the latest reading of each day for measurement goals. Starts at day 0
 * with 0 (or the start value).
 */
export function progressSeries(
  goal: GoalWithProgress,
  entries: { value: number | string; logged_for: string; created_at?: string }[],
  selectedDay: string,
): SeriesPoint[] {
  const isMeasurement = goal.goal_type === 'measurement';
  const start = isMeasurement ? (goal.start_value ?? goal.current_value) : 0;
  const lastDay = Number(selectedDay.slice(8, 10));

  const byDay = new Map<number, number>();
  // Oldest first, so a later reading on the same day wins for measurements
  const sorted = [...entries].sort(
    (a, b) => a.logged_for.localeCompare(b.logged_for) || (a.created_at ?? '').localeCompare(b.created_at ?? ''),
  );
  for (const e of sorted) {
    const date = e.logged_for.slice(0, 10);
    if (date.slice(0, 7) !== goal.period_key || date > selectedDay) continue;
    const day = Number(date.slice(8, 10));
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
