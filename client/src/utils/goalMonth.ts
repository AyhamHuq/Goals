import { format, parseISO } from 'date-fns';
import type { GoalWithProgress } from '../types';
import { isActive } from './goalStatus';
import { fmtPlanned, fmtValue } from './frequency';
import { shownAmount } from './pace';
import { isMonthGoal } from './goalPlan';

/** How a goal did in the month viewed: its share of it, or all of it for a one-month goal. */
export function monthPercentage(goal: Pick<GoalWithProgress, 'month' | 'percentage'>): number | null {
  return goal.month ? goal.month.percentage : goal.percentage;
}

/** Completed count and average over the goals that had something planned in the month. */
export function monthStats(goals: GoalWithProgress[]): { total: number; completed: number; avg: number } {
  const counted = goals.map(monthPercentage).filter((p): p is number => p !== null);
  const total = counted.length;
  return {
    total,
    completed: counted.filter((p) => p >= 100).length,
    avg: total ? Math.round(counted.reduce((s, p) => s + Math.min(p, 100), 0) / total) : 0,
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * A longer goal's share of the month `day` is in: "February: 73 of 187", or for readings
 * "Plan for February: 155.2 lbs". Null for a one-month goal and when nothing is planned.
 */
export function monthShareText(goal: GoalWithProgress, day: string): string | null {
  const share = goal.month;
  if (!share || share.percentage === null) return null;
  const month = format(parseISO(day), 'MMMM');
  if (goal.goal_type === 'measurement') return `Plan for ${month}: ${fmtValue(round1(share.planned))} ${goal.unit}`;
  const shown = (v: number) => fmtValue(round1(shownAmount(goal, v)));
  return `${month}: ${shown(share.done)} of ${fmtPlanned(shownAmount(goal, share.planned))}`;
}

/** A goal can be logged for a day inside its dates that is not in the future. */
export function canLogOn(goal: Pick<GoalWithProgress, 'status' | 'start_date' | 'end_date'>, day: string, today = localToday()): boolean {
  return isActive(goal) && day >= goal.start_date && day <= goal.end_date && day <= today;
}

/** Only a goal for one month, not on a season, is copied into the next one. Longer goals carry on. */
export function isCarryable(goal: Pick<GoalWithProgress, 'start_date' | 'end_date' | 'season'>): boolean {
  return isMonthGoal(goal) && !goal.season;
}

/** Every month ('YYYY-MM') the goal's dates touch, in order. */
export function goalMonths(goal: Pick<GoalWithProgress, 'start_date' | 'end_date'>): string[] {
  const months: string[] = [];
  const last = goal.end_date.slice(0, 7);
  for (let month = goal.start_date.slice(0, 7); month <= last; ) {
    months.push(month);
    const [y, m] = month.split('-').map(Number);
    month = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  return months;
}

export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
