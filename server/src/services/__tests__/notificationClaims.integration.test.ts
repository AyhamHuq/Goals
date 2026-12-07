/*
 * The notification_log claims (daily reminder, close-out reminder, admin nudge) against real
 * Postgres: each send claims its dedupe key once, and a second run sends nothing.
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});
const mockPush = jest.fn().mockResolvedValue({ sent: 1, failed: 0 });
jest.mock('../pushService', () => ({
  sendPushNotification: (...args: unknown[]) => mockPush(...args),
  sendPushPayload: (...args: unknown[]) => mockPush(...args),
}));

import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../test/db';
import { sendCloseoutReminders, sendDailyReminders } from '../reminderService';
import { nudgeMember } from '../manageService';
import { appToday } from '../appClock';

let groupId: string;
let adminId: string;
let memberId: string;

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  groupId = (
    await pool.query<{ id: string }>("INSERT INTO groups (name, closeout_reminder_enabled) VALUES ('Claims', TRUE) RETURNING id")
  ).rows[0].id;
  const add = async (name: string) =>
    (
      await pool.query<{ id: string }>(
        // No quiet hours and room under the daily limit, so the nudge (which goes through deliver())
        // is sent whatever time of day the test runs
        `INSERT INTO users (group_id, display_name, push_reminders_enabled, reminder_hour, quiet_start, quiet_end, daily_cap)
         VALUES ($1, $2, TRUE, 20, 0, 0, 3) RETURNING id`,
        [groupId, name],
      )
    ).rows[0].id;
  adminId = await add('Omar');
  memberId = await add('Layla');
  await pool.query(
    "INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, 'https://fcm.googleapis.com/x', 'k', 'a')",
    [memberId],
  );
});

beforeEach(() => mockPush.mockClear());

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

const logRows = (type: string) =>
  pool
    .query('SELECT category, dedupe_key, status, channel FROM notification_log WHERE user_id = $1 AND notification_type = $2', [
      memberId,
      type,
    ])
    .then((r) => r.rows);

describe('notification_log claims', () => {
  it('sends the daily reminder once, recording its category and dedupe key', async () => {
    await sendDailyReminders('2026-12-06', 20);
    await sendDailyReminders('2026-12-06', 20);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(await logRows('reminder_daily')).toEqual([
      { category: 'pace', dedupe_key: 'reminder_daily:2026-12-06', status: 'sent', channel: 'push' },
    ]);
  });

  it('sends the close-out reminder once', async () => {
    await pool.query("UPDATE notification_log SET sent_at = NOW() - INTERVAL '3 hours' WHERE user_id = $1", [memberId]);
    await sendCloseoutReminders('2026-12-06');
    await sendCloseoutReminders('2026-12-06');
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(await logRows('reminder_closeout')).toEqual([
      { category: 'streak', dedupe_key: 'reminder_closeout:2026-12-06', status: 'sent', channel: 'push' },
    ]);
  });

  it('lets an admin nudge a member once a day', async () => {
    await expect(nudgeMember(groupId, adminId, memberId)).resolves.toEqual({ status: 'ok', devices: 1 });
    await expect(nudgeMember(groupId, adminId, memberId)).resolves.toEqual({ status: 'already_nudged' });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(await logRows('nudge')).toEqual([
      { category: 'family', dedupe_key: `nudge:${appToday()}`, status: 'sent', channel: 'push' },
    ]);
  });
});
