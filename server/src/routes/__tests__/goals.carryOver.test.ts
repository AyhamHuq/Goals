import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => {
  const query = jest.fn();
  return { pool: { query, connect: jest.fn(async () => ({ query, release: jest.fn() })) } };
});
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import * as appClock from '../../services/appClock';
import { mockMember, mockSignedOut, ME_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

const FROM_A = '123e4567-e89b-12d3-a456-426614174001';
const FROM_B = '123e4567-e89b-12d3-a456-426614174002';
const CAT_READING = '323e4567-e89b-12d3-a456-426614174001';
const CAT_RUNNING = '323e4567-e89b-12d3-a456-426614174002';

type Route = [RegExp, unknown];

/** Answers each query with the first route whose pattern matches it (default: no rows). */
function routeQueries(routes: Route[]) {
  mockQuery.mockImplementation(async (sql: string) => {
    for (const [pattern, result] of routes) {
      if (pattern.test(sql)) {
        if (result instanceof Error) throw result;
        return result;
      }
    }
    return { rows: [] };
  });
}

const source = (over: Record<string, unknown> = {}) => ({
  id: FROM_A,
  category_id: CAT_READING,
  title: 'Read pages',
  unit: 'pages',
  frequency_type: 'total',
  start_value: null,
  target_value: '300.00',
  category_name: 'Reading',
  type_goal_type: 'accumulation',
  unit_name: 'Pages',
  carryable: true,
  ...over,
});

const created = (over: Record<string, unknown> = {}) => ({
  id: 'new-1',
  user_id: ME_ID,
  category_id: CAT_READING,
  period_key: '2026-12',
  title: 'Read pages',
  target_value: '330.00',
  unit: 'Pages',
  frequency_type: 'total',
  goal_type: 'accumulation',
  start_value: null,
  status: 'active',
  ...over,
});

const SOURCE_SQL = /FROM goals g\s+LEFT JOIN categories c/;
const DUPLICATE_SQL = /SELECT DISTINCT c\.name/;
const INSERT_SQL = /INSERT INTO goals/;

beforeEach(() => {
  mockQuery.mockReset();
  mockMember();
  jest.spyOn(appClock, 'appToday').mockReturnValue('2026-12-03');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('POST /api/goals/carry-over', () => {
  it("creates this month's goals from last month's, in one transaction, and returns them", async () => {
    routeQueries([
      [SOURCE_SQL, { rows: [source()] }],
      [INSERT_SQL, { rows: [created()] }],
    ]);

    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_A, target_value: 330 }] });

    expect(res.status).toBe(201);
    expect(res.body).toEqual([created()]);

    const sqls = mockQuery.mock.calls.map((c) => c[0] as string);
    expect(sqls[0]).toBe('BEGIN');
    expect(sqls[sqls.length - 1]).toBe('COMMIT');
    expect(sqls.some((s) => /FOR UPDATE/.test(s))).toBe(true); // serialises a double tap

    // Source goals: mine, last month (the month before the app clock's today), by id
    const sourceCall = mockQuery.mock.calls.find((c) => SOURCE_SQL.test(c[0]))!;
    expect(sourceCall[1]).toContain(ME_ID);
    expect(sourceCall[1]).toContain('2026-11-01');
    expect(sourceCall[1]).toContainEqual([FROM_A]);

    // The new goal: this period, the new target, the type's spelling of the unit, the type's goal_type
    const insert = mockQuery.mock.calls.find((c) => INSERT_SQL.test(c[0]))!;
    expect(insert[0]).not.toMatch(/status/); // active by default: no approval round-trip
    expect(insert[1]).toEqual([
      ME_ID, CAT_READING, '2026-12', 'Read pages', 330, 'Pages', 'total', 'accumulation', null, null, null,
    ]);
  });

  it('wraps January back to December of the year before', async () => {
    jest.spyOn(appClock, 'appToday').mockReturnValue('2027-01-02');
    routeQueries([
      [SOURCE_SQL, { rows: [source()] }],
      [INSERT_SQL, { rows: [created()] }],
    ]);
    await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_A, target_value: 330 }] });

    const sourceCall = mockQuery.mock.calls.find((c) => SOURCE_SQL.test(c[0]))!;
    expect(sourceCall[1]).toContain('2026-12-01');
    expect(mockQuery.mock.calls.find((c) => INSERT_SQL.test(c[0]))![1][2]).toBe('2027-01');
  });

  it('creates several goals, in the order they were sent', async () => {
    routeQueries([
      [SOURCE_SQL, { rows: [source({ id: FROM_A }), source({ id: FROM_B, category_id: CAT_RUNNING, title: 'Run', unit: 'miles', unit_name: 'miles', category_name: 'Running' })] }],
      [INSERT_SQL, { rows: [created()] }],
    ]);
    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_B, target_value: 110 }, { from_goal_id: FROM_A, target_value: 250 }] });

    expect(res.status).toBe(201);
    const inserts = mockQuery.mock.calls.filter((c) => INSERT_SQL.test(c[0]));
    expect(inserts.map((c) => c[1][1])).toEqual([CAT_RUNNING, CAT_READING]);
    expect(inserts.map((c) => c[1][4])).toEqual([110, 250]);
  });

  it("starts a measurement goal at last month's latest reading", async () => {
    routeQueries([
      [SOURCE_SQL, { rows: [source({ type_goal_type: 'measurement', start_value: '200.00', unit: 'lbs', unit_name: 'lbs', category_name: 'Weight' })] }],
      [/FROM progress_entries/, { rows: [{ value: '190.50' }] }],
      [INSERT_SQL, { rows: [created({ goal_type: 'measurement' })] }],
    ]);
    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_A, target_value: 180 }] });

    expect(res.status).toBe(201);
    const insert = mockQuery.mock.calls.find((c) => INSERT_SQL.test(c[0]))!;
    expect(insert[1][7]).toBe('measurement');
    expect(insert[1][8]).toBe(190.5);
  });

  it("falls back to last month's start value when nothing was logged", async () => {
    routeQueries([
      [SOURCE_SQL, { rows: [source({ type_goal_type: 'measurement', start_value: '200.00' })] }],
      [INSERT_SQL, { rows: [created()] }],
    ]);
    await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_A, target_value: 180 }] });
    expect(mockQuery.mock.calls.find((c) => INSERT_SQL.test(c[0]))![1][8]).toBe(200);
  });

  it('answers 404 when a goal is not mine or not from last month, and creates nothing', async () => {
    routeQueries([[SOURCE_SQL, { rows: [source({ id: FROM_A })] }]]); // FROM_B is not returned
    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_A, target_value: 330 }, { from_goal_id: FROM_B, target_value: 10 }] });

    expect(res.status).toBe(404);
    expect(mockQuery.mock.calls.some((c) => INSERT_SQL.test(c[0]))).toBe(false);
    expect(mockQuery.mock.calls.map((c) => c[0])).toContain('ROLLBACK');
  });

  it.each([
    ['its type or unit is no longer approved, or it was never active', { carryable: false }],
  ])('answers 400 when %s', async (_name, over) => {
    routeQueries([[SOURCE_SQL, { rows: [source(over)] }]]);
    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_A, target_value: 330 }] });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/no longer approved/);
    expect(mockQuery.mock.calls.some((c) => INSERT_SQL.test(c[0]))).toBe(false);
  });

  it('answers 409 and creates nothing when I already have a goal for that type this month', async () => {
    routeQueries([
      [SOURCE_SQL, { rows: [source()] }],
      [DUPLICATE_SQL, { rows: [{ name: 'Reading' }] }],
    ]);
    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_A, target_value: 330 }] });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('You already have a Reading goal this month');
    expect(mockQuery.mock.calls.some((c) => INSERT_SQL.test(c[0]))).toBe(false);
    expect(mockQuery.mock.calls.map((c) => c[0])).toContain('ROLLBACK');

    const dup = mockQuery.mock.calls.find((c) => DUPLICATE_SQL.test(c[0]))!;
    expect(dup[1]).toEqual([ME_ID, '2026-12-01', [CAT_READING]]);
  });

  it('rolls everything back when an insert fails', async () => {
    routeQueries([
      [SOURCE_SQL, { rows: [source()] }],
      [INSERT_SQL, new Error('boom')],
    ]);
    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_A, target_value: 330 }] });
    expect(res.status).toBe(500);
    expect(mockQuery.mock.calls.map((c) => c[0])).toContain('ROLLBACK');
  });

  it('rejects a bad body without touching the database', async () => {
    const bad = [
      {},
      { goals: [] },
      { goals: [{ from_goal_id: 'nope', target_value: 5 }] },
      { goals: [{ from_goal_id: FROM_A, target_value: 0 }] },
      { goals: [{ from_goal_id: FROM_A, target_value: -3 }] },
      { goals: [{ from_goal_id: FROM_A }] },
      { goals: [{ from_goal_id: FROM_A, target_value: 5 }, { from_goal_id: FROM_A, target_value: 6 }] },
    ];
    for (const body of bad) {
      const res = await request(app).post('/api/goals/carry-over').send(body);
      expect(res.status).toBe(400);
    }
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('needs a signed-in member', async () => {
    mockSignedOut();
    const res = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: FROM_A, target_value: 330 }] });
    expect(res.status).toBe(401);
  });
});
