import { getDaysInMonth, parseISO } from 'date-fns';
import type { GoalWithProgress } from '../types';
import { fmtValue } from './frequency';

// The "New month" screen: how last month went and what to carry over, with suggested targets.

/** The days of a month on which the New month screen is offered. */
export const NEW_MONTH_LAST_DAY = 7;

/** The month before a YYYY-MM period, as YYYY-MM. */
export function previousPeriodKey(periodKey: string): string {
  const year = Number(periodKey.slice(0, 4));
  const month = Number(periodKey.slice(5, 7));
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
}

/** Day 1 to 7 of the month (day is a YYYY-MM-DD date). */
export function inNewMonthWindow(day: string): boolean {
  return Number(day.slice(8, 10)) <= NEW_MONTH_LAST_DAY;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** How coarsely a target of about `x` is rounded: 0.5 below 5, then 1, 5, 10, 25, 50 and 100. */
export function friendlyStep(x: number): number {
  if (x < 5) return 0.5;
  if (x < 10) return 1;
  if (x < 50) return 5;
  if (x < 200) return 10;
  if (x < 1000) return 25;
  if (x < 5000) return 50;
  return 100;
}

/** Whole-number targets below 10 move in whole steps (4 books becomes 5, not 4.5). */
function stepFor(target: number): number {
  return Number.isInteger(target) && target < 10 ? 1 : friendlyStep(target);
}

/** About 10% more, to a friendly number, and always at least one step more. */
function stepUp(target: number): number {
  const step = stepFor(target);
  const rounded = Math.round((target * 1.1) / step) * step;
  return round2(rounded > target ? rounded : target + step);
}

/**
 * About what was achieved, rounded down to a friendly number and never below half of the old
 * target; always below the old target. Falls back to the old target when no step down is possible.
 */
function stepDown(target: number, achieved: number): number {
  const step = stepFor(target);
  const floor = Math.floor((target * 0.5) / step) * step;
  let next = Math.max(Math.floor(achieved / step) * step, floor);
  if (next >= target) next = target - step;
  return next > 0 ? round2(next) : target;
}

export interface CarrySuggestion {
  target: number;
  kind: 'up' | 'down' | 'same';
  hint: string;
}

/** The target to suggest for a goal of last month (hit goals step up, missed goals step down, daily goals stay). */
export function suggestCarryOver(goal: GoalWithProgress, monthName: string): CarrySuggestion {
  const same: CarrySuggestion = { target: goal.target_value, kind: 'same', hint: `Same as ${monthName}` };
  const hit = goal.percentage >= 100;

  if (goal.frequency_type === 'daily') return same;

  if (goal.goal_type === 'measurement') {
    const start = goal.start_value ?? goal.current_value;
    const distance = goal.target_value - start;
    if (hit) {
      const next = round2(goal.current_value + distance);
      if (next > 0 && next !== goal.target_value) {
        return { target: next, kind: 'up', hint: `Another ${fmtValue(Math.abs(distance))} ${goal.unit} from where you ended` };
      }
      return same;
    }
    const toGo = Math.round(Math.abs(goal.target_value - goal.current_value) * 10) / 10;
    return { ...same, hint: `Same target: ${fmtValue(toGo)} ${goal.unit} to go` };
  }

  if (hit) {
    return { target: stepUp(goal.target_value), kind: 'up', hint: `Up from ${fmtValue(goal.target_value)}: you hit it` };
  }
  const target = stepDown(goal.target_value, goal.current_value);
  if (target >= goal.target_value) return same;
  return { target, kind: 'down', hint: `Down from ${fmtValue(goal.target_value)}: a target you can hit` };
}

const nameOf = (g: GoalWithProgress) => g.title || g.category?.name || 'A goal';

/** The month's whole target in the goal's unit (a daily goal's target is per day). */
function monthTarget(goal: GoalWithProgress): number {
  const days = getDaysInMonth(parseISO(`${goal.period_key}-01`));
  if (goal.frequency_type === 'daily') return goal.target_value * days;
  if (goal.frequency_type === 'weekly') return goal.target_value * Math.ceil(days / 7);
  return goal.target_value;
}

/** "2 of 3 goals done" and a one-line summary of last month. */
export function monthResult(goals: GoalWithProgress[]): { done: number; total: number; summary: string } {
  const hits = goals.filter((g) => g.percentage >= 100);
  const misses = goals.filter((g) => g.percentage < 100);
  const base = { done: hits.length, total: goals.length };

  if (misses.length === 0) return { ...base, summary: 'Every goal got there. A strong month.' };
  if (hits.length === 0) return { ...base, summary: 'None quite got there. The targets below are ones you can hit.' };

  // The goal that went furthest past its target and the one that fell furthest short tell the story
  const best = hits.reduce((a, b) => (b.percentage > a.percentage ? b : a));
  const worst = misses.reduce((a, b) => (b.percentage < a.percentage ? b : a));
  const short =
    worst.goal_type === 'measurement'
      ? 'short'
      : `${fmtValue(Math.round(Math.max(0, monthTarget(worst) - worst.current_value) * 10) / 10)} ${worst.unit} short`;
  return { ...base, summary: `${nameOf(best)} got there, and ${nameOf(worst)} came up ${short}.` };
}

/** "Layla and Adam have set theirs." Only ever names people who have; null when nobody has. */
export function setTheirsLine(names: string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} has set theirs.`;
  if (names.length <= 3) {
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} have set theirs.`;
  }
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} others have set theirs.`;
}
