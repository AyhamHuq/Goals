/*
 * The daily-completions upsert against real Postgres: the metrics counter must only count a day
 * the first time it is marked (the `xmax = 0` check in the INSERT ... ON CONFLICT).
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
import { registry } from '../../metrics';
import { mockMember } from '../../test/auth';
import { cleanTestDb, teardownTestDb } from '../../test/db';

const TODAY = new Date().toISOString().split('T')[0];

const completions = async () =>
  (await registry.getMetricsAsJSON()).find((m) => m.name === 'goals_daily_completions_total')
    ?.values[0]?.value;

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  const groupId = (
    await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('G') RETURNING id")
  ).rows[0].id;
  const userId = (
    await pool.query<{ id: string }>(
      "INSERT INTO users (group_id, display_name) VALUES ($1, 'Alice') RETURNING id",
      [groupId],
    )
  ).rows[0].id;
  mockMember({ id: userId, group_id: groupId });
  registry.resetMetrics();
});

afterAll(async () => {
  await pool.query('TRUNCATE TABLE daily_completions, users, groups CASCADE');
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('POST /api/daily-completions (integration)', () => {
  it('counts a day once, however many times it is marked, and never leaks the helper column', async () => {
    const first = await request(app).post('/api/daily-completions').send({ completed_date: TODAY });
    const second = await request(app).post('/api/daily-completions').send({ completed_date: TODAY });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body).not.toHaveProperty('inserted');
    expect(second.body).toEqual(first.body);
    expect(await completions()).toBe(1);
  });
});
