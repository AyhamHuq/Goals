import { config } from '../../config';
import { pool } from '../../db/pool';
import { appToday, isValidTimeZone } from '../appClock';
import { compose } from './composer';
import { deliver } from './dispatcher';
import { goalFacts } from './facts';
import { phaseOn, progressOf } from '../goalPlan';
import type { PlanGoal } from '../goalPlan';
import { addDays } from '../appClock';
import type { TurnReached } from './composer';
import { GOAL_DATE_COLUMNS, planGoalOf } from '../goalDates';
import type { PlanRow } from '../goalDates';
import type { Message } from './types';

/**
 * The event hook behind `POST /api/progress`: what a log sets off. Called after the entry is
 * saved, never awaited by the request (the route logs a failure and carries on).
 *
 *  1. Any log clears `users.reminders_paused_at`, the pause the lapse journey sets at day 14, so
 *     check-ins start again.
 *  2. A log that takes a running goal across 50%, 80% or 100% of its whole target sends a
 *     milestone. Several thresholds at once send only the highest. Crossing 100% with days left
 *     in the goal sends
 *     "finished early" (with the offer of a stretch goal) instead of the 100% milestone.
 *     A reading goal with turning points sends no 50% or 80%: it sends one as each turning point
 *     is reached (`milestone:<goal>:turn:<n>`), and the 100% one at its target.
 *
 * Corrections (0 or a negative amount) never send anything. Dedupe keys (`milestone:<goal>:<n>`,
 * `finished_early:<goal>`) make a threshold fire once per goal, even if a member logs it away and
 * back. "Running" is by the group clock's day, the same as the dashboard's.
 */

export const MILESTONE_THRESHOLDS = [50, 80, 100] as const;
export type Threshold = (typeof MILESTONE_THRESHOLDS)[number];

/** The highest threshold that `after` reached and `before` had not; null when none. Pure. */
export function crossedThreshold(before: number, after: number): Threshold | null {
  let crossed: Threshold | null = null;
  for (const t of MILESTONE_THRESHOLDS) {
    if (before < t && after >= t) crossed = t;
  }
  return crossed;
}

/** The turning point that going from reading `before` to `after` on `day` reaches, if any. */
function turnCrossed(plan: PlanGoal, before: number, after: number, day: string): (TurnReached & { index: number }) | null {
  const phase = phaseOn(plan, day);
  if (!phase || phase.index === phase.count - 1 || phase.direction === 0) return null;
  const { direction, to, index, until } = phase;
  const reached = (reading: number) => (reading - to) * direction >= 0;
  if (reached(before) || !reached(after)) return null;
  const next = phaseOn(plan, addDays(until, 1))!;
  return { index, direction, reading: to, nextReading: next.to, nextUntil: next.until };
}

export interface ProgressLogged {
  userId: string;
  goalId: string;
  /** The new `progress_entries.id`, left out of the "before" figure */
  entryId: string;
  /** The amount logged (a measurement goal's reading, or an amount added; <= 0 is a correction) */
  value: number;
}

interface GoalRow extends PlanRow {
  timezone: string | null;
  before_value: string | null;
  after_value: string | null;
}

/**
 * SQL: the goal's progress as of $3 (a sum, or the latest reading for a measurement goal), with
 * or without the new entry. The same definition as facts.ts, so the percentages agree.
 */
const progressSql = (excludeEntry: boolean) => `
  CASE
    WHEN g.goal_type = 'measurement' THEN (
      SELECT pe.value FROM progress_entries pe
      WHERE pe.goal_id = g.id AND pe.logged_for <= $3::date ${excludeEntry ? 'AND pe.id <> $4' : ''}
      ORDER BY pe.logged_for DESC, pe.created_at DESC LIMIT 1)
    ELSE (
      SELECT COALESCE(SUM(pe.value), 0) FROM progress_entries pe
      WHERE pe.goal_id = g.id AND pe.logged_for <= $3::date ${excludeEntry ? 'AND pe.id <> $4' : ''})
  END`;

const toNumber = (v: string | null): number | null => (v == null ? null : parseFloat(v));

/** A goal's value with the dashboard's fallback for a measurement goal that has no reading. */
function valueOf(row: GoalRow, raw: string | null): number {
  return toNumber(raw) ?? Number(row.start_value ?? row.target_value);
}

export async function onProgressLogged(input: ProgressLogged, now: Date = new Date()): Promise<void> {
  const { userId, goalId, entryId, value } = input;

  // Any log, even a correction, shows the member is back
  await pool.query(
    'UPDATE users SET reminders_paused_at = NULL WHERE id = $1 AND reminders_paused_at IS NOT NULL',
    [userId],
  );

  if (!(value > 0)) return;

  const today = appToday(now);
  const { rows } = await pool.query<GoalRow>(
    `SELECT g.frequency_type, g.goal_type, g.target_value, g.start_value, g.schedule,
            ${GOAL_DATE_COLUMNS}, u.timezone,
            ${progressSql(true)} AS before_value,
            ${progressSql(false)} AS after_value
     FROM goals g
     JOIN users u ON u.id = g.user_id
     WHERE g.id = $1 AND g.user_id = $2 AND g.status = 'active' AND NOT g.is_archived`,
    [goalId, userId, today, entryId],
  );
  const row = rows[0];
  // Not an active goal running today (a backfill into one that is over earns no milestone)
  if (!row || today < row.start_date || today > row.end_date) return;

  const plan = planGoalOf(row);
  const percentage = (current: number) => progressOf(plan, current, today);

  const before = valueOf(row, row.before_value);
  const after = valueOf(row, row.after_value);
  const phased = plan.goal_type === 'measurement' && !!plan.schedule?.phases.length;
  const crossed = crossedThreshold(percentage(before), percentage(after));
  // Turning points take the place of the percentages on the way there
  const threshold = phased && crossed !== 100 ? null : crossed;
  const turn = phased ? turnCrossed(plan, before, after, today) : null;
  if (threshold === null && !turn) return;

  const goal = (await goalFacts(userId, today)).find((g) => g.goalId === goalId);
  if (!goal) return;

  const zone = row.timezone && isValidTimeZone(row.timezone) ? row.timezone : config.timezone;
  const sentFor = appToday(now, zone);

  if (turn) {
    await deliver(
      userId,
      {
        kind: 'milestone',
        channel: 'push',
        dedupeKey: `milestone:${goalId}:turn:${turn.index}`,
        sentFor,
        goalId,
        ...compose('milestone', { goal, turn, localDate: today }),
      },
      now,
    );
    return;
  }

  const finishedEarly = threshold === 100 && goal.daysLeft > 0;
  const message: Message = finishedEarly
    ? {
        kind: 'finished_early',
        channel: 'push',
        dedupeKey: `finished_early:${goalId}`,
        sentFor,
        goalId,
        ...compose('finished_early', { goal, localDate: today }),
      }
    : {
        kind: 'milestone',
        channel: 'push',
        dedupeKey: `milestone:${goalId}:${threshold}`,
        sentFor,
        goalId,
        ...compose('milestone', { goal, threshold: threshold! }),
      };
  await deliver(userId, message, now);
}
