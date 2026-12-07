/*
 * getUserStreak against real Postgres: a day counts when the member logged progress on any of
 * their goals (progress_entries.logged_for) or closed the day out (daily_completions).
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});

import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../test/db';
import { getUserStreak } from '../streakService';

const REF = new Date('2026-12-10T12:00:00Z');

let groupId: string;
let goalCounter = 0;

async function addUser(name: string): Promise<string> {
  const r = await pool.query<{ id: string }>(
    'INSERT INTO users (group_id, display_name) VALUES ($1, $2) RETURNING id',
    [groupId, name],
  );
  return r.rows[0].id;
}

async function addGoal(userId: string, archived = false): Promise<string> {
  goalCounter += 1;
  const r = await pool.query<{ id: string }>(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, is_archived)
     VALUES ($1, '2026-12', $2, 10, 'times', 'total', $3) RETURNING id`,
    [userId, `Goal ${goalCounter}`, archived],
  );
  return r.rows[0].id;
}

async function logOn(goalId: string, day: string): Promise<void> {
  await pool.query('INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, 1, $2)', [goalId, day]);
}

async function closeOut(userId: string, day: string): Promise<void> {
  await pool.query('INSERT INTO daily_completions (user_id, completed_date) VALUES ($1, $2)', [userId, day]);
}

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  groupId = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('Streaks') RETURNING id")).rows[0].id;
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('getUserStreak (real SQL)', () => {
  it('is 0 for a member with no logs and no close-outs', async () => {
    const u = await addUser('Nobody');
    expect(await getUserStreak(u, REF)).toBe(0);
  });

  it('counts days with only logs, with no close-out at all', async () => {
    const u = await addUser('Logger');
    const g = await addGoal(u);
    for (const d of ['2026-12-08', '2026-12-09', '2026-12-10']) await logOn(g, d);
    expect(await getUserStreak(u, REF)).toBe(3);
  });

  it('counts days with only close-outs, with no logs at all', async () => {
    const u = await addUser('Closer');
    for (const d of ['2026-12-09', '2026-12-10']) await closeOut(u, d);
    expect(await getUserStreak(u, REF)).toBe(2);
  });

  it('chains a mix of logged days and closed-out days, counting a day with both once', async () => {
    const u = await addUser('Mixer');
    const g1 = await addGoal(u);
    const g2 = await addGoal(u);
    await logOn(g1, '2026-12-10'); // logged only
    await closeOut(u, '2026-12-09'); // closed out only
    await logOn(g1, '2026-12-08'); // both on the 8th, on two goals
    await logOn(g2, '2026-12-08');
    await closeOut(u, '2026-12-08');
    await logOn(g2, '2026-12-07'); // logged only
    // 2026-12-06 is empty, so the streak stops at four days.
    await logOn(g1, '2026-12-05');
    expect(await getUserStreak(u, REF)).toBe(4);
  });

  it('keeps the streak alive on the yesterday grace day', async () => {
    const u = await addUser('Grace');
    const g = await addGoal(u);
    await logOn(g, '2026-12-09');
    await closeOut(u, '2026-12-08');
    await logOn(g, '2026-12-07');
    expect(await getUserStreak(u, REF)).toBe(3);
  });

  it('is 0 when the last activity was two days ago', async () => {
    const u = await addUser('Lapsed');
    const g = await addGoal(u);
    await logOn(g, '2026-12-08');
    await closeOut(u, '2026-12-07');
    expect(await getUserStreak(u, REF)).toBe(0);
  });

  it('ignores days after the reference date', async () => {
    const u = await addUser('Future');
    const g = await addGoal(u);
    await logOn(g, '2026-12-10');
    await logOn(g, '2026-12-11');
    expect(await getUserStreak(u, REF)).toBe(1);
  });

  it("does not count other members' logs or close-outs", async () => {
    const a = await addUser('Alice');
    const b = await addUser('Bea');
    const gb = await addGoal(b);
    await logOn(gb, '2026-12-10');
    await closeOut(b, '2026-12-09');
    expect(await getUserStreak(a, REF)).toBe(0);
    expect(await getUserStreak(b, REF)).toBe(2);
  });

  it('counts a log on an archived goal', async () => {
    const u = await addUser('Archiver');
    const g = await addGoal(u, true);
    await logOn(g, '2026-12-10');
    expect(await getUserStreak(u, REF)).toBe(1);
  });
});
