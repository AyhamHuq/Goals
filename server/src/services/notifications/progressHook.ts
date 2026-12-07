import { config } from '../../config';
import { pool } from '../../db/pool';
import { appToday, isValidTimeZone } from '../appClock';
import { compose } from './composer';
import { deliver } from './dispatcher';
import { goalFacts } from './facts';
import { buildPaceGoal } from './pace';
import type { FrequencyType, GoalType } from '../../types';
import type { Message } from './types';

/**
 * The event hook behind `POST /api/progress`: what a log sets off. Called after the entry is
 * saved, never awaited by the request (the route logs a failure and carries on).
 *
 *  1. Any log clears `users.reminders_paused_at`, the pause the lapse journey sets at day 14, so
 *     check-ins start again.
 *  2. A log that takes a goal across 50%, 80% or 100% of its month sends a milestone. Several
 *     thresholds at once send only the highest. Crossing 100% with days left in the month sends
 *     "finished early" (with the offer of a stretch goal) instead of the 100% milestone.
 *
 * Corrections (0 or a negative amount) never send anything. Dedupe keys (`milestone:<goal>:<n>`,
 * `finished_early:<goal>`) make a threshold fire once per goal, even if a member logs it away and
 * back. "This month" is the group clock's month, the same as the dashboard's `period_key`.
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

export interface ProgressLogged {
  userId: string;
  goalId: string;
  /** The new `progress_entries.id`, left out of the "before" figure */
  entryId: string;
  /** The amount logged (a measurement goal's reading, or an amount added; <= 0 is a correction) */
  value: number;
}

interface GoalRow {
  period_key: string;
  frequency_type: FrequencyType;
  goal_type: GoalType;
  unit: string;
  target_value: string;
  start_value: string | null;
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
  return toNumber(raw) ?? toNumber(row.start_value) ?? parseFloat(row.target_value);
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
    `SELECT g.period_key, g.frequency_type, g.goal_type, g.unit, g.target_value, g.start_value,
            u.timezone,
            ${progressSql(true)} AS before_value,
            ${progressSql(false)} AS after_value
     FROM goals g
     JOIN users u ON u.id = g.user_id
     WHERE g.id = $1 AND g.user_id = $2 AND g.status = 'active' AND NOT g.is_archived`,
    [goalId, userId, today, entryId],
  );
  const row = rows[0];
  // Not an active goal of this month (a backfill into an earlier month earns no milestone)
  if (!row || row.period_key !== today.slice(0, 7)) return;

  const percentage = (current: number) =>
    buildPaceGoal(
      {
        periodKey: row.period_key,
        frequencyType: row.frequency_type,
        goalType: row.goal_type,
        target: parseFloat(row.target_value),
        startValue: toNumber(row.start_value),
        current,
        unit: row.unit,
      },
      today,
    ).percentage;

  const threshold = crossedThreshold(percentage(valueOf(row, row.before_value)), percentage(valueOf(row, row.after_value)));
  if (threshold === null) return;

  const goal = (await goalFacts(userId, today)).find((g) => g.goalId === goalId);
  if (!goal) return;

  const zone = row.timezone && isValidTimeZone(row.timezone) ? row.timezone : config.timezone;
  const sentFor = appToday(now, zone);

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
        ...compose('milestone', { goal, threshold }),
      };
  await deliver(userId, message, now);
}
