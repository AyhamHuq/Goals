/*
 * deliver() and flushQueue() against real Postgres: the SQL they run (the claim with
 * ON CONFLICT, the member-local day in the cap count, the queue claim) and the rows they leave.
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});
const mockSendPush = jest.fn();
jest.mock('../pushService', () => ({ sendPushPayload: (...args: unknown[]) => mockSendPush(...args) }));
const mockSendEmail = jest.fn();
jest.mock('../emailService', () => ({ sendEmail: (...args: unknown[]) => mockSendEmail(...args) }));

import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../test/db';
import { deliver, flushQueue } from '../notifications/dispatcher';
import type { Message } from '../notifications/types';

let groupId: string;
let userId: string;

// 15:00 UTC on a Sunday
const NOON = new Date('2026-12-06T15:00:00Z');

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  groupId = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('Dispatch') RETURNING id")).rows[0].id;
});

beforeEach(async () => {
  await pool.query('DELETE FROM notification_log');
  await pool.query('DELETE FROM users');
  userId = (
    await pool.query<{ id: string }>(
      `INSERT INTO users (group_id, display_name, push_reminders_enabled, timezone, quiet_start, quiet_end, daily_cap)
       VALUES ($1, 'Layla', TRUE, 'UTC', 22, 7, 2) RETURNING id`,
      [groupId],
    )
  ).rows[0].id;
  mockSendPush.mockReset().mockResolvedValue({ sent: 1, failed: 0 });
  mockSendEmail.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

const message = (over: Partial<Message> = {}): Message => ({
  kind: 'pace_checkin',
  channel: 'push',
  dedupeKey: 'pace_checkin:2026-12-06',
  sentFor: '2026-12-06',
  title: 'Reading: 12 pages keeps you on pace',
  body: "You're 4 pages behind.",
  url: '/?log=x&amount=12',
  tag: 'pace',
  actions: [{ action: 'log', title: 'Log 12 pages' }],
  ...over,
});

const rows = () =>
  pool
    .query(
      `SELECT notification_type, category, channel, status, dedupe_key, sent_for::text AS sent_for, sent_by,
              goal_id, deliver_after, payload
       FROM notification_log WHERE user_id = $1 ORDER BY dedupe_key`,
      [userId],
    )
    .then((r) => r.rows);

describe('deliver against Postgres', () => {
  it('claims the key, sends the payload with the row id as nid, and marks the row sent', async () => {
    const adminId = userId;
    const result = await deliver(userId, message({ sentBy: adminId }), NOON);
    expect(result.outcome).toBe('sent');
    expect(result.nid).toBeDefined();

    expect(mockSendPush).toHaveBeenCalledWith(userId, {
      title: 'Reading: 12 pages keeps you on pace',
      body: "You're 4 pages behind.",
      url: '/?log=x&amount=12',
      tag: 'pace',
      actions: [{ action: 'log', title: 'Log 12 pages' }],
      nid: result.nid,
    });
    const [row] = await rows();
    expect(row).toMatchObject({
      notification_type: 'pace_checkin',
      category: 'pace',
      channel: 'push',
      status: 'sent',
      dedupe_key: 'pace_checkin:2026-12-06',
      sent_for: '2026-12-06',
      sent_by: adminId,
    });
    expect(row.payload).toMatchObject({ title: 'Reading: 12 pages keeps you on pace', url: '/?log=x&amount=12' });
  });

  it('sends a key once: the second call is a duplicate and nothing is sent', async () => {
    await deliver(userId, message(), NOON);
    await expect(deliver(userId, message(), NOON)).resolves.toEqual({ outcome: 'duplicate' });
    expect(mockSendPush).toHaveBeenCalledTimes(1);
    expect(await rows()).toHaveLength(1);
  });

  it('records a device-less push as skipped, and a failed one as failed', async () => {
    mockSendPush.mockResolvedValueOnce({ sent: 0, failed: 0 }).mockResolvedValueOnce({ sent: 0, failed: 1 });
    await deliver(userId, message({ dedupeKey: 'a' }), NOON);
    await deliver(userId, message({ dedupeKey: 'b' }), NOON);
    expect((await rows()).map((r) => [r.dedupe_key, r.status])).toEqual([['a', 'skipped'], ['b', 'failed']]);
  });

  it('stops at the daily limit with a skipped row, lets group events through, and ignores yesterday', async () => {
    await deliver(userId, message({ dedupeKey: 'one' }), NOON);
    await deliver(userId, message({ dedupeKey: 'two', kind: 'like', tag: undefined }), NOON);
    const third = await deliver(userId, message({ dedupeKey: 'three', kind: 'streak_at_risk' }), NOON);
    expect(third.outcome).toBe('skipped_cap');
    const group = await deliver(userId, message({ dedupeKey: 'g', kind: 'join_request' }), NOON);
    expect(group.outcome).toBe('sent');
    expect(mockSendPush).toHaveBeenCalledTimes(3);
    expect((await rows()).map((r) => [r.dedupe_key, r.status])).toEqual([
      ['g', 'sent'],
      ['one', 'sent'],
      ['three', 'skipped'],
      ['two', 'sent'],
    ]);
  });

  it('counts the day on the member clock', async () => {
    // Tokyo is UTC+9: 15:00 UTC on the 6th is already the 7th there, so two pushes sent at
    // 13:00 UTC and 14:00 UTC on the 6th belong to "yesterday" and don't count against today's cap
    await pool.query("UPDATE users SET timezone = 'Asia/Tokyo', quiet_start = 0, quiet_end = 0 WHERE id = $1", [userId]);
    await pool.query(
      `INSERT INTO notification_log (user_id, notification_type, category, sent_for, dedupe_key, status, sent_at)
       VALUES ($1, 'pace_checkin', 'pace', '2026-12-06', 'old1', 'sent', '2026-12-06T13:00:00Z'),
              ($1, 'pace_checkin', 'pace', '2026-12-06', 'old2', 'sent', '2026-12-06T14:00:00Z')`,
      [userId],
    );
    await expect(deliver(userId, message({ dedupeKey: 'today', sentFor: '2026-12-07' }), NOON)).resolves.toMatchObject({
      outcome: 'sent',
    });
    // The same two rows count against a member in UTC, where they fall on the 6th
    await pool.query("UPDATE users SET timezone = 'UTC' WHERE id = $1", [userId]);
    await expect(deliver(userId, message({ dedupeKey: 'again' }), NOON)).resolves.toMatchObject({
      outcome: 'skipped_cap',
    });
  });

  it('honours the member switches: a category turned off leaves no row', async () => {
    await pool.query(`UPDATE users SET notification_channels = '{"pace": {"push": false}}' WHERE id = $1`, [userId]);
    await expect(deliver(userId, message(), NOON)).resolves.toEqual({ outcome: 'skipped_pref' });
    expect(await rows()).toHaveLength(0);
    await pool.query('UPDATE users SET notification_channels = $2, reminders_paused_at = NOW() WHERE id = $1', [userId, '{}']);
    await expect(deliver(userId, message(), NOON)).resolves.toEqual({ outcome: 'skipped_pref' });
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it('emails the address on the login, and records no_target without one', async () => {
    const email: Message = message({
      kind: 'planning_email',
      channel: 'email',
      dedupeKey: 'planning:2026-12:email',
      email: { subject: 'Plan December', html: '<p>Hi</p>', text: 'Hi' },
    });
    await expect(deliver(userId, email, NOON)).resolves.toMatchObject({ outcome: 'no_target' });
    expect(mockSendEmail).not.toHaveBeenCalled();

    await pool.query('DELETE FROM notification_log');
    await pool.query(
      `INSERT INTO auth_user ("id", "name", "email") VALUES ('auth-dispatch', 'Layla', 'layla@example.com')
       ON CONFLICT DO NOTHING`,
    );
    await pool.query("UPDATE users SET auth_user_id = 'auth-dispatch' WHERE id = $1", [userId]);
    await expect(deliver(userId, email, NOON)).resolves.toMatchObject({ outcome: 'sent' });
    expect(mockSendEmail).toHaveBeenCalledWith({
      to: 'layla@example.com',
      subject: 'Plan December',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    const [row] = await rows();
    expect(row).toMatchObject({ channel: 'email', category: 'planning', status: 'sent', payload: null });
    await pool.query("UPDATE users SET auth_user_id = NULL WHERE id = $1", [userId]);
    await pool.query("DELETE FROM auth_user WHERE id = 'auth-dispatch'");
  });
});

describe('quiet hours and flushQueue against Postgres', () => {
  const lateNight = new Date('2026-12-06T23:30:00Z'); // inside 22 -> 7 in UTC
  const morning = new Date('2026-12-07T07:00:00Z');

  it('queues in quiet hours, then flushQueue sends the row once quiet hours end', async () => {
    const queued = await deliver(userId, message(), lateNight);
    expect(queued.outcome).toBe('queued');
    expect(mockSendPush).not.toHaveBeenCalled();
    const [row] = await rows();
    expect(row.status).toBe('queued');
    expect(row.deliver_after).toEqual(morning);

    // Not due yet
    await expect(flushQueue(new Date('2026-12-07T06:59:00Z'))).resolves.toEqual({ sent: 0, failed: 0, skipped: 0 });
    expect(mockSendPush).not.toHaveBeenCalled();

    // Due: sent through the same path, with the row id as the nid
    await expect(flushQueue(morning)).resolves.toEqual({ sent: 1, failed: 0, skipped: 0 });
    expect(mockSendPush).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({ title: 'Reading: 12 pages keeps you on pace', nid: queued.nid }),
    );
    expect((await rows())[0].status).toBe('sent');

    // Sent rows are never picked up again
    await expect(flushQueue(morning)).resolves.toEqual({ sent: 0, failed: 0, skipped: 0 });
    expect(mockSendPush).toHaveBeenCalledTimes(1);
  });

  it('answers duplicate for a key that is already queued', async () => {
    await deliver(userId, message(), lateNight);
    await expect(deliver(userId, message(), lateNight)).resolves.toEqual({ outcome: 'duplicate' });
    expect(await rows()).toHaveLength(1);
  });

  it('claims a row once even when two flushes run together', async () => {
    await deliver(userId, message(), lateNight);
    const [a, b] = await Promise.all([flushQueue(morning), flushQueue(morning)]);
    expect(a.sent + b.sent).toBe(1);
    expect(mockSendPush).toHaveBeenCalledTimes(1);
  });

  it('moves a failed queued send to failed', async () => {
    await deliver(userId, message(), lateNight);
    mockSendPush.mockResolvedValue({ sent: 0, failed: 1 });
    await expect(flushQueue(morning)).resolves.toEqual({ sent: 0, failed: 1, skipped: 0 });
    expect((await rows())[0].status).toBe('failed');
  });

  it('sends a due snooze row even over the daily limit', async () => {
    await pool.query("UPDATE users SET quiet_start = 0, quiet_end = 0 WHERE id = $1", [userId]);
    await deliver(userId, message({ dedupeKey: 'one' }), NOON);
    await deliver(userId, message({ dedupeKey: 'two' }), NOON);
    await pool.query(
      `INSERT INTO notification_log (user_id, notification_type, category, sent_for, dedupe_key, status, deliver_after, payload)
       VALUES ($1, 'pace_checkin', 'pace', '2026-12-06', 'one:snooze', 'queued', $2, '{"title":"T","body":"B","url":"/"}')`,
      [userId, NOON],
    );
    await expect(flushQueue(NOON)).resolves.toEqual({ sent: 1, failed: 0, skipped: 0 });
  });
});
