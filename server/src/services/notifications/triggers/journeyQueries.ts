import { pool } from '../../../db/pool';
import { monthBounds, overlapsSql } from '../../goalDates';
import { fmt, smallestLogFor } from '../composer';
import type { GoalFacts, PlannerUser } from '../types';

/**
 * Small queries and helpers shared by the two journeys (lapse and planning). The wording lives in
 * composer.ts and emails.ts; the dates come from appClock.ts.
 */

/**
 * The hour the member's daily check-in goes out, on their clock: their usual log hour when smart
 * timing is on and one has been learned, else their reminder hour.
 */
export function checkInHour(user: PlannerUser): number {
  return user.smartTiming ? (user.usualLogHour ?? user.reminderHour) : user.reminderHour;
}

/**
 * How many goals of the member run in `periodKey` (YYYY-MM): active or waiting for approval,
 * not archived. A goal a group admin rejected doesn't count (the member still has none).
 */
export async function countGoalsInPeriod(userId: string, periodKey: string): Promise<number> {
  const { first, last } = monthBounds(periodKey);
  const { rows } = await pool.query<{ n: string }>(
    `SELECT COUNT(*)::text AS n
     FROM goals g
     WHERE g.user_id = $1 AND ${overlapsSql('$2', '$3')} AND g.status <> 'rejected' AND NOT g.is_archived`,
    [userId, first, last],
  );
  return Number(rows[0]?.n ?? 0);
}

/**
 * Pauses the member's reminders (the last step of the lapse journey) unless they already are.
 * Any log clears it again (routes/progress.ts). Answers true when this call set it.
 */
export async function pauseReminders(userId: string, now: Date): Promise<boolean> {
  const { rowCount } = await pool.query(
    'UPDATE users SET reminders_paused_at = $2 WHERE id = $1 AND reminders_paused_at IS NULL',
    [userId, now],
  );
  return (rowCount ?? 0) > 0;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "December" for any YYYY-MM-DD or YYYY-MM. */
export function monthLabel(date: string): string {
  return MONTH_NAMES[Number(date.slice(5, 7)) - 1];
}

/** The smallest log that would count, from the focus goal first, else the first goal that has one. */
export function smallStepFor(goals: readonly GoalFacts[], focus: GoalFacts | null) {
  const ordered = focus ? [focus, ...goals.filter((g) => g.goalId !== focus.goalId)] : goals;
  for (const goal of ordered.filter((g) => !g.restDay)) {
    const quick = smallestLogFor(goal);
    if (quick) return quick;
  }
  return null;
}

/** "5 pages", "1 mile": the amount for an email line. */
export function amountLabel(amount: number, unit: string): string {
  const singular = amount === 1 && unit.length > 2 && unit.endsWith('s') && !unit.endsWith('ss') ? unit.slice(0, -1) : unit;
  return `${fmt(amount)} ${singular}`;
}
