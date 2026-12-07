import { pool } from '../../../db/pool';
import { appToday } from '../../appClock';
import { compose } from '../composer';
import { loggedToday, streakFacts } from '../facts';
import type { Message, PlannerUser, Trigger } from '../types';

/** Only a streak worth protecting gets a message. */
export const STREAK_AT_RISK_MIN = 3;

/** How long a group's close-out settings are reused: one query per group, not one per member per run. */
const SETTINGS_TTL_MS = 5 * 60_000;

interface CloseoutSettings {
  enabled: boolean;
  hour: number;
}

const cache = new Map<string, { settings: CloseoutSettings; at: number }>();

/** For tests: forget every cached group. */
export function resetCloseoutSettingsCache(): void {
  cache.clear();
}

function cached(groupId: string, now: Date): CloseoutSettings | null {
  const hit = cache.get(groupId);
  if (!hit) return null;
  const age = now.getTime() - hit.at;
  return age >= 0 && age < SETTINGS_TTL_MS ? hit.settings : null;
}

/** The group's "remind before a day closes" switch and hour (its `closeout_hour`, default 21). */
async function closeoutSettings(groupId: string, now: Date): Promise<CloseoutSettings> {
  const hit = cached(groupId, now);
  if (hit) return hit;
  const { rows } = await pool.query<{ closeout_reminder_enabled: boolean; closeout_hour: number }>(
    'SELECT closeout_reminder_enabled, closeout_hour FROM groups WHERE id = $1',
    [groupId],
  );
  const settings: CloseoutSettings = rows[0]
    ? { enabled: rows[0].closeout_reminder_enabled, hour: rows[0].closeout_hour }
    : { enabled: false, hour: 21 };
  cache.set(groupId, { settings, at: now.getTime() });
  return settings;
}

/**
 * Streak at risk: for groups that switched "Remind before a day closes" on, one push at the group's
 * `closeout_hour` on the member's own clock to a member with a streak of at least 3 who has not
 * logged anything today. One log of anything keeps the streak, so the message says so.
 *
 * `due()` is synchronous and only sees the member, but the hour belongs to the group. It answers
 * from the cached group settings once they are loaded (so a group that is off, or not at its hour,
 * costs nothing), and says yes while they are not, so `build()` loads them.
 */
export const streakAtRisk: Trigger = {
  name: 'streak_at_risk',

  due(user: PlannerUser, now: Date) {
    if (!user.pushRemindersEnabled || user.remindersPausedAt !== null) return false;
    const settings = cached(user.groupId, now);
    return settings === null || (settings.enabled && settings.hour === user.localHour);
  },

  async build(user, now) {
    const settings = await closeoutSettings(user.groupId, now);
    if (!settings.enabled || settings.hour !== user.localHour) return [];

    if (await loggedToday(user.id, user.localDate, user.timezone)) return [];

    // The streak day is the group's, like the dashboard's
    const { streak } = await streakFacts(user.id, appToday(now));
    if (streak < STREAK_AT_RISK_MIN) return [];

    const message: Message = {
      kind: 'streak_at_risk',
      channel: 'push',
      dedupeKey: `streak_at_risk:${user.localDate}`,
      sentFor: user.localDate,
      ...compose('streak_at_risk', { streak }),
    };
    return [message];
  },
};
