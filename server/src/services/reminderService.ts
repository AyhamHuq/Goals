import { pool } from '../db/pool';
import { sendPushNotification } from './pushService';
import { getUserStreak } from './streakService';
import { appHour, appToday } from './appClock';
import { transitionExpiredChallenges } from './challengeService';
import { logger } from '../logger';

const log = logger.child({ module: 'reminders' });

/** The hour (on the group's clock) the optional "day is about to close" reminder goes out. */
export const CLOSEOUT_HOUR = 21;

interface EligibleUser {
  id: string;
  display_name: string;
}

/** Streaks are read as of midday on the day being reminded, whatever the server's own zone is. */
const noon = (date: string) => new Date(`${date}T12:00:00`);

/**
 * Takes today's slot for this reminder. Returns false when it was already taken, so two runs
 * that overlap (or a restart within the hour) never send the same reminder twice.
 */
async function claimSlot(userId: string, type: string, category: string, date: string): Promise<boolean> {
  const { rows } = await pool.query(
    `INSERT INTO notification_log (user_id, notification_type, category, sent_for, dedupe_key)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, dedupe_key) DO NOTHING
     RETURNING id`,
    [userId, type, category, date, `${type}:${date}`],
  );
  return rows.length > 0;
}

/**
 * One reminder a day per member, at the hour they chose, if they haven't closed out the day yet
 * and have a device to send it to.
 */
export async function sendDailyReminders(date: string, hour: number): Promise<void> {
  const { rows } = await pool.query<EligibleUser>(
    `SELECT u.id, u.display_name FROM users u
     WHERE u.push_reminders_enabled AND u.reminder_hour = $2
       AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM daily_completions dc WHERE dc.user_id = u.id AND dc.completed_date = $1)`,
    [date, hour],
  );

  for (const user of rows) {
    try {
      if (!(await claimSlot(user.id, 'reminder_daily', 'pace', date))) continue;
      const streak = await getUserStreak(user.id, noon(date));
      const body =
        streak > 0
          ? `Hey ${user.display_name}! ${streak}-day streak on the line. Log your progress today.`
          : `Hey ${user.display_name}! Haven't logged anything today yet. Time to check in on your goals.`;
      await sendPushNotification(user.id, 'Goals', body);
    } catch (err) {
      log.error({ err, userId: user.id }, 'daily reminder failed');
    }
  }
}

/**
 * For groups that turned it on: one more nudge at CLOSEOUT_HOUR for members who haven't logged
 * or closed out anything today (and didn't just get their daily reminder).
 */
export async function sendCloseoutReminders(date: string): Promise<void> {
  const { rows } = await pool.query<EligibleUser>(
    `SELECT u.id, u.display_name
     FROM users u JOIN groups g ON g.id = u.group_id
     WHERE g.closeout_reminder_enabled AND u.push_reminders_enabled
       AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM daily_completions dc WHERE dc.user_id = u.id AND dc.completed_date = $1)
       AND NOT EXISTS (SELECT 1 FROM progress_entries pe JOIN goals gl ON gl.id = pe.goal_id
                       WHERE gl.user_id = u.id AND pe.logged_for = $1)
       AND NOT EXISTS (SELECT 1 FROM notification_log nl
                       WHERE nl.user_id = u.id AND nl.notification_type = 'reminder_daily'
                         AND nl.sent_at > NOW() - INTERVAL '90 minutes')`,
    [date],
  );

  for (const user of rows) {
    try {
      if (!(await claimSlot(user.id, 'reminder_closeout', 'streak', date))) continue;
      const streak = await getUserStreak(user.id, noon(date));
      const body =
        streak > 0
          ? `${user.display_name}, your day closes soon. Log something to keep your ${streak}-day streak.`
          : `${user.display_name}, your day closes soon. Log something before midnight.`;
      await sendPushNotification(user.id, 'Goals', body);
    } catch (err) {
      log.error({ err, userId: user.id }, 'close-out reminder failed');
    }
  }
}

/** The hourly job: whatever is due at this hour on the group's clock. */
export async function runHourly(now: Date = new Date()): Promise<void> {
  const date = appToday(now);
  const hour = appHour(now);

  await sendDailyReminders(date, hour);
  if (hour === CLOSEOUT_HOUR) await sendCloseoutReminders(date);
  // Challenges that ended yesterday move to judging just after midnight
  if (hour === 0) await transitionExpiredChallenges();
}
