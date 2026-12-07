/*
 * POST /api/goals/carry-over against real Postgres: goals land in the current period in one
 * transaction, only approved types and units carry over, and a double tap creates no duplicates.
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import request from 'supertest';
import { app } from '../../app';
import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import * as appClock from '../../services/appClock';
import { mockMember } from '../../test/auth';
import { cleanTestDb, teardownTestDb } from '../../test/db';

const THIS = '2026-12';
const LAST = '2026-11';

let groupId: string;
let meId: string;
let otherId: string;
let reading: string;
let running: string;
let weight: string;
let swimming: string;

async function one<T = { id: string }>(sql: string, params: unknown[] = []): Promise<T> {
  return (await pool.query(sql, params)).rows[0];
}

async function category(name: string, goalType: string, unit: string, status = 'approved', unitStatus = 'approved') {
  const c = await one<{ id: string }>(
    'INSERT INTO categories (group_id, name, goal_type, status) VALUES ($1, $2, $3, $4) RETURNING id',
    [groupId, name, goalType, status],
  );
  await pool.query(
    'INSERT INTO category_units (category_id, name, to_base, is_main, status) VALUES ($1, $2, 1, TRUE, $3)',
    [c.id, unit, unitStatus],
  );
  return c.id;
}

async function goal(user: string, cat: string, period: string, title: string, unit: string, target: number, over: Record<string, unknown> = {}) {
  const row = {
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    is_archived: false,
    ...over,
  };
  return (
    await one<{ id: string }>(
      `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value, status, is_archived)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [user, cat, period, title, target, unit, row.frequency_type, row.goal_type, row.start_value, row.status, row.is_archived],
    )
  ).id;
}

const myGoals = async (period: string) =>
  (await pool.query('SELECT * FROM goals WHERE user_id = $1 AND period_key = $2 ORDER BY created_at', [meId, period])).rows;

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  jest.spyOn(appClock, 'appToday').mockReturnValue('2026-12-03');
  groupId = (await one("INSERT INTO groups (name) VALUES ('G') RETURNING id")).id;
  meId = (await one("INSERT INTO users (group_id, display_name) VALUES ($1, 'Me') RETURNING id", [groupId])).id;
  otherId = (await one("INSERT INTO users (group_id, display_name) VALUES ($1, 'Other') RETURNING id", [groupId])).id;
  mockMember({ id: meId, group_id: groupId });
  reading = await category('Reading', 'accumulation', 'pages');
  running = await category('Running', 'accumulation', 'miles');
  weight = await category('Weight', 'measurement', 'lbs');
  swimming = await category('Swimming', 'accumulation', 'laps', 'approved', 'rejected'); // its unit was refused
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('POST /api/goals/carry-over (integration)', () => {
  it("creates this month's goals with the chosen targets, as active goals, without touching last month's", async () => {
    const a = await goal(meId, reading, LAST, 'Read pages', 'Pages', 300);
    const b = await goal(meId, running, LAST, 'Run', 'miles', 100, { frequency_type: 'weekly' });

    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: a, target_value: 250 }, { from_goal_id: b, target_value: 110 }] });

    expect(res.status).toBe(201);
    expect(res.body).toHaveLength(2);
    const now = await myGoals(THIS);
    expect(now.map((g) => [g.title, Number(g.target_value), g.unit, g.frequency_type, g.status])).toEqual([
      ['Read pages', 250, 'pages', 'total', 'active'], // the type's spelling of the unit
      ['Run', 110, 'miles', 'weekly', 'active'],
    ]);
    expect((await myGoals(LAST)).map((g) => Number(g.target_value))).toEqual([300, 100]);
  });

  it("starts a measurement goal at last month's latest reading", async () => {
    const w = await goal(meId, weight, LAST, 'Lose weight', 'lbs', 180, { goal_type: 'measurement', start_value: 200 });
    await pool.query("INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, 195, '2026-11-10'), ($1, 190.5, '2026-11-28')", [w]);

    const res = await request(app).post('/api/goals/carry-over').send({ goals: [{ from_goal_id: w, target_value: 180 }] });

    expect(res.status).toBe(201);
    expect(res.body[0].goal_type).toBe('measurement');
    expect(Number(res.body[0].start_value)).toBe(190.5);
  });

  it('refuses a double tap: the second request creates nothing and the first one stands', async () => {
    const a = await goal(meId, reading, LAST, 'Read pages', 'pages', 300);
    const body = { goals: [{ from_goal_id: a, target_value: 330 }] };

    const [first, second] = await Promise.all([
      request(app).post('/api/goals/carry-over').send(body),
      request(app).post('/api/goals/carry-over').send(body),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect(await myGoals(THIS)).toHaveLength(1);
    const again = await request(app).post('/api/goals/carry-over').send(body);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('You already have a Reading goal this month');
    expect(await myGoals(THIS)).toHaveLength(1);
  });

  it('is refused, with nothing created, when any goal already has a goal of its type this month', async () => {
    const a = await goal(meId, reading, LAST, 'Read pages', 'pages', 300);
    const b = await goal(meId, running, LAST, 'Run', 'miles', 100);
    await goal(meId, running, THIS, 'Run already', 'miles', 80);

    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: a, target_value: 330 }, { from_goal_id: b, target_value: 110 }] });

    expect(res.status).toBe(409);
    expect((await myGoals(THIS)).map((g) => g.title)).toEqual(['Run already']);
  });

  it('refuses goals that are not carry-over material, and creates nothing', async () => {
    const good = await goal(meId, reading, LAST, 'Read pages', 'pages', 300);
    const cases: [string, string][] = [
      ['a unit that was refused since', await goal(meId, swimming, LAST, 'Swim', 'laps', 20)],
      ['a goal that was waiting or refused', await goal(meId, running, LAST, 'Run', 'miles', 100, { status: 'rejected' })],
      ['an archived goal', await goal(meId, weight, LAST, 'Weight', 'lbs', 180, { is_archived: true })],
    ];
    for (const [, id] of cases) {
      const res = await request(app)
        .post('/api/goals/carry-over')
        .send({ goals: [{ from_goal_id: good, target_value: 330 }, { from_goal_id: id, target_value: 10 }] });
      expect(res.status).toBe(400);
    }
    expect(await myGoals(THIS)).toHaveLength(0);
  });

  it('refuses a goal whose type was rejected after last month', async () => {
    const a = await goal(meId, reading, LAST, 'Read pages', 'pages', 300);
    await pool.query("UPDATE categories SET status = 'rejected' WHERE id = $1", [reading]);
    const res = await request(app).post('/api/goals/carry-over').send({ goals: [{ from_goal_id: a, target_value: 330 }] });
    expect(res.status).toBe(400);
    expect(await myGoals(THIS)).toHaveLength(0);
  });

  it("answers 404 for someone else's goal, a goal from another month or an unknown id", async () => {
    const theirs = await goal(otherId, reading, LAST, 'Theirs', 'pages', 300);
    const older = await goal(meId, running, '2026-10', 'Old', 'miles', 100);
    const unknown = '123e4567-e89b-12d3-a456-426614174999';

    for (const id of [theirs, older, unknown]) {
      const res = await request(app).post('/api/goals/carry-over').send({ goals: [{ from_goal_id: id, target_value: 10 }] });
      expect(res.status).toBe(404);
    }
    expect(await myGoals(THIS)).toHaveLength(0);
    expect((await pool.query('SELECT 1 FROM goals WHERE user_id = $1 AND period_key = $2', [otherId, THIS])).rowCount).toBe(0);
  });

  it('leaves everything out when a later goal fails, so the transaction is all or none', async () => {
    const a = await goal(meId, reading, LAST, 'Read pages', 'pages', 300);
    // 1e12 does not fit NUMERIC(10,2): the second insert fails and takes the first one back with it
    const b = await goal(meId, running, LAST, 'Run', 'miles', 100);
    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: a, target_value: 330 }, { from_goal_id: b, target_value: 1e12 }] });

    expect(res.status).toBe(500);
    expect(await myGoals(THIS)).toHaveLength(0);
  });
});
