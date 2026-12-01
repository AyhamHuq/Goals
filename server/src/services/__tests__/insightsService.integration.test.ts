/*
 * Runs the insights SQL against real Postgres: one group with two members and a second group
 * whose rows must never show up.
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});

import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../test/db';
import { getInsights } from '../insightsService';
import { listMembers } from '../manageService';

// Noon in New York on Dec 17, 2026
const NOW = new Date('2026-12-17T17:00:00Z');

let groupA: string;
let groupB: string;

async function addMember(groupId: string, name: string, createdAt: string) {
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO users (group_id, display_name, created_at) VALUES ($1, $2, $3) RETURNING id',
    [groupId, name, createdAt],
  );
  return rows[0].id;
}

async function addGoalWithEntries(userId: string, dates: string[]) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type)
     VALUES ($1, '2026-12', 'Read', 300, 'pages', 'total') RETURNING id`,
    [userId],
  );
  for (const d of dates) {
    await pool.query('INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, 10, $2)', [rows[0].id, d]);
  }
  return rows[0].id;
}

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  groupA = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('A') RETURNING id")).rows[0].id;
  groupB = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('B') RETURNING id")).rows[0].id;

  const alice = await addMember(groupA, 'Alice', '2026-11-01');
  await addMember(groupA, 'Bob', '2026-11-01'); // never logs
  const outsider = await addMember(groupB, 'Zed', '2026-11-01');

  await addGoalWithEntries(alice, ['2026-12-10', '2026-12-11', '2026-12-16']);
  await addGoalWithEntries(outsider, ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  await pool.query("INSERT INTO daily_completions (user_id, completed_date) VALUES ($1, '2026-12-10')", [alice]);
});

afterAll(async () => {
  await pool.query('TRUNCATE TABLE notification_log, daily_completions, likes, users, groups CASCADE');
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('getInsights (integration)', () => {
  it('counts only the admin’s group', async () => {
    const insights = await getInsights(groupA, 'month', NOW);
    expect(insights.range).toMatchObject({ key: 'month', from: '2026-12-01', to: '2026-12-17' });
    expect(insights.kpis.entries.count).toBe(3);
    expect(insights.kpis.active).toMatchObject({ count: 1, total: 2 });
    expect(insights.members.map((m) => m.display_name).sort()).toEqual(['Alice', 'Bob']);
  });

  it('computes the closed-out share over member-days since each member joined', async () => {
    const { closed_out } = (await getInsights(groupA, 'month', NOW)).kpis;
    // Both joined in November: 17 days each in December
    expect(closed_out).toMatchObject({ days: 1, possible: 34, pct: 3 });
  });

  it('builds a daily series over the whole range', async () => {
    const { series } = await getInsights(groupA, 'month', NOW);
    expect(series.granularity).toBe('day');
    expect(series.points).toHaveLength(17);
    expect(series.points.find((p) => p.date === '2026-12-10')).toEqual({ date: '2026-12-10', entries: 1, closed_out: 1 });
  });

  it('flags a member with no logs as inactive, with days logged out of days possible', async () => {
    const { members } = await getInsights(groupA, 'month', NOW);
    const alice = members.find((m) => m.display_name === 'Alice');
    const bob = members.find((m) => m.display_name === 'Bob');
    expect(alice).toMatchObject({ entries: 3, days_logged: 3, days_possible: 17, inactive: false });
    expect(bob).toMatchObject({ entries: 0, days_logged: 0, inactive: true });
  });

  it('returns a 4 x 7 "when people log" grid', async () => {
    const { when } = await getInsights(groupA, 'all', NOW);
    expect(when.cells).toHaveLength(4);
    expect(when.cells.every((row) => row.length === 7)).toBe(true);
  });
});

describe('listMembers (integration)', () => {
  it('lists the group, reports sign-in methods as arrays, and never leaks other groups', async () => {
    const members = await listMembers(groupA);
    expect(members).toHaveLength(2);
    expect(members.every((m) => Array.isArray(m.sign_in) && m.claimed === false)).toBe(true);
  });
});
