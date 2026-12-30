/*
 * GET /api/goals/recent-pace against real Postgres: my daily average in a goal type over the last
 * 28 days, in the type's main unit.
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

const TODAY = '2026-12-30';

let groupId: string;
let meId: string;
let laylaId: string;
let reading: string;

async function id(sql: string, params: unknown[] = []): Promise<string> {
  return (await pool.query(sql, params)).rows[0].id;
}

async function category(group: string, goalType: string, units: [string, number | null][]) {
  const c = await id(
    'INSERT INTO categories (group_id, name, goal_type) VALUES ($1, $2, $3) RETURNING id',
    [group, goalType === 'measurement' ? 'Weight' : 'Reading', goalType],
  );
  for (let i = 0; i < units.length; i++) {
    await pool.query(
      'INSERT INTO category_units (category_id, name, to_base, is_main, sort_order) VALUES ($1, $2, $3, $4, $5)',
      [c, units[i][0], units[i][1], i === 0, i],
    );
  }
  return c;
}

const goal = (user: string, cat: string, unit: string, period = '2026-12') =>
  id(
    `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type)
     VALUES ($1, $2, $3, 'A goal', 100, $4, 'total', 'accumulation') RETURNING id`,
    [user, cat, period, unit],
  );

async function log(goalId: string, day: string, value: number) {
  await pool.query('INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, $2, $3)', [
    goalId,
    value,
    day,
  ]);
}

const pace = (categoryId: string) => request(app).get(`/api/goals/recent-pace?category_id=${categoryId}`);

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  jest.spyOn(appClock, 'appToday').mockReturnValue(TODAY);
  groupId = await id("INSERT INTO groups (name) VALUES ('G') RETURNING id");
  meId = await id("INSERT INTO users (group_id, display_name) VALUES ($1, 'Me') RETURNING id", [groupId]);
  laylaId = await id("INSERT INTO users (group_id, display_name) VALUES ($1, 'Layla') RETURNING id", [
    groupId,
  ]);
  mockMember({ id: meId, group_id: groupId });
  reading = await category(groupId, 'accumulation', [
    ['pages', 1],
    ['chapters', 20],
    ['books', null],
  ]);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('GET /api/goals/recent-pace (integration)', () => {
  it('averages my goals of the type over 28 days in the main unit', async () => {
    const pages = await goal(meId, reading, 'pages');
    const chapters = await goal(meId, reading, 'Chapters', '2026-11');
    await log(pages, '2026-10-01', 500); // long ago: makes the window a full 28 days, adds nothing
    await log(pages, '2026-12-02', 40); // first day of the window ending yesterday
    await log(pages, '2026-12-01', 999); // one day before it
    await log(chapters, '2026-12-29', 2); // 40 pages
    await log(await goal(laylaId, reading, 'pages'), '2026-12-20', 999); // not mine
    await log(await goal(meId, reading, 'books'), '2026-12-20', 999); // no rate

    const res = await pace(reading);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ days: 28, per_day: 2.86, unit: 'pages' }); // 80 / 28
  });

  it('ends today once something is logged today', async () => {
    const pages = await goal(meId, reading, 'pages');
    await log(pages, '2026-10-01', 1);
    await log(pages, '2026-12-02', 40); // falls out of the window
    await log(pages, TODAY, 56);

    expect((await pace(reading)).body).toEqual({ days: 28, per_day: 2, unit: 'pages' });
  });

  it('divides by the days since my first log in the type, but by at least 7', async () => {
    const pages = await goal(meId, reading, 'pages');
    await log(pages, '2026-12-20', 100); // Dec 20 to 29: 10 days
    expect((await pace(reading)).body).toEqual({ days: 10, per_day: 10, unit: 'pages' });

    await pool.query('DELETE FROM progress_entries');
    await log(pages, '2026-12-28', 70);
    expect((await pace(reading)).body).toEqual({ days: 7, per_day: 10, unit: 'pages' });
  });

  it('answers null when I have logged nothing, or nothing lately', async () => {
    expect((await pace(reading)).body).toEqual({ days: 28, per_day: null, unit: 'pages' });

    const pages = await goal(meId, reading, 'pages');
    await log(pages, '2026-09-01', 100);
    expect((await pace(reading)).body.per_day).toBeNull();

    await log(pages, '2027-01-02', 100); // dated ahead
    expect((await pace(reading)).body.per_day).toBeNull();
  });

  it('answers null for a latest-reading type', async () => {
    const weight = await category(groupId, 'measurement', [['lbs', 1]]);
    await log(await goal(meId, weight, 'lbs'), '2026-12-20', 150);

    expect((await pace(weight)).body).toEqual({ days: 28, per_day: null, unit: 'lbs' });
  });

  it('refuses a bad id (400) and a type outside my group (404)', async () => {
    expect((await pace('nope')).status).toBe(400);
    expect((await request(app).get('/api/goals/recent-pace')).status).toBe(400);

    const other = await id("INSERT INTO groups (name) VALUES ('Other') RETURNING id");
    const theirs = await category(other, 'accumulation', [['pages', 1]]);
    expect((await pace(theirs)).status).toBe(404);
  });
});
