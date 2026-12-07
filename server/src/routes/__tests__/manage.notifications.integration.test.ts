/*
 * GET /api/manage/notifications/stats against real Postgres: only this group's sent "pace" check-ins
 * from the last 7 days count, and one "led to a log" only when the member logged within 2 hours after.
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
import { mockMember } from '../../test/auth';
import { cleanTestDb, teardownTestDb } from '../../test/db';

let groupId: string;
let otherGroupId: string;
let goalId: string;

async function group(name: string): Promise<string> {
  return (await pool.query<{ id: string }>('INSERT INTO groups (name) VALUES ($1) RETURNING id', [name])).rows[0].id;
}

async function user(group_id: string, name: string): Promise<string> {
  return (
    await pool.query<{ id: string }>('INSERT INTO users (group_id, display_name) VALUES ($1, $2) RETURNING id', [group_id, name])
  ).rows[0].id;
}

async function goal(user_id: string): Promise<string> {
  return (
    await pool.query<{ id: string }>(
      `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type)
       VALUES ($1, '2026-12', 'Read', 10, 'pages', 'total') RETURNING id`,
      [user_id],
    )
  ).rows[0].id;
}

let n = 0;
async function sent(user_id: string, hoursAgo: number, over: { category?: string; status?: string; goal_id?: string } = {}) {
  n += 1;
  await pool.query(
    `INSERT INTO notification_log (user_id, notification_type, sent_for, sent_at, category, status, dedupe_key)
     VALUES ($1, 'pace_checkin', CURRENT_DATE, NOW() - make_interval(hours => $2::int), $3, $4, $5)`,
    [user_id, hoursAgo, over.category ?? 'pace', over.status ?? 'sent', `k${n}`],
  );
}

async function logged(goal_id: string, hoursAgo: number) {
  await pool.query(
    `INSERT INTO progress_entries (goal_id, value, logged_for, created_at)
     VALUES ($1, 5, CURRENT_DATE, NOW() - make_interval(hours => $2::int))`,
    [goal_id, hoursAgo],
  );
}

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  groupId = await group('Mine');
  otherGroupId = await group('Other');
  const alice = await user(groupId, 'Alice');
  const bob = await user(groupId, 'Bob');
  const eve = await user(otherGroupId, 'Eve');
  goalId = await goal(alice);
  await goal(eve);
  mockMember({ id: alice, group_id: groupId, role: 'admin' });

  // Alice: a check-in 5h ago, then a log 4h ago (led to a log); another 3h ago, no log after it.
  await sent(alice, 5);
  await logged(goalId, 4);
  await sent(alice, 30); // 30h ago, then nothing within 2h
  // Bob has no goals: sent, never led to a log
  await sent(bob, 6);
  // Not counted: wrong category, not sent, too old, another group
  await sent(alice, 7, { category: 'streak' });
  await sent(alice, 8, { status: 'queued' });
  await sent(alice, 24 * 8);
  await sent(eve, 5);
});

afterAll(async () => {
  await cleanTestDb(pool);
  await pool.query('TRUNCATE TABLE notification_log CASCADE');
  await teardownTestDb(pool);
});

describe('GET /api/manage/notifications/stats (integration)', () => {
  it('counts sent pace check-ins from the last 7 days in my group, and those followed by a log within 2 hours', async () => {
    const res = await request(app).get('/api/manage/notifications/stats');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ checkins_sent_7d: 3, led_to_log_2h_pct: 33 });
  });
});
