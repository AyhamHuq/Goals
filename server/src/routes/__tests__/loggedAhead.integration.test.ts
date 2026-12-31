/*
 * Logging ahead, against real Postgres: an entry dated after today can be saved and shows on that
 * day, but counts on its day and not before (streak, "last logged", reminders).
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
import { listMembers } from '../../services/manageService';
import { lastActiveDate } from '../../services/notifications/activity';
import { loggedToday } from '../../services/notifications/facts';
import { mockMember } from '../../test/auth';
import { cleanTestDb, teardownTestDb } from '../../test/db';

// Far enough ahead that the machine's own clock never reaches these days first
const TODAY = '2031-03-10';
const day = (offset: number) => appClock.addDays(TODAY, offset);

let groupId: string;
let meId: string;
let goalId: string;

async function id(sql: string, params: unknown[] = []): Promise<string> {
  return (await pool.query(sql, params)).rows[0].id;
}

/** An entry for `loggedFor`, made on `madeOn` (noon UTC). */
const log = (loggedFor: string, value: number, madeOn = TODAY) =>
  id('INSERT INTO progress_entries (goal_id, value, logged_for, created_at) VALUES ($1, $2, $3, $4) RETURNING id', [
    goalId,
    value,
    loggedFor,
    `${madeOn}T12:00:00Z`,
  ]);

const personal = (viewed: string) =>
  request(app).get(`/api/dashboard/personal?period_key=${viewed.slice(0, 7)}&reference_date=${viewed}`);

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  groupId = await id("INSERT INTO groups (name, invite_code) VALUES ('Family', 'ahead1') RETURNING id");
  meId = await id("INSERT INTO users (group_id, display_name, role) VALUES ($1, 'Me', 'admin') RETURNING id", [groupId]);
  goalId = await id(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, goal_type, start_date, end_date)
     VALUES ($1, '2031-03', 'Read', 310, 'pages', 'total', 'accumulation', '2031-03-01', '2031-03-31') RETURNING id`,
    [meId],
  );
  mockMember({ id: meId, group_id: groupId, role: 'admin' });
  jest.spyOn(appClock, 'appToday').mockReturnValue(TODAY);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await teardownTestDb(pool);
});

describe('logging a day ahead', () => {
  it('is accepted for any day of the goal, and shows from that day on only', async () => {
    const res = await request(app).post('/api/progress').send({ goal_id: goalId, value: 10, logged_for: day(3) });
    expect(res.status).toBe(201);
    expect(res.body.logged_for).toBe(day(3));

    expect((await personal(TODAY)).body.goals[0].current_value).toBe(0);
    const then = (await personal(day(3))).body.goals[0];
    expect(then.current_value).toBe(10);
    expect(then.day_entries).toHaveLength(1);
  });

  it('is still refused outside the goal', async () => {
    const res = await request(app).post('/api/progress').send({ goal_id: goalId, value: 10, logged_for: '2031-04-01' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('outside_goal_dates');
  });

  it('leaves the streak and "last logged" at today while looking ahead', async () => {
    await log(day(-1), 10, day(-1));
    await log(TODAY, 10);
    await log(day(1), 10);
    await log(day(2), 10);
    await log(day(5), 10);

    for (const viewed of [TODAY, day(2), day(5), day(9)]) {
      const res = await personal(viewed);
      expect(res.body).toMatchObject({ streak: 2, last_logged_on: TODAY });
    }
  });

  it('counts on its day once that day comes', async () => {
    await log(day(-1), 10, day(-4));
    await log(TODAY, 10, day(-4));

    expect((await personal(TODAY)).body).toMatchObject({ streak: 2, last_logged_on: TODAY });
  });

  it('does not make a quiet member look active', async () => {
    await log(day(-5), 10, day(-5));
    await log(day(4), 10, day(-5));

    const [me] = await listMembers(groupId, TODAY);
    expect(me).toMatchObject({ last_logged_on: day(-5), days_since_log: 5, inactive: true });
    expect(await lastActiveDate(meId, TODAY)).toBe(day(-5));
  });

  it('counts as logged on its day for reminders, not on the day it was typed', async () => {
    await log(day(1), 10);

    // Today nothing has been done, so today's reminder is still wanted
    expect(await loggedToday(meId, TODAY, 'UTC')).toBe(false);
    // Tomorrow is already covered
    expect(await loggedToday(meId, day(1), 'UTC')).toBe(true);
    expect(await loggedToday(meId, day(2), 'UTC')).toBe(false);
  });
});
