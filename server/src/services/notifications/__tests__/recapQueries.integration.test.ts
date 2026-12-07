/*
 * The recap's own reads against real Postgres: the days that count, who cheered, the switches and
 * the dedupe check. A second group's rows must never show up.
 */
jest.mock('../../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../../test/db');
  return { pool: createTestPool() };
});

import { pool } from '../../../db/pool';
import { runMigrations } from '../../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../../test/db';
import { cheerNames, loggedDays, recapAlreadySent, recapSettings } from '../triggers/recapQueries';

let group: string;
let other: string;
let omar: string;
let layla: string;
let adam: string;
let goal: string;

async function member(groupId: string, name: string, channels = '{}') {
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO users (group_id, display_name, notification_channels) VALUES ($1, $2, $3::jsonb) RETURNING id',
    [groupId, name, channels],
  );
  return rows[0].id;
}

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  group = (await pool.query<{ id: string }>("INSERT INTO groups (name, weekly_recap_enabled) VALUES ('The Huqs', TRUE) RETURNING id")).rows[0].id;
  other = (await pool.query<{ id: string }>("INSERT INTO groups (name, weekly_recap_enabled) VALUES ('Others', FALSE) RETURNING id")).rows[0].id;
  omar = await member(group, 'Omar');
  layla = await member(group, 'Layla', '{"recap": {"email": false}}');
  adam = await member(group, 'Adam');
  goal = (
    await pool.query<{ id: string }>(
      `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type)
       VALUES ($1, '2026-12', 'Goal', 100, 'miles', 'total') RETURNING id`,
      [omar],
    )
  ).rows[0].id;
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('loggedDays', () => {
  beforeAll(async () => {
    await pool.query(
      `INSERT INTO progress_entries (goal_id, value, logged_for) VALUES
         ($1, 5, '2026-11-29'),  -- before the week
         ($1, 5, '2026-11-30'), ($1, 5, '2026-11-30'), ($1, 2, '2026-11-30'),
         ($1, 5, '2026-12-03'),
         ($1, 5, '2026-12-07')   -- after the week`,
      [goal],
    );
    await pool.query(
      `INSERT INTO daily_completions (user_id, completed_date) VALUES
         ($1, '2026-12-03'), ($1, '2026-12-05'), ($1, '2026-12-08')`,
      [omar],
    );
  });

  it('lists each day with a log or a close-out in the window, with how many entries it had', async () => {
    await expect(loggedDays(omar, '2026-11-30', '2026-12-06')).resolves.toEqual([
      { day: '2026-11-30', entries: 3 },
      { day: '2026-12-03', entries: 1 }, // logged and closed out: one day
      { day: '2026-12-05', entries: 0 }, // closed out only
    ]);
  });

  it('is empty for a member with nothing that week', async () => {
    await expect(loggedDays(layla, '2026-11-30', '2026-12-06')).resolves.toEqual([]);
  });
});

describe('cheerNames', () => {
  beforeAll(async () => {
    await pool.query(
      `INSERT INTO likes (goal_id, liked_for, liker_user_id, created_at) VALUES
         ($1, '2026-12-02', $3, '2026-12-02T10:00:00Z'),
         ($1, '2026-12-03', $3, '2026-12-03T10:00:00Z'),
         ($1, '2026-12-04', $2, '2026-12-04T10:00:00Z'),
         ($1, '2026-12-09', $2, '2026-12-09T10:00:00Z'),
         ($1, '2026-12-05', $4, '2026-12-05T10:00:00Z')`,
      [goal, layla, adam, omar],
    );
  });

  it('names each member who cheered in the window once, first cheer first, never the member themselves', async () => {
    await expect(cheerNames(omar, '2026-11-30', '2026-12-06')).resolves.toEqual(['Adam', 'Layla']);
  });

  it('is empty for someone nobody cheered', async () => {
    await expect(cheerNames(adam, '2026-11-30', '2026-12-06')).resolves.toEqual([]);
    await expect(cheerNames(omar, '2026-12-20', '2026-12-26')).resolves.toEqual([]);
  });
});

describe('recapSettings', () => {
  it('reads the group name, its switch and the member\'s own recap email choice', async () => {
    await expect(recapSettings(group, omar)).resolves.toEqual({ groupName: 'The Huqs', weeklyRecapEnabled: true, emailOn: true });
    await expect(recapSettings(group, layla)).resolves.toEqual({ groupName: 'The Huqs', weeklyRecapEnabled: true, emailOn: false });
  });

  it('is null when the member is not in that group', async () => {
    await expect(recapSettings(other, omar)).resolves.toBeNull();
    await expect(recapSettings(group, '00000000-0000-4000-8000-000000000000')).resolves.toBeNull();
  });

  it('reports a group that turned the recap off', async () => {
    const stranger = await member(other, 'Zed');
    await expect(recapSettings(other, stranger)).resolves.toMatchObject({ groupName: 'Others', weeklyRecapEnabled: false });
  });
});

describe('recapAlreadySent', () => {
  it('is true only for the member and key that have a row', async () => {
    await pool.query(
      `INSERT INTO notification_log (user_id, notification_type, category, channel, sent_for, dedupe_key, status)
       VALUES ($1, 'weekly_recap', 'recap', 'email', '2026-12-06', 'weekly_recap:2026-12-06', 'sent')`,
      [omar],
    );
    await expect(recapAlreadySent(omar, 'weekly_recap:2026-12-06')).resolves.toBe(true);
    await expect(recapAlreadySent(omar, 'weekly_recap:2026-12-13')).resolves.toBe(false);
    await expect(recapAlreadySent(adam, 'weekly_recap:2026-12-06')).resolves.toBe(false);
  });
});
