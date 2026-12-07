import { pool } from '../../../db/pool';
import { effectiveChannels, parseChannelOverrides } from '../categories';

/**
 * The reads only the weekly recap needs, kept apart from facts.ts. Nothing here returns an email
 * address, and the only names are of members who cheered the recipient (shown to that member).
 */

export interface RecapSettings {
  groupName: string;
  /** groups.weekly_recap_enabled */
  weeklyRecapEnabled: boolean;
  /** The member's own switch for recap email (My notifications); deliver() checks it again */
  emailOn: boolean;
}

/** The group name and the two switches that decide whether a recap is worth building; null when the member is gone. */
export async function recapSettings(groupId: string, userId: string): Promise<RecapSettings | null> {
  const { rows } = await pool.query<{ name: string; weekly_recap_enabled: boolean; notification_channels: unknown }>(
    `SELECT g.name, g.weekly_recap_enabled, u.notification_channels
     FROM users u JOIN groups g ON g.id = u.group_id
     WHERE u.id = $1 AND g.id = $2`,
    [userId, groupId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    groupName: row.name,
    weeklyRecapEnabled: row.weekly_recap_enabled,
    emailOn: effectiveChannels(parseChannelOverrides(row.notification_channels)).recap.email,
  };
}

/** True when this dedupe key already has a row in notification_log (so a re-run can stop early). */
export async function recapAlreadySent(userId: string, dedupeKey: string): Promise<boolean> {
  const { rows } = await pool.query('SELECT 1 FROM notification_log WHERE user_id = $1 AND dedupe_key = $2 LIMIT 1', [
    userId,
    dedupeKey,
  ]);
  return rows.length > 0;
}

export interface LoggedDay {
  /** YYYY-MM-DD */
  day: string;
  /** Progress entries logged for that day (0 for a day that was only closed out) */
  entries: number;
}

/**
 * The days from `from` to `to` (inclusive, YYYY-MM-DD) on which the member logged anything or
 * closed the day out: the same days that count toward a streak. Oldest first.
 */
export async function loggedDays(userId: string, from: string, to: string): Promise<LoggedDay[]> {
  const { rows } = await pool.query<{ day: string; entries: number }>(
    `SELECT day::text AS day, SUM(entries)::int AS entries
     FROM (
       SELECT pe.logged_for AS day, COUNT(*) AS entries
       FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
       WHERE g.user_id = $1 AND pe.logged_for BETWEEN $2::date AND $3::date
       GROUP BY pe.logged_for
       UNION ALL
       SELECT dc.completed_date AS day, 0 AS entries
       FROM daily_completions dc
       WHERE dc.user_id = $1 AND dc.completed_date BETWEEN $2::date AND $3::date
     ) active
     GROUP BY day
     ORDER BY day`,
    [userId, from, to],
  );
  return rows.map((r) => ({ day: r.day, entries: Number(r.entries) }));
}

/** Display names of the other members who cheered this member's goals between the dates, first cheer first. */
export async function cheerNames(userId: string, from: string, to: string): Promise<string[]> {
  const { rows } = await pool.query<{ display_name: string }>(
    `SELECT u.display_name
     FROM likes l
     JOIN goals g ON g.id = l.goal_id
     JOIN users u ON u.id = l.liker_user_id
     WHERE g.user_id = $1 AND l.liker_user_id <> $1 AND l.liked_for BETWEEN $2::date AND $3::date
     GROUP BY u.id, u.display_name
     ORDER BY MIN(l.created_at)`,
    [userId, from, to],
  );
  return rows.map((r) => r.display_name);
}
