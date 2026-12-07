import { pool } from '../../db/pool';
import { config } from '../../config';
import { logger } from '../../logger';
import { metrics } from '../../metrics';
import { appHour, appToday, isValidTimeZone, nextLocalHour } from '../appClock';
import { sendEmail } from '../emailService';
import { sendPushPayload } from '../pushService';
import { categoryOf, countsTowardCap, effectiveChannels, parseChannelOverrides } from './categories';
import type {
  Category,
  Channel,
  DeliveryResult,
  EmailContent,
  Message,
  NotificationKind,
  PushPayload,
} from './types';

const log = logger.child({ module: 'notifications' });

/** The columns of `users` that decide whether, when and how a message goes out. */
interface MemberSettings {
  notification_channels: unknown;
  timezone: string | null;
  quiet_start: number;
  quiet_end: number;
  daily_cap: number;
  reminders_paused_at: Date | null;
  push_reminders_enabled: boolean;
}

const MEMBER_SQL = `SELECT notification_channels, timezone, quiet_start, quiet_end, daily_cap,
                           reminders_paused_at, push_reminders_enabled
                    FROM users WHERE id = $1`;

/** The member's own zone when it is set and known, else the group's. */
export function zoneOf(member: Pick<MemberSettings, 'timezone'>): string {
  return member.timezone && isValidTimeZone(member.timezone) ? member.timezone : config.timezone;
}

/** True when `hour` falls in [start, end), where the window may wrap midnight (22 -> 7). */
export function inQuietHours(hour: number, start: number, end: number): boolean {
  if (start === end) return false; // no quiet hours
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** True when the member's switches say this category must not go out on this channel. */
function blockedByPreference(member: MemberSettings, category: Category, channel: Channel): boolean {
  if (!effectiveChannels(parseChannelOverrides(member.notification_channels))[category][channel]) return true;
  if (category === 'pace') {
    if (member.reminders_paused_at) return true;
    if (channel === 'push' && !member.push_reminders_enabled) return true;
  }
  return false;
}

/** The push fields stored with a row: what a queued send or a snooze needs later. */
function payloadOf(msg: Message): Omit<PushPayload, 'nid'> {
  return {
    title: msg.title,
    body: msg.body,
    url: msg.url,
    ...(msg.tag ? { tag: msg.tag } : {}),
    ...(msg.actions ? { actions: msg.actions } : {}),
  };
}

/** How many capped pushes the member got today on their own clock. */
async function pushesSentToday(userId: string, tz: string, now: Date): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM notification_log
     WHERE user_id = $1 AND channel = 'push' AND status = 'sent' AND category <> 'group'
       AND (sent_at AT TIME ZONE $2)::date = $3::date`,
    [userId, tz, appToday(now, tz)],
  );
  return rows[0]?.n ?? 0;
}

/** Writes the row that claims the dedupe key. No row back means the key was used before. */
async function claim(
  userId: string,
  msg: Message,
  category: Category,
  status: 'queued' | 'skipped' | 'sent',
  deliverAfter: Date | null,
  now: Date,
): Promise<string | null> {
  const payload = msg.channel === 'push' ? JSON.stringify(payloadOf(msg)) : null;
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO notification_log
       (user_id, notification_type, category, channel, goal_id, sent_by, sent_for, dedupe_key,
        status, deliver_after, payload, sent_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (user_id, dedupe_key) DO NOTHING
     RETURNING id`,
    [
      userId,
      msg.kind,
      category,
      msg.channel,
      msg.goalId ?? null,
      msg.sentBy ?? null,
      msg.sentFor,
      msg.dedupeKey,
      status,
      deliverAfter,
      payload,
      now,
    ],
  );
  return rows[0]?.id ?? null;
}

async function emailAddressOf(userId: string): Promise<string | null> {
  const { rows } = await pool.query<{ email: string | null }>(
    `SELECT a.email FROM users u JOIN auth_user a ON a.id = u.auth_user_id WHERE u.id = $1`,
    [userId],
  );
  return rows[0]?.email ?? null;
}

type SendOutcome = 'sent' | 'failed' | 'no_target';

/** The one send path, shared by deliver() and the queue flush. */
async function sendNow(
  userId: string,
  channel: Channel,
  push: PushPayload | null,
  email: EmailContent | undefined,
): Promise<SendOutcome> {
  try {
    if (channel === 'push') {
      if (!push) return 'failed';
      const { sent, failed } = await sendPushPayload(userId, push);
      if (sent > 0) return 'sent';
      return failed > 0 ? 'failed' : 'no_target';
    }
    if (!email) return 'failed';
    const to = await emailAddressOf(userId);
    if (!to) return 'no_target';
    await sendEmail({ to, ...email });
    return 'sent';
  } catch (err) {
    log.error({ err, userId, channel }, 'notification send failed');
    return 'failed';
  }
}

/** Marks a claimed row with how its send went. A device-less push is 'skipped', not 'failed'. */
async function record(id: string, outcome: SendOutcome, now: Date): Promise<void> {
  const status = outcome === 'no_target' ? 'skipped' : outcome;
  await pool.query(
    `UPDATE notification_log SET status = $2, sent_at = CASE WHEN $3::boolean THEN $4::timestamptz ELSE sent_at END
     WHERE id = $1`,
    [id, status, status === 'sent', now],
  );
}

/**
 * Sends one message to one member. Every notification in the app goes through here, in this order:
 *
 *  1. the member's switches (category and channel on? reminders paused?) -> skipped_pref
 *  2. quiet hours on the member's clock (push only) -> a queued row, sent by flushQueue()
 *  3. the daily limit (push, not group events) -> a skipped row, so a recap can mention it
 *  4. claim the dedupe key in notification_log -> duplicate if it was used before
 *  5. send the push payload or the email
 *  6. record sent, failed or skipped on the row
 *
 * `now` is only a parameter so tests can pick the time.
 */
export async function deliver(userId: string, msg: Message, now: Date = new Date()): Promise<DeliveryResult> {
  const category = msg.category ?? categoryOf(msg.kind);
  let result: DeliveryResult;
  try {
    result = await run(userId, msg, category, now);
  } catch (err) {
    metrics.notifications.inc({ category, channel: msg.channel, outcome: 'failed' });
    throw err;
  }
  metrics.notifications.inc({ category, channel: msg.channel, outcome: result.outcome });
  return result;
}

async function run(userId: string, msg: Message, category: Category, now: Date): Promise<DeliveryResult> {
  const { rows } = await pool.query<MemberSettings>(MEMBER_SQL, [userId]);
  const member = rows[0];
  if (!member) return { outcome: 'no_target' };

  if (blockedByPreference(member, category, msg.channel)) return { outcome: 'skipped_pref' };

  const tz = zoneOf(member);

  if (msg.channel === 'push' && inQuietHours(appHour(now, tz), member.quiet_start, member.quiet_end)) {
    const nid = await claim(userId, msg, category, 'queued', nextLocalHour(now, tz, member.quiet_end), now);
    return nid ? { outcome: 'queued', nid } : { outcome: 'duplicate' };
  }

  if (countsTowardCap(category, msg.channel) && (await pushesSentToday(userId, tz, now)) >= member.daily_cap) {
    const nid = await claim(userId, msg, category, 'skipped', null, now);
    return nid ? { outcome: 'skipped_cap', nid } : { outcome: 'duplicate' };
  }

  const nid = await claim(userId, msg, category, 'sent', null, now);
  if (!nid) return { outcome: 'duplicate' };

  const push: PushPayload | null = msg.channel === 'push' ? { ...payloadOf(msg), nid } : null;
  const sent = await sendNow(userId, msg.channel, push, msg.email);
  await record(nid, sent, now);
  return { outcome: sent, nid };
}

/**
 * A push for an event (a like, a join request, a challenge...) with its copy and dedupe key.
 * `sentFor` is today on the group's clock; pass `extra` to set a goal, an admin or a deep link.
 */
export function eventMessage(
  kind: NotificationKind,
  dedupeKey: string,
  title: string,
  body: string,
  extra: Partial<Message> = {},
): Message {
  return { kind, channel: 'push', dedupeKey, sentFor: appToday(), title, body, url: '/', ...extra };
}

export interface FlushResult {
  sent: number;
  failed: number;
  skipped: number;
}

interface QueuedRow {
  id: string;
  user_id: string;
  channel: Channel;
  category: Category;
  dedupe_key: string;
  payload: Omit<PushPayload, 'nid'> | null;
}

/**
 * Sends the queued rows whose `deliver_after` has passed (quiet hours that ended, snoozes), each
 * through the same send path as deliver(). A batch is claimed in one statement (deliver_after is
 * cleared), so two overlapping runs never send the same row. The member's switches and daily
 * limit are checked again; a snooze is a request, so it skips the limit.
 */
export async function flushQueue(now: Date = new Date()): Promise<FlushResult> {
  const { rows } = await pool.query<QueuedRow>(
    `UPDATE notification_log SET deliver_after = NULL
     WHERE id IN (
       SELECT id FROM notification_log
       WHERE status = 'queued' AND deliver_after <= $1
       ORDER BY deliver_after
       LIMIT 200
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id, user_id, channel, category, dedupe_key, payload`,
    [now],
  );
  const result: FlushResult = { sent: 0, failed: 0, skipped: 0 };
  for (const row of rows) {
    const outcome = await flushOne(row, now);
    if (outcome === 'sent') result.sent++;
    else if (outcome === 'failed') result.failed++;
    else result.skipped++;
    metrics.notifications.inc({
      category: row.category,
      channel: row.channel,
      outcome: outcome === 'sent' ? 'sent' : outcome === 'failed' ? 'failed' : 'no_target',
    });
  }
  return result;
}

async function flushOne(row: QueuedRow, now: Date): Promise<'sent' | 'failed' | 'skipped'> {
  try {
    const { rows } = await pool.query<MemberSettings>(MEMBER_SQL, [row.user_id]);
    const member = rows[0];
    const isSnooze = row.dedupe_key.endsWith(':snooze');
    if (
      !member ||
      !row.payload ||
      row.channel !== 'push' ||
      blockedByPreference(member, row.category, 'push') ||
      (!isSnooze &&
        countsTowardCap(row.category, 'push') &&
        (await pushesSentToday(row.user_id, zoneOf(member), now)) >= member.daily_cap)
    ) {
      await record(row.id, 'no_target', now);
      return 'skipped';
    }
    const outcome = await sendNow(row.user_id, 'push', { ...row.payload, nid: row.id }, undefined);
    await record(row.id, outcome, now);
    return outcome === 'no_target' ? 'skipped' : outcome;
  } catch (err) {
    log.error({ err, nid: row.id }, 'queued notification failed');
    await record(row.id, 'failed', now).catch(() => undefined);
    return 'failed';
  }
}
