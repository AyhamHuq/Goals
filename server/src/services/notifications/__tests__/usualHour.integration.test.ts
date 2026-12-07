/*
 * Runs the usual-hour query against real Postgres with members in different zones: the same
 * instant is a different local hour for each of them.
 */
jest.mock('../../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../../test/db');
  return { pool: createTestPool() };
});

import { pool } from '../../../db/pool';
import { config } from '../../../config';
import { runMigrations } from '../../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../../test/db';
import { appHour } from '../../appClock';
import { computeUsualLogHours } from '../usualHour';

const NOW = new Date('2026-12-17T12:00:00Z');

let groupId: string;

async function addMember(name: string, timezone: string | null, usualLogHour: number | null = null) {
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO users (group_id, display_name, timezone, usual_log_hour) VALUES ($1, $2, $3, $4) RETURNING id',
    [groupId, name, timezone, usualLogHour],
  );
  const goal = await pool.query<{ id: string }>(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type)
     VALUES ($1, '2026-12', 'Read', 300, 'pages', 'total') RETURNING id`,
    [rows[0].id],
  );
  return { id: rows[0].id, goalId: goal.rows[0].id };
}

/** One entry per UTC timestamp given. */
async function logAt(goalId: string, ...timestamps: string[]) {
  for (const t of timestamps) {
    await pool.query(
      "INSERT INTO progress_entries (goal_id, value, logged_for, created_at) VALUES ($1, 1, '2026-12-01', $2::timestamptz)",
      [goalId, t],
    );
  }
}

const daysAgo = (n: number, hourUtc: number) => {
  const d = new Date(NOW);
  d.setUTCDate(d.getUTCDate() - n);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d.toISOString();
};

async function usualHourOf(id: string) {
  const { rows } = await pool.query<{ usual_log_hour: number | null }>('SELECT usual_log_hour FROM users WHERE id = $1', [id]);
  return rows[0].usual_log_hour;
}

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  // Truncating users cascades to groups, so each test starts from an empty database and its own group
  await cleanTestDb(pool);
  groupId = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('A') RETURNING id")).rows[0].id;
});

afterAll(async () => {
  await pool.query('TRUNCATE TABLE notification_log, daily_completions, likes, users, groups CASCADE');
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('computeUsualLogHours', () => {
  it('reads each member on their own clock: 13:00 UTC is 8 in New York and 22 in Tokyo', async () => {
    const ny = await addMember('Omar', 'America/New_York');
    const tokyo = await addMember('Yuki', 'Asia/Tokyo');
    await logAt(ny.goalId, ...[1, 2, 3, 4, 5].map((d) => daysAgo(d, 13)));
    await logAt(tokyo.goalId, ...[1, 2, 3, 4, 5].map((d) => daysAgo(d, 13)));

    const result = await computeUsualLogHours(NOW);

    expect(result.get(ny.id)).toBe(8);
    expect(result.get(tokyo.id)).toBe(22);
    expect(await usualHourOf(ny.id)).toBe(8);
    expect(await usualHourOf(tokyo.id)).toBe(22);
  });

  it('takes the most common hour, across all of a member’s goals', async () => {
    const m = await addMember('Layla', 'UTC');
    const second = await pool.query<{ id: string }>(
      `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type)
       VALUES ($1, '2026-12', 'Run', 50, 'miles', 'total') RETURNING id`,
      [m.id],
    );
    await logAt(m.goalId, daysAgo(1, 7), daysAgo(2, 7), daysAgo(3, 20));
    await logAt(second.rows[0].id, daysAgo(4, 7), daysAgo(5, 20));
    expect((await computeUsualLogHours(NOW)).get(m.id)).toBe(7);
  });

  it('needs at least 5 entries, and leaves the hour NULL (clearing an old one) below that', async () => {
    const few = await addMember('Few', 'UTC', 9);
    const five = await addMember('Five', 'UTC');
    await logAt(few.goalId, ...[1, 2, 3, 4].map((d) => daysAgo(d, 9)));
    await logAt(five.goalId, ...[1, 2, 3, 4, 5].map((d) => daysAgo(d, 9)));
    const none = await addMember('None', 'UTC', 14);

    const result = await computeUsualLogHours(NOW);

    expect(result.get(few.id)).toBeNull();
    expect(result.get(five.id)).toBe(9);
    expect(result.get(none.id)).toBeNull();
    expect(await usualHourOf(few.id)).toBeNull();
    expect(await usualHourOf(none.id)).toBeNull();
    expect(await usualHourOf(five.id)).toBe(9);
  });

  it('looks back 28 days only, and not into the future', async () => {
    const m = await addMember('Old', 'UTC');
    await logAt(m.goalId, ...[29, 30, 31, 35, 40].map((d) => daysAgo(d, 6)), '2026-12-18T06:00:00Z');
    await logAt(m.goalId, daysAgo(1, 18), daysAgo(2, 18));
    // Only two entries are inside the window
    expect((await computeUsualLogHours(NOW)).get(m.id)).toBeNull();

    await logAt(m.goalId, daysAgo(27, 18), daysAgo(26, 18), daysAgo(25, 18));
    expect((await computeUsualLogHours(NOW)).get(m.id)).toBe(18);
  });

  it('breaks a tie toward the earlier hour', async () => {
    const m = await addMember('Tie', 'UTC');
    await logAt(m.goalId, daysAgo(1, 19), daysAgo(2, 19), daysAgo(3, 19), daysAgo(4, 8), daysAgo(5, 8), daysAgo(6, 8));
    expect((await computeUsualLogHours(NOW)).get(m.id)).toBe(8);
  });

  it("falls back to the group's clock when the member has no zone, or one the database does not know", async () => {
    const none = await addMember('NoZone', null);
    const bad = await addMember('BadZone', 'Not/AZone');
    await logAt(none.goalId, ...[1, 2, 3, 4, 5].map((d) => daysAgo(d, 15)));
    await logAt(bad.goalId, ...[1, 2, 3, 4, 5].map((d) => daysAgo(d, 15)));

    const expected = appHour(new Date(daysAgo(1, 15)), config.timezone);
    const result = await computeUsualLogHours(NOW);

    expect(result.get(none.id)).toBe(expected);
    expect(result.get(bad.id)).toBe(expected);
  });

  it('is fine with no members at all', async () => {
    await cleanTestDb(pool);
    expect((await computeUsualLogHours(NOW)).size).toBe(0);
  });
});
