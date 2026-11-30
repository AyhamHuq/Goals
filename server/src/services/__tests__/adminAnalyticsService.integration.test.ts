/*
 * Runs the admin analytics SQL against real Postgres: two groups with one member each, so a
 * scoped call must only ever see its own group's rows and an unscoped call sees both.
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});

import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../test/db';
import * as analytics from '../adminAnalyticsService';

const FROM = '2026-04-01';
const TO = '2026-04-30';

let groupA: string;
let groupB: string;
let userA: string;
let goalA: string;
let goalB: string;

async function seedGroup(name: string, member: string, entries: number) {
  const g = await pool.query<{ id: string }>('INSERT INTO groups (name) VALUES ($1) RETURNING id', [name]);
  const u = await pool.query<{ id: string }>(
    'INSERT INTO users (group_id, display_name) VALUES ($1, $2) RETURNING id',
    [g.rows[0].id, member],
  );
  const goal = await pool.query<{ id: string }>(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, created_at)
     VALUES ($1, '2026-04', 'Read', 10, 'pages', 'total', '2026-04-01') RETURNING id`,
    [u.rows[0].id],
  );
  for (let i = 0; i < entries; i++) {
    await pool.query(
      `INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, 1, $2)`,
      [goal.rows[0].id, `2026-04-0${i + 1}`],
    );
  }
  return { groupId: g.rows[0].id, userId: u.rows[0].id, goalId: goal.rows[0].id };
}

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  ({ groupId: groupA, userId: userA, goalId: goalA } = await seedGroup('Group A', 'Alice', 2));
  ({ groupId: groupB, goalId: goalB } = await seedGroup('Group B', 'Bob', 3));
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('admin analytics (integration)', () => {
  it('overview is scoped to the group, and global without one', async () => {
    const a = await analytics.getOverview(FROM, TO, groupA);
    const b = await analytics.getOverview(FROM, TO, groupB);
    const all = await analytics.getOverview(FROM, TO);
    expect([a.totalUsers, a.totalEntries, a.entriesLogged]).toEqual([1, 2, 2]);
    expect([b.totalUsers, b.totalEntries, b.entriesLogged]).toEqual([1, 3, 3]);
    expect([all.totalUsers, all.totalEntries, all.entriesLogged]).toEqual([2, 5, 5]);
    expect(a.activeUsers).toBe(1);
  });

  it('trends sum to the group entries', async () => {
    const sum = (rows: Array<{ entriesLogged: number }>) => rows.reduce((n, r) => n + r.entriesLogged, 0);
    expect(sum(await analytics.getTrends(FROM, TO, 'day', groupA))).toBe(2);
    expect(sum(await analytics.getTrends(FROM, TO, 'day'))).toBe(5);
  });

  it('heatmap respects the group, with and without a user', async () => {
    expect((await analytics.getHeatmap(2026, undefined, groupB)).reduce((n, d) => n + d.count, 0)).toBe(3);
    expect(await analytics.getHeatmap(2026, userA, groupB)).toEqual([]);
    expect((await analytics.getHeatmap(2026, userA, groupA)).length).toBe(2);
  });

  it('users list is scoped and carries the group name', async () => {
    const users = await analytics.getUsers(FROM, TO, groupA);
    expect(users.map(u => u.id)).toEqual([userA]);
    expect(users[0]).toMatchObject({ group_id: groupA, group_name: 'Group A', entries_count: 2 });
    expect((await analytics.getUsers(FROM, TO)).length).toBe(2);
  });

  it('user and goal detail include the group name and 404 across groups', async () => {
    const detail = await analytics.getUserDetail(userA, FROM, TO, groupA);
    expect(detail?.user).toMatchObject({ group_id: groupA, group_name: 'Group A' });
    expect(await analytics.getUserDetail(userA, FROM, TO, groupB)).toBeNull();

    const goal = await analytics.getGoalDetail(goalB, groupB);
    expect(goal?.goal).toMatchObject({ group_id: groupB, group_name: 'Group B' });
    expect(await analytics.getGoalDetail(goalA, groupB)).toBeNull();
    expect(await analytics.getGoalDetail(goalA)).not.toBeNull();
  });

  it('engagement and notifications run scoped and unscoped', async () => {
    const eng = await analytics.getEngagement(FROM, TO, groupA);
    expect(eng.topUsers.map(u => u.display_name)).toEqual(['Alice']);
    expect((await analytics.getEngagement(FROM, TO)).topUsers.length).toBe(2);

    const scoped = await analytics.getNotificationStats(groupA);
    expect(scoped.reminderEnabledCount).toBeLessThanOrEqual(1);
    expect((await analytics.getNotificationStats()).reminderEnabledCount).toBeGreaterThanOrEqual(scoped.reminderEnabledCount);
  });
});
