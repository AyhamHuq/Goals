import { pool } from '../../db/pool';
import { daysBetween } from '../appClock';

/**
 * The member's last active day up to `asOf` (their own today): the later of their last progress
 * entry (`logged_for`, any goal) and their last close-out. An entry logged ahead of `asOf` does not
 * count yet. null when they never logged. Same rule as Manage group's `days_since_log` and the
 * dashboard's `last_logged_on`.
 */
export async function lastActiveDate(userId: string, asOf: string): Promise<string | null> {
  const { rows } = await pool.query<{ last: string | null }>(
    `SELECT GREATEST(
       (SELECT MAX(pe.logged_for) FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
        WHERE g.user_id = $1 AND pe.logged_for <= $2),
       (SELECT MAX(dc.completed_date) FROM daily_completions dc WHERE dc.user_id = $1)
     )::text AS last`,
    [userId, asOf],
  );
  return rows[0]?.last ?? null;
}

/**
 * Whole days since the last active day, as of `today` (YYYY-MM-DD): 0 = active today, 3 = the
 * lapse journey's first step. null when the member never logged (that is the planning journey's case).
 */
export function daysQuiet(lastActive: string | null, today: string): number | null {
  if (!lastActive) return null;
  return Math.max(0, daysBetween(lastActive, today));
}

/** A member counts as lapsing from this many quiet days: the daily check-in stops, the journey starts. */
export const LAPSE_AFTER_DAYS = 3;
