import { config } from '../../config';
import { pool } from '../../db/pool';
import { logger } from '../../logger';
import { appHour, appToday, isValidTimeZone } from '../appClock';
import { deliver, flushQueue } from './dispatcher';
import { triggers } from './triggers';
import type { PlannerUser } from './types';

const log = logger.child({ module: 'notifications' });

interface MemberRow {
  id: string;
  group_id: string;
  display_name: string;
  timezone: string | null;
  smart_timing: boolean;
  usual_log_hour: number | null;
  reminder_hour: number;
  push_reminders_enabled: boolean;
  reminders_paused_at: Date | null;
  created_at: Date;
}

/** One member on their own clock: their saved zone, else the group's (APP_TIMEZONE). */
function toPlannerUser(row: MemberRow, now: Date): PlannerUser {
  const timezone = row.timezone && isValidTimeZone(row.timezone) ? row.timezone : config.timezone;
  return {
    id: row.id,
    groupId: row.group_id,
    displayName: row.display_name,
    timezone,
    localDate: appToday(now, timezone),
    localHour: appHour(now, timezone),
    smartTiming: row.smart_timing,
    usualLogHour: row.usual_log_hour,
    reminderHour: row.reminder_hour,
    pushRemindersEnabled: row.push_reminders_enabled,
    remindersPausedAt: row.reminders_paused_at,
    createdAt: row.created_at,
  };
}

/**
 * Runs every scheduled trigger for every member, each on the member's own clock. Called every 15
 * minutes: a trigger that is due for a whole local hour fires on up to four runs, and deliver()'s
 * dedupe keys make that send once.
 *
 * One member's or one trigger's failure is logged and the rest carry on. Only failing to load the
 * members throws, so the cron wrapper records the run as failed. Whatever happens, the run ends by
 * flushing the queue (pushes held for quiet hours or snoozed); a flush failure is logged, never thrown.
 */
export async function runPlanner(now: Date = new Date()): Promise<void> {
  try {
    await runTriggers(now);
  } finally {
    await flushHeldNotifications(now);
  }
}

async function flushHeldNotifications(now: Date): Promise<void> {
  try {
    await flushQueue(now);
  } catch (err) {
    log.error({ err }, 'flushing the notification queue failed');
  }
}

async function runTriggers(now: Date): Promise<void> {
  const { rows } = await pool.query<MemberRow>(
    `SELECT id, group_id, display_name, timezone, smart_timing, usual_log_hour, reminder_hour,
            push_reminders_enabled, reminders_paused_at, created_at
     FROM users
     WHERE group_id IS NOT NULL`,
  );

  for (const row of rows) {
    let user: PlannerUser;
    try {
      user = toPlannerUser(row, now);
    } catch (err) {
      log.error({ err, userId: row.id }, 'planner could not work out a member clock');
      continue;
    }

    for (const trigger of triggers) {
      try {
        if (!trigger.due(user, now)) continue;
        const messages = await trigger.build(user, now);
        for (const message of messages) {
          try {
            await deliver(user.id, message);
          } catch (err) {
            log.error(
              { err, userId: user.id, trigger: trigger.name, kind: message.kind },
              'notification delivery failed',
            );
          }
        }
      } catch (err) {
        log.error({ err, userId: user.id, trigger: trigger.name }, 'notification trigger failed');
      }
    }
  }
}
