import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => jest.requireActual('../../test/mockPool').mockPool());
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { mockMember, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
  mockMember();
});

const GOAL_ID = '123e4567-e89b-12d3-a456-426614174000';
const CATEGORY_ID = '323e4567-e89b-12d3-a456-426614174000';
const FOREIGN_USER_ID = '999e4567-e89b-12d3-a456-426614174000';

const sampleGoal = {
  id: GOAL_ID,
  user_id: ME_ID,
  category_id: CATEGORY_ID,
  period_key: '2026-04',
  title: 'Read books',
  target_value: '4.00',
  unit: 'books',
  frequency_type: 'total',
  goal_type: 'accumulation',
  start_value: null,
  status: 'active',
  is_archived: false,
};

const newGoalBody = {
  category_id: CATEGORY_ID,
  period_key: '2026-04',
  title: 'Read books',
  target_value: 4,
  unit: 'books',
  frequency_type: 'total',
};

// The two lookups resolveGoalType makes: the type, then the unit
const typeRow = (over: Record<string, unknown> = {}) => ({
  rows: [{ id: CATEGORY_ID, name: 'Reading', goal_type: 'accumulation', status: 'approved', proposed_by: null, ...over }],
});
const unitRow = (over: Record<string, unknown> = {}) => ({
  rows: [{ id: 'unit-1', name: 'books', status: 'approved', proposed_by: null, ...over }],
});

describe('GET /api/goals', () => {
  it('defaults to my own goals when user_id is omitted', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app).get('/api/goals?period_key=2026-04');
    expect(res.status).toBe(200);
    expect(res.body[0].title).toBe('Read books');
    expect(res.body[0].status).toBe('active');
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, '2026-04-01', '2026-04-30']);
  });

  it('returns a teammate in my group', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] }) // same-group check
      .mockResolvedValueOnce({ rows: [{ ...sampleGoal, user_id: TEAMMATE_ID }] });
    const res = await request(app).get(`/api/goals?user_id=${TEAMMATE_ID}&period_key=2026-04`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(mockQuery.mock.calls[0][1]).toEqual([TEAMMATE_ID, MY_GROUP_ID]);
    expect(mockQuery.mock.calls[1][1]).toEqual([TEAMMATE_ID, '2026-04-01', '2026-04-30']);
  });

  it("shows a teammate's active goals only, but all of my own", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] }).mockResolvedValueOnce({ rows: [] });
    await request(app).get(`/api/goals?user_id=${TEAMMATE_ID}&period_key=2026-04`);
    expect(mockQuery.mock.calls[1][0]).toMatch(/g\.status = 'active'/);

    mockQuery.mockReset();
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/goals?period_key=2026-04');
    expect(mockQuery.mock.calls[0][0]).not.toMatch(/g\.status/);
  });

  it("returns 404 for another group's user without reading their goals", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/goals?user_id=${FOREIGN_USER_ID}&period_key=2026-04`);
    expect(res.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('returns 404 for a malformed user_id', async () => {
    const res = await request(app).get('/api/goals?user_id=nope&period_key=2026-04');
    expect(res.status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 400 when period_key is missing', async () => {
    const res = await request(app).get('/api/goals');
    expect(res.status).toBe(400);
  });
});

describe('POST /api/goals', () => {
  it('creates an active goal for me on an approved type and unit, and returns 201', async () => {
    mockQuery
      .mockResolvedValueOnce(typeRow())
      .mockResolvedValueOnce(unitRow())
      .mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app).post('/api/goals').send(newGoalBody);

    expect(res.status).toBe(201);
    expect(res.body.title).toBe('Read books');
    expect(res.body.status).toBe('active');
    expect(mockQuery).toHaveBeenCalledTimes(3);
    expect(mockQuery.mock.calls[0][1]).toEqual([CATEGORY_ID, MY_GROUP_ID]);
    // [user, category, period, title, target, unit, frequency, goal_type, start_value, status, dates, season, schedule, big goal]
    expect(mockQuery.mock.calls[2][1]).toEqual([ME_ID, CATEGORY_ID, '2026-04', 'Read books', 4, 'books', 'total', 'accumulation', null, 'active', '2026-04-01', '2026-04-30', null, null, null]);
  });

  it("stores the unit's canonical spelling, whatever the client typed", async () => {
    mockQuery
      .mockResolvedValueOnce(typeRow())
      .mockResolvedValueOnce(unitRow({ name: 'books' }))
      .mockResolvedValueOnce({ rows: [sampleGoal] });
    await request(app).post('/api/goals').send({ ...newGoalBody, unit: 'BOOKS' });
    expect(mockQuery.mock.calls[2][1][5]).toBe('books');
  });

  it("takes goal_type from the type and ignores the body's", async () => {
    mockQuery
      .mockResolvedValueOnce(typeRow({ goal_type: 'accumulation' }))
      .mockResolvedValueOnce(unitRow())
      .mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app).post('/api/goals').send({ ...newGoalBody, goal_type: 'measurement' });
    expect(res.status).toBe(201); // no start_value needed: the type is a running total
    expect(mockQuery.mock.calls[2][1][7]).toBe('accumulation');
  });

  it('ignores a user_id in the body', async () => {
    mockQuery
      .mockResolvedValueOnce(typeRow())
      .mockResolvedValueOnce(unitRow())
      .mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app)
      .post('/api/goals')
      .send({ ...newGoalBody, user_id: FOREIGN_USER_ID });
    expect(res.status).toBe(201);
    expect(mockQuery.mock.calls[2][1][0]).toBe(ME_ID);
    expect(mockQuery.mock.calls[2][1]).not.toContain(FOREIGN_USER_ID);
  });

  it('makes the goal pending when it uses my own pending type', async () => {
    mockQuery
      .mockResolvedValueOnce(typeRow({ status: 'pending', proposed_by: ME_ID }))
      .mockResolvedValueOnce(unitRow({ status: 'pending', proposed_by: ME_ID }))
      .mockResolvedValueOnce({ rows: [{ ...sampleGoal, status: 'pending' }] });
    const res = await request(app).post('/api/goals').send(newGoalBody);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending');
    expect(mockQuery.mock.calls[2][1][9]).toBe('pending');
  });

  it('makes the goal pending when it uses my own pending unit on an approved type', async () => {
    mockQuery
      .mockResolvedValueOnce(typeRow())
      .mockResolvedValueOnce(unitRow({ status: 'pending', proposed_by: ME_ID }))
      .mockResolvedValueOnce({ rows: [{ ...sampleGoal, status: 'pending' }] });
    await request(app).post('/api/goals').send(newGoalBody);
    expect(mockQuery.mock.calls[2][1][9]).toBe('pending');
  });

  it("rejects someone else's pending type or unit with 400 and inserts nothing", async () => {
    mockQuery.mockResolvedValueOnce(typeRow({ status: 'pending', proposed_by: TEAMMATE_ID }));
    let res = await request(app).post('/api/goals').send(newGoalBody);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Unknown category');
    expect(mockQuery).toHaveBeenCalledTimes(1);

    mockQuery.mockReset();
    mockQuery
      .mockResolvedValueOnce(typeRow())
      .mockResolvedValueOnce(unitRow({ status: 'pending', proposed_by: TEAMMATE_ID }));
    res = await request(app).post('/api/goals').send(newGoalBody);
    expect(res.status).toBe(400);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it("rejects another group's category with 400 and inserts nothing", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post('/api/goals').send(newGoalBody);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Unknown category');
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('rejects a unit that does not belong to the type with 400', async () => {
    mockQuery.mockResolvedValueOnce(typeRow()).mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post('/api/goals').send({ ...newGoalBody, unit: 'furlongs' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Unknown unit for this goal type' });
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('requires a category_id', async () => {
    const res = await request(app)
      .post('/api/goals')
      .send({ ...newGoalBody, category_id: undefined });
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 400 when required fields missing', async () => {
    const res = await request(app).post('/api/goals').send({ title: 'Incomplete' });
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid frequency_type', async () => {
    const res = await request(app)
      .post('/api/goals')
      .send({ ...newGoalBody, frequency_type: 'hourly' });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/goals — measurement type', () => {
  const measurement = {
    ...newGoalBody,
    title: 'Lose weight',
    target_value: 75,
    unit: 'kg',
  };
  const measurementType = () => typeRow({ name: 'Weight Loss', goal_type: 'measurement' });
  const kg = () => unitRow({ name: 'kg' });

  it('creates a measurement goal with start_value', async () => {
    mockQuery
      .mockResolvedValueOnce(measurementType())
      .mockResolvedValueOnce(kg())
      .mockResolvedValueOnce({ rows: [{ ...sampleGoal, goal_type: 'measurement', start_value: '90.00' }] });
    const res = await request(app)
      .post('/api/goals')
      .send({ ...measurement, start_value: 90 });
    expect(res.status).toBe(201);
    expect(mockQuery.mock.calls[2][1][7]).toBe('measurement');
    expect(mockQuery.mock.calls[2][1][8]).toBe(90);
  });

  it('returns 400 when a measurement type goal is missing start_value, inserting nothing', async () => {
    mockQuery.mockResolvedValueOnce(measurementType()).mockResolvedValueOnce(kg());
    const res = await request(app).post('/api/goals').send(measurement);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/start_value/);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('accumulation goal without start_value succeeds', async () => {
    mockQuery
      .mockResolvedValueOnce(typeRow())
      .mockResolvedValueOnce(unitRow())
      .mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app).post('/api/goals').send(newGoalBody);
    expect(res.status).toBe(201);
  });
});

describe('PUT /api/goals/:id', () => {
  it('updates my goal and returns it, scoped to me in SQL, without any type lookup', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ...sampleGoal, title: 'Updated title' }] });
    const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ title: 'Updated title' });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Updated title');
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/user_id = \$3/);
    expect(sql).not.toMatch(/status/);
    expect(params).toEqual(['Updated title', GOAL_ID, ME_ID]);
  });

  it("returns 404 when the goal is not mine (someone else's or another group's)", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ title: 'Hijack' });
    expect(res.status).toBe(404);
  });

  describe('moving a goal to another type or unit', () => {
    const current = (over: Record<string, unknown> = {}) => ({
      rows: [{ category_id: 'old-category', unit: 'chapters', start_value: null, ...over }],
    });

    it('moves a rejected goal to an approved type and unit, making it active again', async () => {
      mockQuery
        .mockResolvedValueOnce(current()) // the goal as it is now
        .mockResolvedValueOnce(typeRow())
        .mockResolvedValueOnce(unitRow())
        .mockResolvedValueOnce({ rows: [{ ...sampleGoal, status: 'active' }] });
      const res = await request(app)
        .put(`/api/goals/${GOAL_ID}`)
        .send({ category_id: CATEGORY_ID, unit: 'BOOKS', target_value: 3 });

      expect(res.status).toBe(200);
      expect(mockQuery.mock.calls[0][1]).toEqual([GOAL_ID, ME_ID]);
      expect(mockQuery.mock.calls[0][0]).toMatch(/user_id = \$2/);
      const [sql, params] = mockQuery.mock.calls[3];
      expect(sql).toMatch(/status = 'active'/);
      expect(sql).toMatch(/user_id = \$/);
      // target_value, then the new type, canonical unit and goal_type, then id and owner
      expect(params).toEqual([3, CATEGORY_ID, 'books', 'accumulation', GOAL_ID, ME_ID]);
    });

    it('moves a goal to another unit of its own type (category_id unchanged)', async () => {
      mockQuery
        .mockResolvedValueOnce(current({ category_id: CATEGORY_ID }))
        .mockResolvedValueOnce(typeRow())
        .mockResolvedValueOnce(unitRow({ name: 'pages' }))
        .mockResolvedValueOnce({ rows: [sampleGoal] });
      const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ unit: 'pages' });
      expect(res.status).toBe(200);
      expect(mockQuery.mock.calls[1][1]).toEqual([CATEGORY_ID, MY_GROUP_ID]);
      expect(mockQuery.mock.calls[3][1]).toEqual([CATEGORY_ID, 'pages', 'accumulation', GOAL_ID, ME_ID]);
      expect(mockQuery.mock.calls[3][0]).toMatch(/status = 'active'/);
    });

    it('does not touch the status when type and unit stay the same', async () => {
      mockQuery
        .mockResolvedValueOnce(current({ category_id: CATEGORY_ID, unit: 'books' }))
        .mockResolvedValueOnce({ rows: [sampleGoal] });
      const res = await request(app)
        .put(`/api/goals/${GOAL_ID}`)
        .send({ category_id: CATEGORY_ID, unit: 'Books', title: 'Renamed' });
      expect(res.status).toBe(200);
      expect(mockQuery).toHaveBeenCalledTimes(2); // no type lookup, no status change
      expect(mockQuery.mock.calls[1][0]).not.toMatch(/status/);
      expect(mockQuery.mock.calls[1][1]).toEqual(['Renamed', GOAL_ID, ME_ID]);
    });

    it("refuses a pending type or unit, even my own, with 400 and no update", async () => {
      mockQuery
        .mockResolvedValueOnce(current())
        .mockResolvedValueOnce(typeRow({ status: 'pending', proposed_by: ME_ID }));
      let res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ category_id: CATEGORY_ID, unit: 'books' });
      expect(res.status).toBe(400);
      expect(mockQuery).toHaveBeenCalledTimes(2);

      mockQuery.mockReset();
      mockQuery
        .mockResolvedValueOnce(current())
        .mockResolvedValueOnce(typeRow())
        .mockResolvedValueOnce(unitRow({ status: 'pending', proposed_by: ME_ID }));
      res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ category_id: CATEGORY_ID, unit: 'books' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Unknown unit for this goal type');
      expect(mockQuery).toHaveBeenCalledTimes(3);
    });

    it("rejects another group's category with 400", async () => {
      mockQuery.mockResolvedValueOnce(current()).mockResolvedValueOnce({ rows: [] });
      const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ category_id: CATEGORY_ID, unit: 'books' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Unknown category');
      expect(mockQuery).toHaveBeenCalledTimes(2);
    });

    it('answers 404 before any lookup when the goal is not mine', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ category_id: CATEGORY_ID, unit: 'books' });
      expect(res.status).toBe(404);
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('does not let a goal lose its type', async () => {
      mockQuery.mockResolvedValueOnce(current());
      const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ category_id: null });
      expect(res.status).toBe(400);
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('takes the new type goal_type, and asks for start_value when moving to a measurement type', async () => {
      mockQuery
        .mockResolvedValueOnce(current())
        .mockResolvedValueOnce(typeRow({ goal_type: 'measurement' }))
        .mockResolvedValueOnce(unitRow());
      let res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ category_id: CATEGORY_ID, unit: 'books' });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/start_value/);
      expect(mockQuery).toHaveBeenCalledTimes(3);

      mockQuery.mockReset();
      mockQuery
        .mockResolvedValueOnce(current())
        .mockResolvedValueOnce(typeRow({ goal_type: 'measurement' }))
        .mockResolvedValueOnce(unitRow())
        .mockResolvedValueOnce({ rows: [{ ...sampleGoal, goal_type: 'measurement', start_value: '90' }] })
        .mockResolvedValueOnce({ rows: [] }); // its entries: none to work out again
      res = await request(app)
        .put(`/api/goals/${GOAL_ID}`)
        .send({ category_id: CATEGORY_ID, unit: 'books', start_value: 90, target_value: 80 });
      expect(res.status).toBe(200);
      expect(mockQuery.mock.calls[3][1]).toEqual([80, 90, CATEGORY_ID, 'books', 'measurement', GOAL_ID, ME_ID]);
    });

    it('lets a goal that already has a start_value move to a measurement type without sending one', async () => {
      mockQuery
        .mockResolvedValueOnce(current({ start_value: '90.00' }))
        .mockResolvedValueOnce(typeRow({ goal_type: 'measurement' }))
        .mockResolvedValueOnce(unitRow())
        .mockResolvedValueOnce({ rows: [sampleGoal] });
      const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ category_id: CATEGORY_ID, unit: 'books' });
      expect(res.status).toBe(200);
    });
  });
});

describe('DELETE /api/goals/:id', () => {
  it('deletes my goal and returns 204, scoped to me in SQL', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app).delete(`/api/goals/${GOAL_ID}`);
    expect(res.status).toBe(204);
    expect(mockQuery.mock.calls[0][1]).toEqual([GOAL_ID, ME_ID]);
  });

  it('returns 404 when the goal is not mine', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).delete(`/api/goals/${GOAL_ID}`);
    expect(res.status).toBe(404);
  });
});

describe('POST /api/goals/copy-from-previous', () => {
  it('copies my goals and returns count', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [sampleGoal] }) // SELECT goals to copy
      .mockResolvedValueOnce({ rows: [sampleGoal] }); // INSERT each

    const res = await request(app)
      .post('/api/goals/copy-from-previous')
      .send({ from_period_key: '2026-03', to_period_key: '2026-04' });
    expect(res.status).toBe(201);
    expect(res.body.copied).toBe(1);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, '2026-03-01']);
    expect(mockQuery.mock.calls[1][1][0]).toBe(ME_ID);
  });

  it('copies only active goals whose type and unit are still approved', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app)
      .post('/api/goals/copy-from-previous')
      .send({ from_period_key: '2026-03', to_period_key: '2026-04' });

    const sql = mockQuery.mock.calls[0][0];
    expect(sql).toMatch(/g\.status = 'active'/);
    expect(sql).toMatch(/c\.status = 'approved'/);
    expect(sql).toMatch(/cu\.status = 'approved'/);
    expect(sql).toMatch(/lower\(cu\.name\) = lower\(g\.unit\)/);
    expect(sql).toMatch(/is_archived = FALSE/);
  });

  it('creates the copies as active goals', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleGoal] }).mockResolvedValueOnce({ rows: [] });
    await request(app)
      .post('/api/goals/copy-from-previous')
      .send({ from_period_key: '2026-03', to_period_key: '2026-04' });
    expect(mockQuery.mock.calls[1][0]).not.toMatch(/status/); // the column default ('active') applies
  });

  it("ignores a user_id in the body (cannot copy someone else's goals)", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .post('/api/goals/copy-from-previous')
      .send({ user_id: FOREIGN_USER_ID, from_period_key: '2026-03', to_period_key: '2026-04' });
    expect(res.status).toBe(201);
    expect(res.body.copied).toBe(0);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, '2026-03-01']);
  });

  it('returns 400 when required fields missing', async () => {
    const res = await request(app).post('/api/goals/copy-from-previous').send({});
    expect(res.status).toBe(400);
  });
});
