import { config } from '../../../config';
import { pool } from '../../../db/pool';
import { USUAL_HOUR_MIN_ENTRIES, USUAL_HOUR_WINDOW_DAYS } from '../usualHour';
import type { Trigger } from '../types';

/** The local hour the nightly step runs at. */
export const USUAL_HOUR_RUN_HOUR = 3;

/**
 * The member's most common log hour (0-23, their clock) over the last 28 days up to `now`, or null
 * with fewer than 5 entries. Same rule as `computeUsualLogHours` in usualHour.ts, for one member: a
 * tie goes to the earlier hour, and a zone the database does not know is read on the group's clock.
 */
export async function usualLogHourFor(userId: string, timeZone: string, now: Date): Promise<number | null> {
  const { rows } = await pool.query<{ hr: number; n: number }>(
    `SELECT EXTRACT(HOUR FROM pe.created_at AT TIME ZONE
              COALESCE((SELECT z.name FROM pg_timezone_names z WHERE z.name = $2::text), $3::text))::int AS hr,
            COUNT(*)::int AS n
     FROM progress_entries pe
     JOIN goals g ON g.id = pe.goal_id
     WHERE g.user_id = $1
       AND pe.created_at > $4::timestamptz - make_interval(days => $5::int)
       AND pe.created_at <= $4::timestamptz
     GROUP BY 1`,
    [userId, timeZone, config.timezone, now, USUAL_HOUR_WINDOW_DAYS],
  );

  let total = 0;
  let best: { hr: number; n: number } | null = null;
  for (const { hr, n } of rows) {
    total += n;
    if (best === null || n > best.n || (n === best.n && hr < best.hr)) best = { hr, n };
  }
  return best && total >= USUAL_HOUR_MIN_ENTRIES ? best.hr : null;
}

/**
 * Learns `users.usual_log_hour` once a night, at 03:00 on the member's own clock, so the check-in
 * can arrive just before the hour they usually log. Sends nothing.
 *
 * Per member rather than one `computeUsualLogHours` for everyone: members are at 03:00 at different
 * instants, and the planner would otherwise scan every member's last 28 days of entries on each of
 * the four runs in an hour. One member's 28 days is a small indexed read (`progress_entries_goal_created_idx`).
 * The four runs in the hour compute the same answer, and the UPDATE only writes when it changed, so
 * repeating is harmless.
 */
export const usualHourNightly: Trigger = {
  name: 'usual_hour_nightly',

  due: (user) => user.localHour === USUAL_HOUR_RUN_HOUR,

  async build(user, now) {
    const hour = await usualLogHourFor(user.id, user.timezone, now);
    await pool.query(
      'UPDATE users SET usual_log_hour = $1::smallint WHERE id = $2 AND usual_log_hour IS DISTINCT FROM $1::smallint',
      [hour, user.id],
    );
    return [];
  },
};
