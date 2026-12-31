import { pool } from '../db/pool';
import { config } from '../config';
import { appToday, daysBetween } from './appClock';
import { arrivedBySql } from './goalDates';
import { createClaimToken } from './claimService';
import { deliver } from './notifications/dispatcher';
import { composedEvent } from './notifications/events';
import { isUuid } from './accessService';

/** A member counts as inactive after this many days without a log or close-out. */
export const INACTIVE_AFTER_DAYS = 3;

export interface ManageMember {
  id: string;
  display_name: string;
  avatar_color: string;
  role: 'admin' | 'member';
  claimed: boolean;
  /** 'email' and/or 'google'; empty while the profile is unclaimed */
  sign_in: string[];
  reminders_on: boolean;
  reminder_hour: number;
  devices: number;
  last_logged_on: string | null;
  days_since_log: number;
  inactive: boolean;
  nudged_today: boolean;
}

/** The group's members with what the admin panel shows. Never includes auth ids or emails. */
export async function listMembers(groupId: string, today: string = appToday()): Promise<ManageMember[]> {
  const { rows } = await pool.query(
    `SELECT u.id, u.display_name, u.avatar_color, u.role, u.created_at,
            u.auth_user_id IS NOT NULL AS claimed,
            ARRAY(SELECT DISTINCT CASE a."providerId" WHEN 'credential' THEN 'email' ELSE a."providerId" END
                  FROM auth_account a WHERE a."userId" = u.auth_user_id ORDER BY 1) AS sign_in,
            u.push_reminders_enabled AS reminders_on, u.reminder_hour,
            (SELECT COUNT(*)::int FROM push_subscriptions ps WHERE ps.user_id = u.id) AS devices,
            GREATEST(
              (SELECT MAX(pe.logged_for) FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
               WHERE g.user_id = u.id AND pe.logged_for <= ${arrivedBySql('u', '$2', '$3')}),
              (SELECT MAX(dc.completed_date) FROM daily_completions dc WHERE dc.user_id = u.id)
            )::text AS last_logged_on,
            EXISTS (SELECT 1 FROM notification_log nl
                    WHERE nl.user_id = u.id AND nl.notification_type = 'nudge' AND nl.sent_for = $2) AS nudged_today
     FROM users u
     WHERE u.group_id = $1
     ORDER BY u.sort_order ASC, u.display_name ASC`,
    [groupId, today, config.timezone],
  );

  return rows.map((r) => {
    // Never logged: count from the day they joined
    const since = r.last_logged_on ?? new Date(r.created_at).toISOString().slice(0, 10);
    const days = Math.max(0, daysBetween(since, today));
    return {
      id: r.id,
      display_name: r.display_name,
      avatar_color: r.avatar_color,
      role: r.role,
      claimed: r.claimed,
      sign_in: r.sign_in ?? [],
      reminders_on: r.reminders_on,
      reminder_hour: r.reminder_hour,
      devices: r.devices,
      last_logged_on: r.last_logged_on ?? null,
      days_since_log: days,
      inactive: days >= INACTIVE_AFTER_DAYS,
      nudged_today: r.nudged_today,
    };
  });
}

export type ClaimLinkResult =
  | { status: 'ok'; token: string; expires_at: string }
  | { status: 'not_found' | 'already_claimed' };

/**
 * A one-time claim link for a profile nobody has claimed yet. Claimed profiles are refused:
 * redeeming a claim replaces the profile's login, which an admin must not be able to do.
 */
export async function createMemberClaimLink(groupId: string, memberId: string): Promise<ClaimLinkResult> {
  if (!isUuid(memberId)) return { status: 'not_found' };
  const { rows } = await pool.query(
    'SELECT auth_user_id FROM users WHERE id = $1 AND group_id = $2',
    [memberId, groupId],
  );
  if (rows.length === 0) return { status: 'not_found' };
  if (rows[0].auth_user_id) return { status: 'already_claimed' };

  // Older unused links stop working, so only the newest one is live
  await pool.query(
    'UPDATE profile_claims SET expires_at = NOW() WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()',
    [memberId],
  );
  const token = await createClaimToken(memberId);
  const { rows: made } = await pool.query<{ expires_at: string }>(
    'SELECT expires_at FROM profile_claims WHERE user_id = $1 ORDER BY expires_at DESC LIMIT 1',
    [memberId],
  );
  return { status: 'ok', token, expires_at: new Date(made[0].expires_at).toISOString() };
}

/** The public origin of the app, for links the server builds. */
export function appOrigin(): string {
  return config.betterAuthUrl.replace(/\/$/, '');
}

export type NudgeResult =
  | { status: 'ok'; devices: number }
  | { status: 'not_found' | 'self' | 'already_nudged' | 'no_devices' | 'not_now' };

/** Pushes a member "log something today": once per member per day, whoever the admin is. */
export async function nudgeMember(
  groupId: string,
  adminId: string,
  memberId: string,
): Promise<NudgeResult> {
  if (!isUuid(memberId)) return { status: 'not_found' };
  if (memberId === adminId) return { status: 'self' };

  const { rows } = await pool.query(
    `SELECT u.id, (SELECT COUNT(*)::int FROM push_subscriptions ps WHERE ps.user_id = u.id) AS devices,
            (SELECT display_name FROM users WHERE id = $3) AS admin_name
     FROM users u WHERE u.id = $1 AND u.group_id = $2`,
    [memberId, groupId, adminId],
  );
  if (rows.length === 0) return { status: 'not_found' };
  if (rows[0].devices === 0) return { status: 'no_devices' };

  // Once a day is an admin-facing rule (`nudged_today` in listMembers), so it runs on the group's
  // clock, not the member's. deliver() claims `nudge:<date>` once, so two admins' clicks race safely
  const today = appToday();
  const { outcome } = await deliver(
    memberId,
    composedEvent('nudge', `nudge:${today}`, { adminName: rows[0].admin_name }, { sentFor: today, sentBy: adminId }),
  );
  // Held for quiet hours (queued) still counts as nudged; a failed send is the push service's problem
  if (outcome === 'duplicate') return { status: 'already_nudged' };
  if (outcome === 'no_target') return { status: 'no_devices' };
  // Reachable, but not now: they switched family notifications off, or are at their daily limit
  if (outcome === 'skipped_pref' || outcome === 'skipped_cap') return { status: 'not_now' };
  return { status: 'ok', devices: rows[0].devices };
}
