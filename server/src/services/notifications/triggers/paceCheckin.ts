import { pool } from '../../../db/pool';
import { addDays, appToday } from '../../appClock';
import { LAPSE_AFTER_DAYS, daysQuiet, lastActiveDate } from '../activity';
import { compose } from '../composer';
import { goalFacts, loggedToday, pickFocusGoal } from '../facts';
import type { Message, PlannerUser, Trigger } from '../types';

/** After this many pace check-ins in a row went unopened, they drop to every other day. */
const BACK_OFF_AFTER = 5;

/** The hour (member's clock) the check-in goes out: the learned hour with smart timing, else the fixed one. */
function checkinHour(user: PlannerUser): number {
  return user.smartTiming ? (user.usualLogHour ?? user.reminderHour) : user.reminderHour;
}

/**
 * Whether the last BACK_OFF_AFTER pace check-ins were all left unopened and one went out yesterday
 * (member's local date): then today is a day off, which makes it every other day until one is opened.
 */
async function backedOffToday(user: PlannerUser): Promise<boolean> {
  const { rows } = await pool.query<{ sent_for: string; opened_at: Date | null }>(
    `SELECT sent_for::text AS sent_for, opened_at
     FROM notification_log
     WHERE user_id = $1 AND notification_type = 'pace_checkin' AND status = 'sent'
       AND dedupe_key NOT LIKE '%:snooze'
     ORDER BY sent_at DESC
     LIMIT 5`,
    [user.id],
  );
  if (rows.length < BACK_OFF_AFTER || rows.some((r) => r.opened_at !== null)) return false;
  const yesterday = addDays(user.localDate, -1);
  return rows.some((r) => r.sent_for === yesterday);
}

/**
 * The daily pace check-in: one push at the member's check-in hour naming the goal that most needs
 * attention and the amount that puts it back on pace. Not sent when they already logged today (their
 * clock), when they have gone quiet long enough for the lapse journey to take over, when no goal
 * needs anything today or all of them are resting, or on the off days of the back-off.
 */
export const paceCheckin: Trigger = {
  name: 'pace_checkin',

  due(user) {
    return user.pushRemindersEnabled && user.remindersPausedAt === null && user.localHour === checkinHour(user);
  },

  async build(user, now) {
    if (await loggedToday(user.id, user.localDate, user.timezone)) return [];

    // Goal months and the quiet-day count stay on the group's clock, like the dashboard
    const today = appToday(now);
    const quiet = daysQuiet(await lastActiveDate(user.id, user.localDate), today);
    if (quiet !== null && quiet >= LAPSE_AFTER_DAYS) return [];

    // A member with no goals has no focus goal, so nothing is sent
    const focus = pickFocusGoal(await goalFacts(user.id, today, { memberDay: user.localDate }));
    if (!focus) return [];

    if (await backedOffToday(user)) return [];

    const message: Message = {
      kind: 'pace_checkin',
      channel: 'push',
      dedupeKey: `pace_checkin:${user.localDate}`,
      sentFor: user.localDate,
      goalId: focus.goalId,
      ...compose('pace_checkin', { goal: focus, localDate: today, localHour: user.localHour }),
    };
    return [message];
  },
};
