/**
 * Learns when each member usually logs, so a check-in can arrive just before it: the most common
 * hour of `progress_entries.created_at`, on the member's own clock, over the last 28 days. A member
 * needs at least MIN_ENTRIES entries in the window; with fewer, `users.usual_log_hour` is NULL and
 * the fixed `reminder_hour` is used. Modelled on `whenPeopleLog` (insightsService), per member
 * instead of per group.
 *
 * Not scheduled here: a nightly trigger calls computeUsualLogHours(now).
 */
import { pool } from '../../db/pool';
import { config } from '../../config';

export const USUAL_HOUR_WINDOW_DAYS = 28;
export const USUAL_HOUR_MIN_ENTRIES = 5;

/**
 * The most common hour (0-23, member's clock) of each member's entries in the 28 days up to `now`,
 * written to `users.usual_log_hour` for every member: NULL when they have fewer than 5 entries.
 * A tie goes to the earlier hour. A member whose `timezone` the database does not know is read on
 * the group's clock (APP_TIMEZONE). Returns each member's resulting hour.
 */
export async function computeUsualLogHours(now: Date = new Date()): Promise<Map<string, number | null>> {
  const { rows } = await pool.query<{ user_id: string; hr: number; n: number }>(
    `WITH zones AS (
       SELECT u.id,
              COALESCE((SELECT z.name FROM pg_timezone_names z WHERE z.name = u.timezone), $2::text) AS tz
       FROM users u
     )
     SELECT g.user_id,
            EXTRACT(HOUR FROM pe.created_at AT TIME ZONE zones.tz)::int AS hr,
            COUNT(*)::int AS n
     FROM progress_entries pe
     JOIN goals g ON g.id = pe.goal_id
     JOIN zones ON zones.id = g.user_id
     WHERE pe.created_at > $1::timestamptz - make_interval(days => $3::int)
       AND pe.created_at <= $1::timestamptz
     GROUP BY 1, 2`,
    [now, config.timezone, USUAL_HOUR_WINDOW_DAYS],
  );

  const byUser = new Map<string, { total: number; best: { hr: number; n: number } }>();
  for (const { user_id, hr, n } of rows) {
    const entry = byUser.get(user_id) ?? { total: 0, best: { hr, n } };
    entry.total += n;
    if (n > entry.best.n || (n === entry.best.n && hr < entry.best.hr)) entry.best = { hr, n };
    byUser.set(user_id, entry);
  }

  const users = await pool.query<{ id: string }>('SELECT id FROM users');
  const result = new Map<string, number | null>();
  for (const { id } of users.rows) {
    const e = byUser.get(id);
    result.set(id, e && e.total >= USUAL_HOUR_MIN_ENTRIES ? e.best.hr : null);
  }

  const ids = [...result.keys()];
  if (ids.length > 0) {
    await pool.query(
      `UPDATE users SET usual_log_hour = v.hr
       FROM unnest($1::uuid[], $2::smallint[]) AS v(id, hr)
       WHERE users.id = v.id AND users.usual_log_hour IS DISTINCT FROM v.hr`,
      [ids, ids.map((id) => result.get(id))],
    );
  }
  return result;
}
