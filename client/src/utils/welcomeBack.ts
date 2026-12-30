import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import type { GoalWithProgress } from '../types';
import { isActive } from './goalStatus';
import { fmtValue } from './frequency';
import { legOn, projectFinish, quickAmounts, workDaysLeft } from './pace';
import { dayOfGoal, goalLength, isMonthGoal, planTotal, workDaysBetween } from './goalPlan';
import { formatLongDate } from './dates';
import { friendlyStep } from './newMonth';
import { amountText, unitFor } from './units';

// The "Welcome back" screen: when it shows, and the fresh plan for the days left in the month.

/** Days without a log that make a lapse. */
export const LAPSE_DAYS = 3;

/**
 * A goal is out of reach when the amount it now needs each day is more than this many times its
 * original daily pace (the goal's target spread over all of its days). Past it, the screen
 * offers to lower the target.
 */
export const STRETCH_RATIO = 1.3;

/** Whole days from the last log to `today` (both YYYY-MM-DD), or null when nothing was ever logged. */
export function daysSinceLog(lastLoggedOn: string | null, today: string): number | null {
  if (!lastLoggedOn) return null;
  return Math.max(0, differenceInCalendarDays(parseISO(today), parseISO(lastLoggedOn)));
}

/** Has the member gone 3 or more days without logging? Never for someone who has not logged at all. */
export function isLapsed(lastLoggedOn: string | null, today: string): boolean {
  const days = daysSinceLog(lastLoggedOn, today);
  return days !== null && days >= LAPSE_DAYS;
}

/** Planned days a goal went without a log after `last`, not counting today. Rest days and days before it started are not missed. */
function plannedDaysMissed(goal: GoalWithProgress, last: string, today: string): number {
  const day = (date: string, by: number) => format(addDays(parseISO(date), by), 'yyyy-MM-dd');
  return workDaysBetween(goal, day(last, 1), day(today, -1));
}

/**
 * Is there something to welcome the member back to? 3 or more days without a log, and a goal with
 * days left that went as many of its planned days short as that makes for an everyday goal. So a
 * Monday, Wednesday and Friday goal can go from Friday to Monday, and a goal that just started is
 * not one to come back to.
 */
export function needsFreshPlan(goals: GoalWithProgress[], lastLoggedOn: string | null, today: string): boolean {
  return (
    isLapsed(lastLoggedOn, today) &&
    goals.some(
      (g) => isRunning(g, today) && g.end_date > today && plannedDaysMissed(g, lastLoggedOn!, today) >= LAPSE_DAYS - 1,
    )
  );
}

export interface PlanContext {
  /** Day of the month today is (1 = the 1st): the dashboard's days_elapsed */
  daysElapsed: number;
  daysInMonth: number;
}

/** The days after today in the month. */
export function daysLeftIn(ctx: PlanContext): number {
  return Math.max(ctx.daysInMonth - ctx.daysElapsed, 0);
}

export interface PlanRow {
  goalId: string;
  name: string;
  /** "170 pages so far" */
  progress: string;
  kind: 'daily' | 'done' | 'reachable' | 'stretch';
  /** The old daily amount (shown struck through); null when there is none to compare */
  was: string | null;
  /** The new daily amount, or "Fresh start today" / "Already done" */
  now: string;
  note: string;
  /** A lower monthly target to offer ("Lower to 80?"), only for a stretch goal that can be lowered */
  lowerTo: number | null;
  /** The new daily amount against the old one */
  ratio: number;
}

/** "13 a day": whole numbers from 10, tenths from 1, hundredths below, rounded up (or to nearest) */
function perDay(amount: number, unit: string, mode: 'up' | 'nearest', per = ' a day'): string {
  const round = mode === 'up' ? Math.ceil : Math.round;
  const scaled = amount >= 10 ? round(amount) : amount >= 1 ? round(amount * 10) / 10 : round(amount * 100) / 100;
  return `${scaled} ${unitFor(scaled, unit)}${per}`;
}

/** The days a goal still has after `today`. */
const goalDaysLeft = (goal: GoalWithProgress, today: string) => goalLength(goal) - dayOfGoal(goal, today);

/** The amount still needed each day for the rest of the goal, in the goal's own unit. */
function requiredPerDay(goal: GoalWithProgress, today: string): { amount: number; done: boolean } {
  const projection = projectFinish(goal, today);
  if (projection) return { amount: projection.workDay?.required ?? projection.requiredPerDay, done: projection.done };

  // Nothing made yet (or moving the wrong way): the whole distance over the days left
  const left = Math.max(goalDaysLeft(goal, today), 1);
  if (goal.goal_type === 'measurement') {
    const leg = legOn(goal, today);
    const remaining = (leg.to - goal.current_value) * (leg.direction || 1);
    return { amount: Math.max(remaining, 0) / left, done: remaining <= 0 };
  }
  const remaining = planTotal(goal) - goal.current_value;
  return { amount: Math.max(remaining, 0) / (workDaysLeft(goal, today) ?? left), done: remaining <= 0 };
}

/** The target spread over every day of the goal that is worked on: the pace it was set at. */
function originalPerDay(goal: GoalWithProgress, today: string): number {
  if (goal.goal_type === 'measurement') {
    const leg = legOn(goal, today);
    return Math.abs(leg.to - leg.from) / goalLength({ start_date: leg.from_date, end_date: leg.until });
  }
  return planTotal(goal) / workDaysBetween(goal, goal.start_date, goal.end_date);
}

/** The target that the original pace would reach by the goal's end from here, rounded; null when none makes sense. */
function lowerTarget(goal: GoalWithProgress, today: string): number | null {
  if (goal.goal_type === 'measurement' || goal.frequency_type !== 'total') return null;
  const reach = goal.current_value + originalPerDay(goal, today) * (workDaysLeft(goal, today) ?? goalDaysLeft(goal, today));
  const step = friendlyStep(reach);
  let target = Math.round(reach / step) * step;
  if (target <= goal.current_value) target = (Math.floor(goal.current_value / step) + 1) * step;
  target = Math.round(target * 100) / 100;
  return target < goal.target_value ? target : null;
}

/** A goal that is approved and has `today` inside its dates. */
export const isRunning = (goal: GoalWithProgress, today: string) =>
  isActive(goal) && today >= goal.start_date && today <= goal.end_date;

/** One row of the plan per running goal: the old daily amount, the new one and what to say about it. */
export function buildPlan(goals: GoalWithProgress[], today: string): PlanRow[] {
  return goals.filter((g) => isRunning(g, today)).map((goal): PlanRow => {
    const name = goal.title || goal.category?.name || 'Goal';
    const progress =
      goal.goal_type === 'measurement'
        ? `Now at ${fmtValue(goal.current_value)} ${goal.unit}`
        : `${amountText(Math.round(goal.current_value * 10) / 10, goal.unit)} so far`;
    const base = { goalId: goal.id, name, progress, lowerTo: null, ratio: 1 };

    if (goal.frequency_type === 'daily') {
      return { ...base, kind: 'daily', was: null, now: 'Fresh start today', note: 'Daily goals just pick up from today.' };
    }

    const oneMonth = isMonthGoal(goal);
    const required = requiredPerDay(goal, today);
    if (required.done) {
      const note = oneMonth ? 'Nothing more needed this month.' : 'Nothing more needed.';
      return { ...base, kind: 'done', was: null, now: 'Already done', note };
    }

    const original = originalPerDay(goal, today);
    const ratio = original > 0 ? required.amount / original : 1;
    // With rest days both amounts are for a day that is worked on
    const restDays = workDaysLeft(goal, today) !== null;
    const was = perDay(original, goal.unit, 'nearest', restDays ? '' : undefined);
    const now = perDay(required.amount, goal.unit, 'up', restDays ? ' each planned day' : undefined);

    const runsTo = oneMonth ? '' : ` Runs to ${formatLongDate(goal.end_date)}.`;
    if (ratio > STRETCH_RATIO) {
      const lowerTo = lowerTarget(goal, today);
      const note = lowerTo
        ? `${now} would be a stretch. ${fmtValue(lowerTo)} keeps it realistic.`
        : `${now} would be a stretch. You can lower the target from the goal.`;
      return { ...base, kind: 'stretch', was, now, note: note + runsTo, lowerTo, ratio };
    }
    const note = ratio > 1.05 ? (restDays ? 'Still reachable. A little extra each time.' : 'Still reachable. A little extra each day.') : 'Still reachable.';
    return { ...base, kind: 'reachable', was, now, note: note + runsTo, ratio };
  });
}

/** The goal to log first and a small amount to log: the one furthest behind its original pace. */
export function focusOf(
  plan: PlanRow[],
  goals: GoalWithProgress[],
  today: string,
): { goal: GoalWithProgress; amount?: number } | null {
  const open = plan.filter((r) => r.kind !== 'done');
  const pool = open.length > 0 ? open : plan;
  if (pool.length === 0) return null;

  const paced = pool.filter((r) => r.kind === 'reachable' || r.kind === 'stretch');
  const pick = (paced.length > 0 ? paced : pool).reduce((a, b) => (b.ratio > a.ratio ? b : a));
  const goal = goals.find((g) => g.id === pick.goalId);
  if (!goal) return null;

  if (goal.goal_type === 'measurement') return { goal };
  const amount = goal.frequency_type === 'daily' ? goal.target_value : quickAmounts(goal, today)[0];
  return { goal, amount: amount > 0 ? amount : undefined };
}
