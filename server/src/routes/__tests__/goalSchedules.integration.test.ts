/*
 * The `schedule` of a goal against real Postgres: what the API accepts for each kind of goal, what
 * it keeps when a goal changes, and what a new month takes over.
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

let meId: string;
let reading: string;
let weight: string;

async function id(sql: string, params: unknown[] = []): Promise<string> {
  return (await pool.query(sql, params)).rows[0].id;
}

const schedule = (over: Record<string, unknown> = {}) => ({
  front_load: 0,
  weekdays: null,
  month_amounts: null,
  days_off: [],
  phases: [],
  ...over,
});

const newGoal = (over: Record<string, unknown> = {}) =>
  request(app)
    .post('/api/goals')
    .send({
      category_id: reading,
      start_date: '2027-01-01',
      end_date: '2027-03-31',
      target_value: 600,
      unit: 'pages',
      frequency_type: 'total',
      ...over,
    });
const newReading = (over: Record<string, unknown> = {}) =>
  newGoal({ category_id: weight, unit: 'lbs', target_value: 160, start_value: 158, end_date: '2027-07-31', ...over });

const put = (goalId: string, body: Record<string, unknown>) => request(app).put(`/api/goals/${goalId}`).send(body);

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  const groupId = await id("INSERT INTO groups (name) VALUES ('Family') RETURNING id");
  meId = await id("INSERT INTO users (group_id, display_name) VALUES ($1, 'Me') RETURNING id", [groupId]);
  const category = async (name: string, type: string, unit: string) => {
    const cat = await id(
      "INSERT INTO categories (group_id, name, goal_type, status) VALUES ($1, $2, $3, 'approved') RETURNING id",
      [groupId, name, type],
    );
    await pool.query('INSERT INTO category_units (category_id, name, to_base, is_main) VALUES ($1, $2, 1, TRUE)', [cat, unit]);
    return cat;
  };
  reading = await category('Reading', 'accumulation', 'pages');
  weight = await category('Weight', 'measurement', 'lbs');
  mockMember({ id: meId, group_id: groupId });
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('POST /api/goals with a schedule', () => {
  it('stores it and sends it back', async () => {
    const res = await newGoal({ schedule: { front_load: 0.5, weekdays: [6, 1, 2] } });
    expect(res.status).toBe(201);
    expect(res.body.schedule).toEqual(schedule({ front_load: 0.5, weekdays: [1, 2, 6] }));
  });

  it('stores a schedule that changes nothing as null', async () => {
    const res = await newGoal({ schedule: schedule({ weekdays: [0, 1, 2, 3, 4, 5, 6] }) });
    expect(res.status).toBe(201);
    expect(res.body.schedule).toBeNull();
  });

  it('refuses what the kind of goal does not have, saying which', async () => {
    const res = await newGoal({ frequency_type: 'daily', target_value: 5, schedule: { front_load: 1 } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('A daily or weekly goal has no slider');
    expect((await newReading({ schedule: { weekdays: [1] } })).status).toBe(400);
  });

  it('checks month amounts against the target and turning points against the dates', async () => {
    const res = await newGoal({ schedule: { month_amounts: { '2027-01': 100, '2027-02': 200 } } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('The months add up to 300, not 600');
    const ok = await newReading({ schedule: { phases: [{ until: '2027-03-31', reading: 150 }] } });
    expect(ok.status).toBe(201);
    expect(ok.body.schedule.phases).toEqual([{ until: '2027-03-31', reading: 150 }]);
  });

  it.each([
    { front_load: 2 },
    { front_load: -0.1 },
    { weekdays: [] },
    { weekdays: [7] },
    { weekdays: [1, 1] },
    { month_amounts: { '2027-1': 600 } },
    { days_off: [{ from: '2027-02-30', to: '2027-03-01' }] },
    { days_off: Array.from({ length: 21 }, (_, i) => ({ from: `2027-01-${i + 10}`, to: `2027-01-${i + 10}` })) },
    { phases: Array.from({ length: 4 }, (_, i) => ({ until: `2027-0${i + 2}-01`, reading: 150 + i })) },
    { colour: 'red' },
  ])('refuses the shape %j', async (bad) => {
    expect((await newGoal({ schedule: bad })).status).toBe(400);
  });
});

describe('PUT /api/goals/:id and the schedule', () => {
  const create = async (body: Record<string, unknown>) => (await newGoal({ schedule: body })).body.id as string;

  it('replaces or clears it, checked against the goal as it will be', async () => {
    const goalId = await create({ front_load: 1 });
    expect((await put(goalId, { schedule: { weekdays: [1] } })).body.schedule).toEqual(schedule({ weekdays: [1] }));
    expect((await put(goalId, { schedule: null })).body.schedule).toBeNull();

    const tooFar = { days_off: [{ from: '2027-04-10', to: '2027-04-12' }] };
    expect((await put(goalId, { schedule: tooFar })).status).toBe(400);
    expect((await put(goalId, { schedule: tooFar, end_date: '2027-04-30' })).status).toBe(200);

    const amounts = { month_amounts: { '2027-01': 700 } };
    expect((await put(goalId, { schedule: amounts })).status).toBe(400);
    expect((await put(goalId, { schedule: amounts, target_value: 700 })).status).toBe(200);
  });

  it('drops only the parts that no longer fit when the dates change without a schedule', async () => {
    const goalId = await create({
      front_load: 0.5,
      days_off: [
        { from: '2027-01-10', to: '2027-01-12' },
        { from: '2027-03-10', to: '2027-03-12' },
      ],
    });
    const res = await put(goalId, { end_date: '2027-02-28' });
    expect(res.status).toBe(200);
    expect(res.body.schedule).toEqual(schedule({ front_load: 0.5, days_off: [{ from: '2027-01-10', to: '2027-01-12' }] }));
  });

  it('drops amounts per month altogether when the target or the months change', async () => {
    const amounts = { month_amounts: { '2027-01': 100, '2027-02': 200, '2027-03': 300 }, weekdays: [1] };
    const goalId = await create(amounts);
    expect((await put(goalId, { title: 'Same plan' })).body.schedule.month_amounts).not.toBeNull();
    expect((await put(goalId, { end_date: '2027-03-30' })).body.schedule.month_amounts).not.toBeNull();
    expect((await put(goalId, { target_value: 500 })).body.schedule).toEqual(schedule({ weekdays: [1] }));

    const other = await create(amounts);
    expect((await put(other, { end_date: '2027-04-30' })).body.schedule).toEqual(schedule({ weekdays: [1] }));
  });

  it('drops what the new frequency does not have', async () => {
    const goalId = await create({ front_load: 1, weekdays: [1] });
    expect((await put(goalId, { frequency_type: 'daily', target_value: 5 })).body.schedule).toEqual(schedule({ weekdays: [1] }));
  });

  it('cannot reach another member\'s goal', async () => {
    const goalId = await create({ front_load: 1 });
    mockMember({ id: '11111111-1111-4111-8111-111111111111', group_id: '22222222-2222-4222-8222-222222222222' });
    expect((await put(goalId, { schedule: null })).status).toBe(404);
  });
});

describe('a new month keeps the slider and the days of the week', () => {
  const full = {
    front_load: 0.5,
    weekdays: [1, 3],
    month_amounts: { '2026-11': 600 },
    days_off: [{ from: '2026-11-05', to: '2026-11-06' }],
  };
  let lastMonth: string;

  beforeEach(async () => {
    jest.spyOn(appClock, 'appToday').mockReturnValue('2026-12-03');
    lastMonth = (await newGoal({ start_date: undefined, end_date: undefined, period_key: '2026-11', schedule: full })).body.id;
  });

  it('when carrying goals over', async () => {
    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: lastMonth, target_value: 500 }] });
    expect(res.status).toBe(201);
    expect(res.body[0].schedule).toEqual(schedule({ front_load: 0.5, weekdays: [1, 3] }));
  });

  it('when copying from the month before', async () => {
    await request(app).post('/api/goals/copy-from-previous').send({ from_period_key: '2026-11', to_period_key: '2026-12' });
    const res = await request(app).get('/api/goals?period_key=2026-12');
    expect(res.body[0].schedule).toEqual(schedule({ front_load: 0.5, weekdays: [1, 3] }));
  });
});
