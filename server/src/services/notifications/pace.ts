/**
 * Pace maths for notifications: where a goal should be today and how it compares. A server port
 * of client/src/utils/pace.ts (paceStatus, paceDeltaText, goalFigures, monthlyTarget,
 * projectFinish, quickAmounts), built on calcProgress so a notification never quotes a number the
 * dashboard disagrees with. __tests__/pace.test.ts carries the client's cases over, so the two
 * cannot drift apart. The client file is the reference for the display-only helpers left out here
 * (paceTickPct, progressSeries, todayLoggedText, paceColor).
 *
 * Amounts are in the goal's own unit (progress_entries.value is stored in it; `logged_value` keeps
 * what the member typed). Everything here is pure: no database, no clock.
 */
import { calcProgress } from '../frequencyCalc';
import { addDays, daysBetween, monthEnd } from '../appClock';
import type { CategoryUnit, FrequencyType, GoalType } from '../../types';
import { parseISO } from 'date-fns';

export type PaceStatus = 'on' | 'close' | 'behind';

/** Below the expected amount but at least this share of it counts as "close", not "behind". */
const CLOSE_RATIO = 0.8;

/** The goal fields the pace maths needs: what the dashboard's GoalWithProgress carries, in camelCase. */
export interface PaceGoal {
  /** 'YYYY-MM' */
  periodKey: string;
  frequencyType: FrequencyType;
  goalType: GoalType;
  target: number;
  /** Measurement goals only */
  startValue: number | null;
  /** Progress so far: the sum of entries, or the latest reading for a measurement goal */
  current: number;
  /** Where the goal should be today (calcProgress), null when there is no pace */
  expected: number | null;
  onTrack: boolean | null;
  unit: string;
  /** The goal's category units, for unit conversion and readable scaling (minutes as hours) */
  units?: readonly CategoryUnit[] | null;
}

export interface PaceGoalInput {
  periodKey: string;
  frequencyType: FrequencyType;
  goalType: GoalType;
  target: number;
  startValue: number | null;
  current: number;
  unit: string;
  units?: readonly CategoryUnit[] | null;
}

/**
 * A goal with its pace worked out for `localDate` (YYYY-MM-DD), the same way the dashboard does:
 * calcProgress with the date at local midnight.
 */
export function buildPaceGoal(input: PaceGoalInput, localDate: string): PaceGoal & { percentage: number } {
  const calc = calcProgress(
    input.frequencyType,
    input.current,
    input.target,
    input.periodKey,
    parseISO(localDate),
    input.goalType,
    input.startValue ?? undefined,
  );
  return {
    ...input,
    expected: calc.expectedValue,
    onTrack: calc.onTrack,
    percentage: Math.round(calc.percentage * 100) / 100,
  };
}

export function daysInPeriod(periodKey: string): number {
  return Number(monthEnd(`${periodKey}-01`).slice(8, 10));
}

/** The day of the month `localDate` is (1-based), clamped into `periodKey`'s month. */
export function daysElapsedIn(periodKey: string, localDate: string): number {
  const start = `${periodKey}-01`;
  const days = daysInPeriod(periodKey);
  return Math.min(Math.max(daysBetween(start, localDate) + 1, 1), days);
}

/** Whole-number-when-whole, one-decimal-otherwise display number (the client's fmtValue). */
export function fmtValue(n: number): string {
  if (n === Math.floor(n)) return String(n);
  return n.toFixed(1);
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const cleanFloat = (n: number) => Math.round(n * 1e6) / 1e6;

// ── Units ───────────────────────────────────────────────────────────────────

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function rateOf(name: string, units: readonly CategoryUnit[] | null | undefined): number | null {
  return units?.find((u) => sameName(u.name, name))?.to_base ?? null;
}

/**
 * `value` of `unit` in the category's main unit (value * the unit's to_base), or null when the unit
 * is not one of `units` or has no rate yet. Unlike convertUnit it never passes a value through
 * unconverted, so a caller that adds amounts up can leave out what it cannot convert.
 */
export function toMainUnit(
  value: number,
  unit: string,
  units: readonly CategoryUnit[] | null | undefined,
): number | null {
  const rate = rateOf(unit, units);
  return rate === null ? null : value * rate;
}

/** Convert a value between two units of a category; unchanged when either has no rate. */
export function convertUnit(
  value: number,
  fromUnit: string,
  toUnit: string,
  units: readonly CategoryUnit[] | null | undefined,
): number {
  if (sameName(fromUnit, toUnit)) return value;
  const from = rateOf(fromUnit, units);
  const to = rateOf(toUnit, units);
  if (from === null || to === null) return value;
  return (value * from) / to;
}

/** Names of the units `unit` converts to (both rates set), `unit` included; empty without a rate. */
export function convertibleUnits(unit: string, units: readonly CategoryUnit[] | null | undefined): string[] {
  if (rateOf(unit, units) === null) return [];
  return (units ?? []).filter((u) => u.to_base !== null).map((u) => u.name);
}

function scaleMinutesToHours(value: number, unit: string): { value: number; unit: string } {
  const lower = unit.toLowerCase();
  if ((lower === 'minutes' || lower === 'mins') && value >= 60) {
    return { value: Math.round(value / 6) / 10, unit: 'hours' };
  }
  return { value, unit };
}

function scaleForDisplay(
  value: number,
  unit: string,
  units: readonly CategoryUnit[] | null | undefined,
): { value: number; unit: string } {
  const candidates = convertibleUnits(unit, units);
  if (candidates.length < 2) return scaleMinutesToHours(value, unit);
  const rate = (name: string) => units!.find((u) => u.name === name)!.to_base as number;
  const bySize = [...candidates].sort((a, b) => rate(a) - rate(b));
  let best = { value, unit };
  for (const candidate of bySize) {
    const candidateValue = convertUnit(value, unit, candidate, units);
    if (candidateValue >= 1) best = { value: Math.round(candidateValue * 10) / 10, unit: candidate };
  }
  return best;
}

// ── Measurement direction ───────────────────────────────────────────────────

/** +1 when a measurement goal counts up to its target, -1 when it counts down (e.g. weight loss). */
function direction(goal: PaceGoal): number {
  const start = goal.startValue ?? goal.current;
  return goal.target >= start ? 1 : -1;
}

/** Progress made from the start value, in the goal's direction (measurement goals). */
function movedSoFar(goal: PaceGoal, value: number): number {
  const start = goal.startValue ?? goal.current;
  return (value - start) * direction(goal);
}

// ── Status, targets, deltas ─────────────────────────────────────────────────

export function paceStatus(goal: PaceGoal): PaceStatus | null {
  if (goal.onTrack === null || goal.expected === null) return null;
  if (goal.onTrack) return 'on';
  if (goal.goalType === 'measurement') {
    const expectedMove = movedSoFar(goal, goal.expected);
    if (expectedMove <= 0) return 'behind';
    return movedSoFar(goal, goal.current) / expectedMove >= CLOSE_RATIO ? 'close' : 'behind';
  }
  if (goal.expected <= 0) return 'behind';
  return goal.current / goal.expected >= CLOSE_RATIO ? 'close' : 'behind';
}

/** The month's whole target in the goal's unit, matching calcProgress's percentage maths. */
export function monthlyTarget(goal: PaceGoal): number {
  const days = daysInPeriod(goal.periodKey);
  if (goal.frequencyType === 'daily') return goal.target * days;
  if (goal.frequencyType === 'weekly') return goal.target * Math.ceil(days / 7);
  return goal.target;
}

export interface GoalFigures {
  monthlyTarget: number;
  current: number;
  expected: number | null;
  unit: string;
  /** True for daily/weekly goals (the monthly figure is a derived total) */
  isApprox: boolean;
}

/**
 * The figures a goal is shown with (the client's goalFigures over getMonthlyDisplay): monthly
 * normalised, kept in the goal's own unit when its category can convert units, otherwise scaled
 * to something readable (900 minutes as 15 hours).
 */
export function goalFigures(goal: PaceGoal): GoalFigures {
  const m = monthlyDisplay(goal);
  if (
    m.unit === goal.unit ||
    !convertibleUnits(goal.unit, goal.units).some((u) => u.toLowerCase() === m.unit.toLowerCase())
  ) {
    return m;
  }
  const back = (v: number) => convertUnit(v, m.unit, goal.unit, goal.units);
  return {
    ...m,
    monthlyTarget: Math.round(back(m.monthlyTarget) * 100) / 100,
    current: back(m.current),
    expected: m.expected !== null ? back(m.expected) : null,
    unit: goal.unit,
  };
}

/** The client's getMonthlyDisplay, with its 30-day / 5-week approximation. */
function monthlyDisplay(goal: PaceGoal): GoalFigures {
  if (goal.goalType === 'measurement') {
    return { monthlyTarget: goal.target, current: goal.current, expected: goal.expected, unit: goal.unit, isApprox: false };
  }
  const rawMonthly = goal.frequencyType === 'daily' ? goal.target * 30 : goal.frequencyType === 'weekly' ? goal.target * 5 : goal.target;
  const { value: scaledTarget, unit } = scaleForDisplay(rawMonthly, goal.unit, goal.units);
  const scale = scaledTarget / rawMonthly;
  return {
    monthlyTarget: scaledTarget,
    current: goal.current * scale,
    expected: goal.expected !== null ? goal.expected * scale : null,
    unit,
    isApprox: goal.frequencyType !== 'total',
  };
}

/**
 * How far ahead (positive) or behind (negative) the goal is, in the goal's own unit and the
 * goal's direction, or null without a pace. Unrounded.
 */
export function paceDelta(goal: PaceGoal): number | null {
  if (goal.expected === null || goal.onTrack === null) return null;
  if (goal.goalType === 'measurement') return (goal.current - goal.expected) * direction(goal);
  return goal.current - goal.expected;
}

/** Rounds an amount up to something worth asking for: whole numbers from 1, tenths below. */
export function roundUpAmount(x: number): number {
  const v = cleanFloat(x);
  if (v >= 1) return Math.ceil(v);
  return Math.ceil(v * 10) / 10;
}

/**
 * The amount that puts the goal back on pace today, rounded up so it never under-promises.
 * 0 when on pace, ahead, or without a pace. For a daily goal that has nothing logged today this
 * includes today's own target (that is what the dashboard expects by now).
 */
export function neededToday(goal: PaceGoal): number {
  const delta = paceDelta(goal);
  if (delta === null || delta >= 0) return 0;
  return roundUpAmount(-delta);
}

/** "12 pages ahead of pace" / "0.4 lbs behind pace" ("12 pages ahead" with short), or null. */
export function paceDeltaText(goal: PaceGoal, opts: { short?: boolean } = {}): string | null {
  if (goal.expected === null || goal.onTrack === null) return null;

  let delta: number;
  let unit: string;
  if (goal.goalType === 'measurement') {
    delta = (goal.current - goal.expected) * direction(goal);
    unit = goal.unit;
  } else {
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
  /** Projected finish day at the current rate, YYYY-MM-DD */
  finishDate: string;
  /** Average progress per day so far, in the goal's unit */
  perDay: number;
  /** Per-day amount still needed to finish by month end */
  requiredPerDay: number;
  onTime: boolean;
  done: boolean;
}

/**
 * Projects when the goal is reached if the average daily rate so far continues.
 * `daysElapsed` counts the selected day (day 1 = 1); `selectedDay` is YYYY-MM-DD.
 */
export function projectFinish(goal: PaceGoal, daysElapsed: number, selectedDay: string): FinishProjection | null {
  const days = daysInPeriod(goal.periodKey);
  const daysLeft = Math.max(days - daysElapsed, 0);

  let made: number;
  let remaining: number;
  if (goal.goalType === 'measurement') {
    made = movedSoFar(goal, goal.current);
    remaining = movedSoFar(goal, goal.target) - made;
  } else {
    made = goal.current;
    remaining = monthlyTarget(goal) - made;
  }

  if (remaining <= 0) {
    return { finishDate: selectedDay, perDay: made / Math.max(daysElapsed, 1), requiredPerDay: 0, onTime: true, done: true };
  }
  if (made <= 0 || daysElapsed <= 0) return null;

  const perDay = made / daysElapsed;
  const finishDate = addDays(selectedDay, Math.ceil(remaining / perDay));
  const lastDay = `${goal.periodKey}-${String(days).padStart(2, '0')}`;
  return {
    finishDate,
    perDay,
    requiredPerDay: daysLeft > 0 ? remaining / daysLeft : remaining,
    onTime: finishDate <= lastDay,
    done: false,
  };
}

/**
 * What it takes per remaining day, today included, to finish the month: a day's share when there
 * is nothing to catch up. 0 once the goal is done.
 */
export function requiredPerDay(goal: PaceGoal, localDate: string): number {
  const remaining =
    goal.goalType === 'measurement'
      ? movedSoFar(goal, goal.target) - movedSoFar(goal, goal.current)
      : monthlyTarget(goal) - goal.current;
  if (remaining <= 0) return 0;
  const daysIncludingToday = daysInPeriod(goal.periodKey) - daysElapsedIn(goal.periodKey, localDate) + 1;
  return remaining / Math.max(daysIncludingToday, 1);
}

/** Rounds an amount to something people would type: steps of 5 from 10, whole numbers from 1, quarters below. */
export function niceAmount(x: number): number {
  if (x >= 10) return Math.round(x / 5) * 5;
  if (x >= 1) return Math.round(x);
  return Math.max(0.25, Math.round(x * 4) / 4);
}

/**
 * Preset amounts for the log sheet. Accumulation goals get half, one and two days of pace
 * (amounts to log); measurement goals get a small step down and up (nudges to the value).
 */
export function quickAmounts(goal: PaceGoal): number[] {
  const days = daysInPeriod(goal.periodKey);
  if (goal.goalType === 'measurement') {
    const start = goal.startValue ?? goal.current;
    const span = Math.abs(goal.target - start);
    if (span === 0) return [];
    const step = niceAmount(span / days);
    return [-step, step];
  }

  const perDay =
    goal.frequencyType === 'daily' ? goal.target : goal.frequencyType === 'weekly' ? goal.target / 7 : goal.target / days;
  if (perDay <= 0) return [];
  if (perDay < 1 && Number.isInteger(goal.target)) return [1, 2, 3];

  const base = niceAmount(perDay);
  return Array.from(new Set([niceAmount(base / 2), base, niceAmount(base * 2)]));
}
