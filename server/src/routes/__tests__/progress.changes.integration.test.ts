/*
 * Logging a latest-reading goal as changes ("500 calories down") against real Postgres: a weight
 * goal in pounds whose readings follow the calories, with weigh-ins that correct them.
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../../services/notifications/progressHook', () => ({ onProgressLogged: jest.fn() }));

import request from 'supertest';
import { app } from '../../app';
import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import { onProgressLogged } from '../../services/notifications/progressHook';
import { getGroupCompare } from '../../services/compareService';
import { mockMember } from '../../test/auth';
import { cleanTestDb, teardownTestDb } from '../../test/db';

const mockHook = onProgressLogged as jest.Mock;
let groupId: string;
let meId: string;
let weight: string;
let goalId: string;

const id = async (sql: string, params: unknown[] = []): Promise<string> => (await pool.query(sql, params)).rows[0].id;

const post = (body: Record<string, unknown>, goal = goalId) =>
  request(app).post('/api/progress').send({ goal_id: goal, ...body });
const calories = (day: string, change: number) => post({ logged_for: day, change, logged_unit: 'calories' });
const weighIn = (day: string, value: number) => post({ logged_for: day, value });
const put = (entryId: string, body: Record<string, unknown>) => request(app).put(`/api/progress/${entryId}`).send(body);

/** The readings, oldest first */
const readings = async () =>
  (await pool.query('SELECT value FROM progress_entries WHERE goal_id = $1 ORDER BY logged_for, created_at', [goalId])).rows.map(
    (r) => Number(r.value),
  );

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  mockHook.mockReset();
  await cleanTestDb(pool);
  groupId = await id("INSERT INTO groups (name) VALUES ('Family') RETURNING id");
  meId = await id("INSERT INTO users (group_id, display_name) VALUES ($1, 'Me') RETURNING id", [groupId]);
  const category = (name: string, type: string) =>
    id("INSERT INTO categories (group_id, name, goal_type, status) VALUES ($1, $2, $3, 'approved') RETURNING id", [groupId, name, type]);
  weight = await category('Weight Loss', 'measurement');
  await pool.query(
    `INSERT INTO category_units (category_id, name, to_base, is_main)
     VALUES ($1, 'pounds', 1, TRUE), ($1, 'calories', 0.0002857142857, FALSE)`,
    [weight],
  );
  mockMember({ id: meId, group_id: groupId });
  const res = await request(app)
    .post('/api/goals')
    .send({
      category_id: weight,
      start_date: '2027-01-01',
      end_date: '2027-03-08',
      unit: 'pounds',
      frequency_type: 'total',
      start_value: 180,
      target_value: 172.6,
      schedule: { phases: [{ until: '2027-01-31', reading: 176.6 }, { until: '2027-02-07', reading: 177.6 }] },
    });
  expect(res.status).toBe(201);
  goalId = res.body.id;
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('logging changes', () => {
  it('answers with the reading a change leads to, and what was typed', async () => {
    const res = await calories('2027-01-01', -500);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ value: '179.8571', is_change: true, logged_value: '-500.00', logged_unit: 'calories', logged_for: '2027-01-01' });
    await new Promise((r) => setImmediate(r));
    expect(mockHook).toHaveBeenCalledWith(expect.objectContaining({ goalId, value: 179.8571 }));
  });

  it('takes a change in the goal unit when none is given', async () => {
    const res = await post({ logged_for: '2027-01-01', change: -0.4 });
    expect(res.body).toMatchObject({ value: '179.6000', logged_unit: 'pounds' });
  });

  it('adds up two on one day, and carries on from a weigh-in', async () => {
    await calories('2027-01-01', -500);
    await calories('2027-01-01', 150);
    await weighIn('2027-01-02', 179.4);
    await calories('2027-01-03', -350);
    expect(await readings()).toEqual([179.8571, 179.9, 179.4, 179.3]);
  });

  it('keeps every one of several logged at the same moment', async () => {
    const all = await Promise.all(Array.from({ length: 6 }, () => calories('2027-01-01', -700)));
    expect(all.map((r) => r.status)).toEqual(Array(6).fill(201));
    expect((await readings())[5]).toBeCloseTo(178.8, 3);
  });

  it('moves later days when a missed one is filled in, up to the next weigh-in', async () => {
    await calories('2027-01-03', -350);
    await weighIn('2027-01-05', 178.6);
    await calories('2027-01-06', -350);
    await calories('2027-01-01', -350);
    expect(await readings()).toEqual([179.9, 179.8, 178.6, 178.5]);
    await weighIn('2027-01-02', 179.6);
    expect(await readings()).toEqual([179.9, 179.6, 179.5, 178.6, 178.5]);
  });

  it('follows an edit, a move to another day, and a deletion', async () => {
    const first = (await calories('2027-01-01', -350)).body.id;
    await calories('2027-01-02', -350);
    const edited = await put(first, { change: -700, logged_unit: 'calories' });
    expect(edited.body).toMatchObject({ value: '179.8000', logged_value: '-700.00' });
    expect(await readings()).toEqual([179.8, 179.7]);
    expect((await put(first, { logged_for: '2027-01-04' })).body.value).toBe('179.7000');
    expect(await readings()).toEqual([179.9, 179.7]);
    expect((await request(app).delete(`/api/progress/${first}`)).status).toBe(204);
    expect(await readings()).toEqual([179.9]);
  });

  it('follows an edited weigh-in and an edited start', async () => {
    await calories('2027-01-01', -350);
    const scale = (await weighIn('2027-01-02', 178.6)).body.id;
    await calories('2027-01-03', -350);
    await put(scale, { value: 177.6 });
    expect(await readings()).toEqual([179.9, 177.6, 177.5]);
    expect((await request(app).put(`/api/goals/${goalId}`).send({ start_value: 180.6 })).status).toBe(200);
    expect(await readings()).toEqual([180.5, 177.6, 177.5]);
  });

  it('is on pace in the week that goes up, and in the family race in pounds', async () => {
    await weighIn('2027-01-31', 176.6);
    for (let d = 1; d <= 4; d++) await calories(`2027-02-0${d}`, 500);
    const res = await request(app).get('/api/dashboard/personal?period_key=2027-02&reference_date=2027-02-04');
    const goal = res.body.goals[0];
    expect(goal).toMatchObject({ on_track: true });
    expect(goal.current_value).toBeCloseTo(177.1714, 3);
    expect(goal.day_entries[0]).toMatchObject({ is_change: true, logged_unit: 'calories' });
    const race = await getGroupCompare(groupId, weight, '2027-02', '2027-02-04');
    expect('members' in race && race.members[0].total).toBeCloseTo(0.57, 2);
  });
});

describe('what is refused', () => {
  it('a change on a running total', async () => {
    const cat = await id(
      "INSERT INTO categories (group_id, name, goal_type, status) VALUES ($1, 'Reading', 'accumulation', 'approved') RETURNING id",
      [groupId],
    );
    await pool.query("INSERT INTO category_units (category_id, name, to_base, is_main) VALUES ($1, 'pages', 1, TRUE)", [cat]);
    const goal = await request(app)
      .post('/api/goals')
      .send({ category_id: cat, period_key: '2027-01', unit: 'pages', frequency_type: 'total', target_value: 100 });
    expect((await post({ logged_for: '2027-01-02', change: -5 }, goal.body.id)).status).toBe(400);
  });

  it('a unit the type does not have', async () => {
    expect((await post({ logged_for: '2027-01-02', change: -5, logged_unit: 'stone' })).status).toBe(400);
    expect(await readings()).toEqual([]);
  });

  it('editing a change as a reading, or a reading as a change', async () => {
    const change = (await calories('2027-01-01', -350)).body.id;
    const reading = (await weighIn('2027-01-02', 178.6)).body.id;
    expect((await put(change, { value: 172.6 })).status).toBe(400);
    expect((await put(change, { logged_unit: null })).status).toBe(400);
    expect((await put(reading, { change: -350 })).status).toBe(400);
    expect((await put(change, { note: 'ate out' })).body).toMatchObject({ note: 'ate out', value: '179.9000' });
  });

  it("anything on someone else's goal", async () => {
    const entry = (await calories('2027-01-01', -350)).body.id;
    const other = await id("INSERT INTO users (group_id, display_name) VALUES ($1, 'Other') RETURNING id", [groupId]);
    mockMember({ id: other, group_id: groupId });
    expect((await calories('2027-01-02', -350)).status).toBe(404);
    expect((await put(entry, { change: -1 })).status).toBe(404);
    expect((await request(app).delete(`/api/progress/${entry}`)).status).toBe(404);
    expect(await readings()).toEqual([179.9]);
  });

  it('moving the goal to another unit once it has changes', async () => {
    const move = () => request(app).put(`/api/goals/${goalId}`).send({ unit: 'calories', start_value: 1 });
    await calories('2027-01-01', -350);
    const res = await move();
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/changes logged/);
  });
});
