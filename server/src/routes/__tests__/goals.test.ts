import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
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
  category_id: null,
  period_key: '2026-04',
  title: 'Read books',
  target_value: '4.00',
  unit: 'books',
  frequency_type: 'total',
  goal_type: 'accumulation',
  start_value: null,
  is_archived: false,
};

const newGoalBody = {
  period_key: '2026-04',
  title: 'Read books',
  target_value: 4,
  unit: 'books',
  frequency_type: 'total',
};

describe('GET /api/goals', () => {
  it('defaults to my own goals when user_id is omitted', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app).get('/api/goals?period_key=2026-04');
    expect(res.status).toBe(200);
    expect(res.body[0].title).toBe('Read books');
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, '2026-04']);
  });

  it('returns a teammate in my group', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] }) // same-group check
      .mockResolvedValueOnce({ rows: [{ ...sampleGoal, user_id: TEAMMATE_ID }] });
    const res = await request(app).get(`/api/goals?user_id=${TEAMMATE_ID}&period_key=2026-04`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(mockQuery.mock.calls[0][1]).toEqual([TEAMMATE_ID, MY_GROUP_ID]);
    expect(mockQuery.mock.calls[1][1]).toEqual([TEAMMATE_ID, '2026-04']);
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
  it('creates a goal for me and returns 201', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app).post('/api/goals').send(newGoalBody);
    expect(res.status).toBe(201);
    expect(res.body.title).toBe('Read books');
    expect(mockQuery.mock.calls[0][1][0]).toBe(ME_ID);
  });

  it('ignores a user_id in the body', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app)
      .post('/api/goals')
      .send({ ...newGoalBody, user_id: FOREIGN_USER_ID });
    expect(res.status).toBe(201);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][1][0]).toBe(ME_ID);
    expect(mockQuery.mock.calls[0][1]).not.toContain(FOREIGN_USER_ID);
  });

  it("accepts a category from my group", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] }) // category is in my group
      .mockResolvedValueOnce({ rows: [{ ...sampleGoal, category_id: CATEGORY_ID }] });
    const res = await request(app)
      .post('/api/goals')
      .send({ ...newGoalBody, category_id: CATEGORY_ID });
    expect(res.status).toBe(201);
    expect(mockQuery.mock.calls[0][1]).toEqual([CATEGORY_ID, MY_GROUP_ID]);
  });

  it("rejects another group's category with 400 and inserts nothing", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .post('/api/goals')
      .send({ ...newGoalBody, category_id: CATEGORY_ID });
    expect(res.status).toBe(400);
    expect(mockQuery).toHaveBeenCalledTimes(1);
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

describe('POST /api/goals — measurement goal', () => {
  const measurement = {
    ...newGoalBody,
    title: 'Lose weight',
    target_value: 75,
    unit: 'kg',
    goal_type: 'measurement',
  };

  it('creates a measurement goal with start_value', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ ...sampleGoal, goal_type: 'measurement', start_value: '90.00' }],
    });
    const res = await request(app)
      .post('/api/goals')
      .send({ ...measurement, start_value: 90 });
    expect(res.status).toBe(201);
  });

  it('returns 400 when measurement goal is missing start_value', async () => {
    const res = await request(app).post('/api/goals').send(measurement);
    expect(res.status).toBe(400);
  });

  it('accumulation goal without start_value succeeds', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app)
      .post('/api/goals')
      .send({ ...newGoalBody, goal_type: 'accumulation' });
    expect(res.status).toBe(201);
  });
});

describe('PUT /api/goals/:id', () => {
  it('updates my goal and returns it, scoped to me in SQL', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ...sampleGoal, title: 'Updated title' }] });
    const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ title: 'Updated title' });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Updated title');
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/user_id = \$3/);
    expect(params).toEqual(['Updated title', GOAL_ID, ME_ID]);
  });

  it("returns 404 when the goal is not mine (someone else's or another group's)", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ title: 'Hijack' });
    expect(res.status).toBe(404);
  });

  it("rejects moving a goal into another group's category", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] }); // category check fails
    const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ category_id: CATEGORY_ID });
    expect(res.status).toBe(400);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('allows clearing the category without a lookup', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleGoal] });
    const res = await request(app).put(`/api/goals/${GOAL_ID}`).send({ category_id: null });
    expect(res.status).toBe(200);
    expect(mockQuery).toHaveBeenCalledTimes(1);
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
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, '2026-03']);
    expect(mockQuery.mock.calls[1][1][0]).toBe(ME_ID);
  });

  it("ignores a user_id in the body (cannot copy someone else's goals)", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .post('/api/goals/copy-from-previous')
      .send({ user_id: FOREIGN_USER_ID, from_period_key: '2026-03', to_period_key: '2026-04' });
    expect(res.status).toBe(201);
    expect(res.body.copied).toBe(0);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, '2026-03']);
  });

  it('returns 400 when required fields missing', async () => {
    const res = await request(app).post('/api/goals/copy-from-previous').send({});
    expect(res.status).toBe(400);
  });
});
