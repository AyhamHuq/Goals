/*
 * The notification_log claim of the admin nudge against real Postgres: it claims its dedupe key
 * once, and a second nudge sends nothing. (The daily reminder and close-out claims moved to the
 * planner triggers; deliver() is covered by the dispatcher tests.)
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
  it('lets an admin nudge a member once a day', async () => {
    await expect(nudgeMember(groupId, adminId, memberId)).resolves.toEqual({ status: 'ok', devices: 1 });
    await expect(nudgeMember(groupId, adminId, memberId)).resolves.toEqual({ status: 'already_nudged' });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(await logRows('nudge')).toEqual([
      { category: 'family', dedupe_key: `nudge:${appToday()}`, status: 'sent', channel: 'push' },
    ]);
  });
});
