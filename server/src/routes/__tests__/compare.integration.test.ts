/*
 * GET /api/dashboard/group/compare against real Postgres: amounts per person in the type's main
 * unit, signed changes for measurement types, and group and goal visibility.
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

const PERIOD = '2026-12';

let groupId: string;
let otherGroupId: string;
let meId: string;
let laylaId: string;
let adamId: string;
let reading: string;

async function one<T = { id: string }>(sql: string, params: unknown[] = []): Promise<T> {
  return (await pool.query(sql, params)).rows[0];
}

/** A category with its units: [name, to_base] pairs, the first one the main unit. */
async function category(
  group: string,
  name: string,
  goalType: string,
  units: [string, number | null][],
  status = 'approved',
) {
  const c = await one<{ id: string }>(
    'INSERT INTO categories (group_id, name, goal_type, status) VALUES ($1, $2, $3, $4) RETURNING id',
    [group, name, goalType, status],
  );
  for (let i = 0; i < units.length; i++) {
    await pool.query(
      'INSERT INTO category_units (category_id, name, to_base, is_main, sort_order) VALUES ($1, $2, $3, $4, $5)',
      [c.id, units[i][0], units[i][1], i === 0, i],
    );
  }
  return c.id;
}

async function goal(
  user: string,
  cat: string,
  unit: string,
  over: Record<string, unknown> = {},
  period = PERIOD,
) {
  const row = { frequency_type: 'total', goal_type: 'accumulation', status: 'active', is_archived: false,
    target_value: 100, start_value: null, ...over };
  return (
    await one<{ id: string }>(
      `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, status, is_archived, start_value)
       VALUES ($1, $2, $3, 'A goal', $9, $4, $5, $6, $7, $8, $10) RETURNING id`,
      [user, cat, period, unit, row.frequency_type, row.goal_type, row.status, row.is_archived, row.target_value, row.start_value],
    )
  ).id;
}

async function log(goalId: string, day: string, value: number) {
  await pool.query('INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, $2, $3)', [goalId, value, day]);
}

const compare = (query: string) => request(app).get(`/api/dashboard/group/compare?${query}`);

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  jest.spyOn(appClock, 'appToday').mockReturnValue('2026-12-10');
  groupId = (await one("INSERT INTO groups (name) VALUES ('G') RETURNING id")).id;
  otherGroupId = (await one("INSERT INTO groups (name) VALUES ('Other') RETURNING id")).id;
  meId = (await one("INSERT INTO users (group_id, display_name, sort_order) VALUES ($1, 'Me', 0) RETURNING id", [groupId])).id;
  laylaId = (await one("INSERT INTO users (group_id, display_name, sort_order) VALUES ($1, 'Layla', 1) RETURNING id", [groupId])).id;
  adamId = (await one("INSERT INTO users (group_id, display_name, sort_order) VALUES ($1, 'Adam', 2) RETURNING id", [groupId])).id;
  mockMember({ id: meId, group_id: groupId });
  reading = await category(groupId, 'Reading', 'accumulation', [['pages', 1], ['chapters', 20], ['books', null]]);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('GET /api/dashboard/group/compare (integration)', () => {
  it("returns each person's amounts per day in the main unit, biggest total first", async () => {
    const mine = await goal(meId, reading, 'pages');
    const layla = await goal(laylaId, reading, 'Chapters', { frequency_type: 'weekly' }); // spelling differs from the type's
    await log(mine, '2026-12-01', 30);
    await log(mine, '2026-12-01', 10); // two entries on one day add up
    await log(mine, '2026-12-09', 25);
    await log(layla, '2026-12-02', 2);
    await log(layla, '2026-12-10', 0.5);
    await log(mine, '2026-12-11', 999); // after the viewed day
    await log(mine, '2026-11-30', 999); // before the month

    const res = await compare(`category_id=${reading}&period_key=${PERIOD}`);

    expect(res.status).toBe(200);
    expect(res.body.category.name).toBe('Reading');
    expect(res.body.category.units.map((u: { name: string; to_base: number | null }) => [u.name, u.to_base])).toEqual([
      ['pages', 1],
      ['chapters', 20],
      ['books', null],
    ]);
    expect(res.body).toMatchObject({ period_key: PERIOD, start_date: '2026-12-01', end_date: '2026-12-10', days: 10 });
    expect(res.body.members.map((m: { user: { display_name: string } }) => m.user.display_name)).toEqual(['Me', 'Layla']);
    const [me, lay] = res.body.members;
    expect(me.total).toBe(65);
    expect(me.daily).toEqual([40, 0, 0, 0, 0, 0, 0, 0, 25, 0]);
    expect(me.goal_count).toBe(1);
    expect(lay.total).toBe(50);
    expect(lay.daily).toEqual([0, 40, 0, 0, 0, 0, 0, 0, 0, 10]);
    expect(res.body.unconverted).toEqual([]);
  });

  it('stops at the reference date', async () => {
    const mine = await goal(meId, reading, 'pages');
    await log(mine, '2026-12-03', 5);
    await log(mine, '2026-12-08', 7);

    const res = await compare(`category_id=${reading}&period_key=${PERIOD}&reference_date=2026-12-05`);

    expect(res.status).toBe(200);
    expect(res.body.end_date).toBe('2026-12-05');
    expect(res.body.days).toBe(5);
    expect(res.body.members[0].total).toBe(5);
  });

  it('covers a whole past month', async () => {
    const mine = await goal(meId, reading, 'pages', {}, '2026-11');
    await log(mine, '2026-11-30', 8);

    const res = await compare(`category_id=${reading}&period_key=2026-11`);

    expect(res.status).toBe(200);
    expect(res.body.end_date).toBe('2026-11-30');
    expect(res.body.days).toBe(30);
    expect(res.body.members[0].daily[29]).toBe(8);
  });

  it('adds up several goals of one person in the type', async () => {
    const a = await goal(meId, reading, 'pages');
    const b = await goal(meId, reading, 'chapters');
    await log(a, '2026-12-02', 10);
    await log(b, '2026-12-02', 1);

    const res = await compare(`category_id=${reading}&period_key=${PERIOD}`);

    expect(res.body.members).toHaveLength(1);
    expect(res.body.members[0].goal_count).toBe(2);
    expect(res.body.members[0].daily[1]).toBe(30);
  });

  it('uses the latest reading per day and only the readings within the selected window', async () => {
    const weight = await category(groupId, 'Weight Loss', 'measurement', [['lbs', 1]]);
    const mine = await goal(meId, weight, 'lbs', { goal_type: 'measurement', start_value: 200, target_value: 180 });
    const layla = await goal(laylaId, weight, 'lbs', { goal_type: 'measurement', start_value: 170, target_value: 160 });
    await log(mine, '2026-11-30', 190);
    // Insert out of order to ensure the result uses the last reading that day by creation time.
    await pool.query(
      `INSERT INTO progress_entries (goal_id, value, logged_for, created_at)
       VALUES ($1, 198, '2026-12-02', '2026-12-02T18:00:00Z'),
              ($1, 197, '2026-12-02', '2026-12-02T09:00:00Z')`,
      [mine],
    );
    await log(mine, '2026-12-04', 199);
    await log(mine, '2026-12-06', 195);
    await log(layla, '2026-12-01', 172);

    const res = await compare(`category_id=${weight}&period_key=${PERIOD}&reference_date=2026-12-05`);

    expect(res.status).toBe(200);
    expect(res.body.members).toMatchObject([
      { user: { id: meId }, daily: [0, 2, 0, -1, 0], total: 1 },
      { user: { id: laylaId }, daily: [-2, 0, 0, 0, 0], total: -2 },
    ]);
  });

  it("answers 404 for another group's category", async () => {
    const theirs = await category(otherGroupId, 'Reading', 'accumulation', [['pages', 1]]);
    const res = await compare(`category_id=${theirs}&period_key=${PERIOD}`);
    expect(res.status).toBe(404);
  });

  it('answers 404 for a type that is still waiting for approval', async () => {
    const pending = await category(groupId, 'Chess', 'accumulation', [['games', 1]], 'pending');
    await goal(meId, pending, 'games');
    const res = await compare(`category_id=${pending}&period_key=${PERIOD}`);
    expect(res.status).toBe(404);
  });

  it('answers 400 for a malformed query', async () => {
    expect((await compare(`category_id=nope&period_key=${PERIOD}`)).status).toBe(400);
    expect((await compare(`category_id=${reading}&period_key=December`)).status).toBe(400);
  });

  it("leaves out goals that are pending, rejected or archived (other people's pending goals are private)", async () => {
    const pendingGoal = await goal(laylaId, reading, 'pages', { status: 'pending' });
    const rejectedGoal = await goal(laylaId, reading, 'pages', { status: 'rejected' });
    const archivedGoal = await goal(adamId, reading, 'pages', { is_archived: true });
    for (const g of [pendingGoal, rejectedGoal, archivedGoal]) await log(g, '2026-12-02', 50);
    const mine = await goal(meId, reading, 'pages');
    await log(mine, '2026-12-02', 5);

    const res = await compare(`category_id=${reading}&period_key=${PERIOD}`);

    expect(res.status).toBe(200);
    expect(res.body.members.map((m: { user: { display_name: string } }) => m.user.display_name)).toEqual(['Me']);
    expect(res.body.unconverted).toEqual([]);
  });

  it('ignores goals of other months and other types', async () => {
    const other = await category(groupId, 'Running', 'accumulation', [['miles', 1]]);
    const lastMonth = await goal(laylaId, reading, 'pages', {}, '2026-11');
    const running = await goal(laylaId, other, 'miles');
    await log(lastMonth, '2026-12-02', 50);
    await log(running, '2026-12-02', 50);
    const mine = await goal(meId, reading, 'pages');

    const res = await compare(`category_id=${reading}&period_key=${PERIOD}`);

    expect(res.body.members.map((m: { user: { display_name: string } }) => m.user.display_name)).toEqual(['Me']);
    expect(mine).toBeTruthy();
  });

  it('lists a goal whose unit has no rate as unconverted and counts none of it', async () => {
    const mine = await goal(meId, reading, 'pages');
    const adam = await goal(adamId, reading, 'books'); // no rate to pages
    await log(mine, '2026-12-02', 5);
    await log(adam, '2026-12-02', 2);

    const res = await compare(`category_id=${reading}&period_key=${PERIOD}`);

    expect(res.body.members.map((m: { user: { display_name: string } }) => m.user.display_name)).toEqual(['Me']);
    expect(res.body.unconverted).toHaveLength(1);
    expect(res.body.unconverted[0]).toMatchObject({ user: { display_name: 'Adam' }, unit: 'books' });
  });

  it('lists a person who logged nothing yet, and breaks ties by profile order', async () => {
    await goal(adamId, reading, 'pages');
    await goal(laylaId, reading, 'pages');

    const res = await compare(`category_id=${reading}&period_key=${PERIOD}`);

    expect(res.body.members.map((m: { user: { display_name: string }; total: number }) => [m.user.display_name, m.total])).toEqual([
      ['Layla', 0],
      ['Adam', 0],
    ]);
  });

  it('has no days for a month that has not started', async () => {
    await goal(meId, reading, 'pages', {}, '2027-01');
    const res = await compare(`category_id=${reading}&period_key=2027-01`);
    expect(res.status).toBe(200);
    expect(res.body.days).toBe(0);
    expect(res.body.members[0].daily).toEqual([]);
  });
});
