import { pool } from '../db/pool';

/** Return a YYYY-MM-DD string from a Date using UTC parts (avoids timezone shifts). */
function toUtcDateStr(d: Date): string {
  return d.toISOString().split('T')[0];
}

/** Subtract N days from a YYYY-MM-DD string, returning a new YYYY-MM-DD string. */
function subtractDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().split('T')[0];
}

/**
 * Compute the current streak for a user: consecutive days (ending today or yesterday)
 * with any activity: a progress entry on any of their goals (`progress_entries.logged_for`)
 * or a close-out (`daily_completions.completed_date`). One log of anything keeps the streak.
 *
 * Grace period: if a user was active yesterday but not yet today, the streak is still
 * alive — they have until end of day. The streak resets only when the last active day
 * is 2+ days ago.
 */
export async function getUserStreak(userId: string, referenceDate?: Date): Promise<number> {
  const ref = referenceDate ?? new Date();
  const todayStr = toUtcDateStr(ref);
  const yesterdayStr = subtractDays(todayStr, 1);

  // A day counts if the member logged progress on any of their goals (even an archived one)
  // or closed the day out. UNION de-duplicates days that have both.
  const result = await pool.query(
    `SELECT day::text AS completed_date
     FROM (
       SELECT pe.logged_for AS day
       FROM progress_entries pe
       JOIN goals g ON g.id = pe.goal_id
       WHERE g.user_id = $1
       UNION
       SELECT completed_date AS day
       FROM daily_completions
       WHERE user_id = $1
     ) active_days
     WHERE day <= $2
     ORDER BY day DESC`,
    [userId, todayStr],
  );

  const dates: Set<string> = new Set(
    result.rows.map((r: { completed_date: string }) => r.completed_date.split('T')[0]),
  );

  if (dates.size === 0) return 0;

  const todayInSet = dates.has(todayStr);
  const yesterdayInSet = dates.has(yesterdayStr);

  // No activity today or yesterday → streak is broken
  if (!todayInSet && !yesterdayInSet) return 0;

  // Start counting from today if logged today, otherwise from yesterday (grace period)
  let streak = 0;
  let cursor = todayInSet ? todayStr : yesterdayStr;

  while (dates.has(cursor)) {
    streak++;
    cursor = subtractDays(cursor, 1);
  }

  return streak;
}
