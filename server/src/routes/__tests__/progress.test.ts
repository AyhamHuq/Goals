import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => jest.requireActual('../../test/mockPool').mockPool());
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../../services/notifications/progressHook', () => ({ onProgressLogged: jest.fn() }));

import { pool } from '../../db/pool';
import { mockMember, ME_ID, MY_GROUP_ID } from '../../test/auth';
import { registry } from '../../metrics';
import { onProgressLogged } from '../../services/notifications/progressHook';

const mockQuery = pool.query as jest.Mock;
const mockHook = onProgressLogged as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
  mockHook.mockReset();
  mockMember();
});

const VALID_UUID = '123e4567-e89b-12d3-a456-426614174000';

const sampleEntry = {
  id: VALID_UUID,
  goal_id: VALID_UUID,
  value: '5.00',
  logged_for: '2026-04-03',
  note: null,
  logged_unit: null,
  logged_value: null,
};

/** The goal of an entry of mine, as PUT and DELETE look it up and lock it first */
const lockedGoal = { rows: [{ goal_id: VALID_UUID, unit: 'minutes', category_id: 'cat-1', goal_type: 'accumulation' }] };

describe('GET /api/progress', () => {
  it('returns progress entries for a goal in my group', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] }) // goal is in my group
      .mockResolvedValueOnce({ rows: [sampleEntry] });
    const res = await request(app).get(`/api/progress?goal_id=${VALID_UUID}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(mockQuery.mock.calls[0][1]).toEqual([VALID_UUID, MY_GROUP_ID]);
  });

  it("returns 404 for another group's goal without reading its entries", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/progress?goal_id=${VALID_UUID}`);
    expect(res.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('returns 400 when goal_id is missing', async () => {
    const res = await request(app).get('/api/progress');
    expect(res.status).toBe(400);
  });
});

describe('POST /api/progress', () => {
  const body = { goal_id: VALID_UUID, value: 5, logged_for: '2026-04-03' };

  // The goal as the first lookup sees it (status, unit and type)
  const goalRow = (over: Record<string, unknown> = {}) => ({
    rows: [{ status: 'active', unit: 'minutes', category_id: 'cat-1', ...over }],
  });

  it('creates an entry on my goal and returns 201', async () => {
    mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [sampleEntry] });
    const res = await request(app).post('/api/progress').send(body);
    expect(res.status).toBe(201);
    expect(res.body.goal_id).toBe(VALID_UUID);
    expect(mockQuery.mock.calls[0][1]).toEqual([VALID_UUID, ME_ID]);
    expect(mockQuery.mock.calls[0][0]).toMatch(/g\.user_id = \$2/);
    const [sql, params] = mockQuery.mock.calls[1];
    expect(sql).toMatch(/g\.user_id = \$7/);
    expect(sql).toMatch(/g\.status = 'active'/);
    expect(params[0]).toBe(VALID_UUID);
    expect(params[6]).toBe(ME_ID);
  });

  it('counts goals_progress_entries_total once per entry created, and not for refusals', async () => {
    registry.resetMetrics();
    mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [sampleEntry] });
    await request(app).post('/api/progress').send(body);
    mockQuery.mockResolvedValueOnce(goalRow({ status: 'pending' }));
    await request(app).post('/api/progress').send(body);
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app).post('/api/progress').send(body);
    const metric = (await registry.getMetricsAsJSON()).find(
      (m) => m.name === 'goals_progress_entries_total',
    );
    expect(metric?.values[0].value).toBe(1);
  });

  describe('notification hook', () => {
    it('runs after a saved entry with the member, goal, entry and amount', async () => {
      mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [sampleEntry] });
      const res = await request(app).post('/api/progress').send(body);
      expect(res.status).toBe(201);
      expect(mockHook).toHaveBeenCalledTimes(1);
      expect(mockHook).toHaveBeenCalledWith({ userId: ME_ID, goalId: VALID_UUID, entryId: VALID_UUID, value: 5 });
    });

    it('does not fail the request when the hook rejects', async () => {
      mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [sampleEntry] });
      mockHook.mockRejectedValueOnce(new Error('push service down'));
      const res = await request(app).post('/api/progress').send(body);
      expect(res.status).toBe(201);
      expect(res.body.goal_id).toBe(VALID_UUID);
    });

    it('does not fail the request when the hook throws synchronously', async () => {
      mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [sampleEntry] });
      mockHook.mockImplementationOnce(() => {
        throw new Error('boom');
      });
      const res = await request(app).post('/api/progress').send(body);
      expect(res.status).toBe(201);
    });

    it('answers without waiting for a hook that never settles', async () => {
      mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [sampleEntry] });
      mockHook.mockReturnValueOnce(new Promise(() => undefined)); // never settles
      const res = await request(app).post('/api/progress').send(body);
      expect(res.status).toBe(201);
    });

    it.each([
      ['a goal that is not mine', () => mockQuery.mockResolvedValueOnce({ rows: [] })],
      ['a goal that is not active', () => mockQuery.mockResolvedValueOnce(goalRow({ status: 'pending' }))],
      ['a goal deactivated before the insert', () => mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [] })],
    ])('is not called for %s', async (_label, arrange) => {
      arrange();
      await request(app).post('/api/progress').send(body);
      expect(mockHook).not.toHaveBeenCalled();
    });

    it('is not called for an update or a delete of an entry', async () => {
      mockQuery.mockResolvedValueOnce(lockedGoal).mockResolvedValueOnce({ rows: [sampleEntry] });
      await request(app).put(`/api/progress/${VALID_UUID}`).send({ value: 9 });
      mockQuery.mockResolvedValueOnce(lockedGoal).mockResolvedValueOnce({ rows: [], rowCount: 1 });
      await request(app).delete(`/api/progress/${VALID_UUID}`);
      expect(mockHook).not.toHaveBeenCalled();
    });
  });

  it('returns 404 when the goal is not mine (inserts nothing)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post('/api/progress').send(body);
    expect(res.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it.each(['pending', 'rejected'])('answers 409 goal_not_active for a %s goal and inserts nothing', async (status) => {
    mockQuery.mockResolvedValueOnce(goalRow({ status }));
    const res = await request(app).post('/api/progress').send(body);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'goal_not_active' });
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('answers 409 when the goal stopped being active between the check and the insert', async () => {
    mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post('/api/progress').send(body);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'goal_not_active' });
  });

  it('creates entry with note', async () => {
    mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [{ ...sampleEntry, note: 'Great run!' }] });
    const res = await request(app)
      .post('/api/progress')
      .send({ ...body, note: 'Great run!' });
    expect(res.status).toBe(201);
    expect(res.body.note).toBe('Great run!');
  });

  it('returns 400 when required fields missing', async () => {
    const res = await request(app).post('/api/progress').send({ value: 5 });
    expect(res.status).toBe(400);
  });

  it.each([
    ['neither a value nor a change', { value: undefined }],
    ['both', { change: -500 }],
    ['a change of 0', { value: undefined, change: 0 }],
    ['a change with a logged_value', { value: undefined, change: -500, logged_value: 3 }],
  ])('returns 400 for %s', async (_label, over) => {
    const res = await request(app).post('/api/progress').send({ ...body, ...over });
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 400 when logged_for is invalid date', async () => {
    const res = await request(app)
      .post('/api/progress')
      .send({ ...body, logged_for: 'not-a-date' });
    expect(res.status).toBe(400);
  });

  describe('logged_unit', () => {
    const logged = { ...body, value: 120, logged_unit: 'hours', logged_value: 2 };
    const entry = { ...sampleEntry, value: '120.00', logged_unit: 'hours', logged_value: '2.00' };

    it('accepts a unit that converts to the goal unit within the type', async () => {
      mockQuery
        .mockResolvedValueOnce(goalRow())
        .mockResolvedValueOnce({ rows: [{ name: 'minutes', to_base: '1' }, { name: 'hours', to_base: '60' }] })
        .mockResolvedValueOnce({ rows: [entry] });
      const res = await request(app).post('/api/progress').send(logged);

      expect(res.status).toBe(201);
      expect(res.body.logged_unit).toBe('hours');
      expect(res.body.logged_value).toBe('2.00');
      const [sql, params] = mockQuery.mock.calls[1];
      expect(sql).toMatch(/status = 'approved'/);
      expect(params).toEqual(['cat-1', ['minutes', 'hours']]);
    });

    it('accepts the goal unit itself (any case) without a lookup, even when it has no rate', async () => {
      mockQuery.mockResolvedValueOnce(goalRow({ unit: 'Minutes' })).mockResolvedValueOnce({ rows: [entry] });
      const res = await request(app)
        .post('/api/progress')
        .send({ ...logged, logged_unit: 'minutes' });
      expect(res.status).toBe(201);
      expect(mockQuery).toHaveBeenCalledTimes(2);
    });

    it('answers 400 for a unit the type does not have, inserting nothing', async () => {
      mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [{ name: 'minutes', to_base: '1' }] });
      const res = await request(app).post('/api/progress').send(logged);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/unit/i);
      expect(mockQuery).toHaveBeenCalledTimes(2);
    });

    it('answers 400 when either unit has no rate to convert with', async () => {
      mockQuery
        .mockResolvedValueOnce(goalRow())
        .mockResolvedValueOnce({ rows: [{ name: 'minutes', to_base: '1' }, { name: 'hours', to_base: null }] });
      const res = await request(app).post('/api/progress').send(logged);
      expect(res.status).toBe(400);
      expect(mockQuery).toHaveBeenCalledTimes(2);

      mockQuery.mockReset();
      mockQuery
        .mockResolvedValueOnce(goalRow({ unit: 'laps' }))
        .mockResolvedValueOnce({ rows: [{ name: 'laps', to_base: null }, { name: 'hours', to_base: '60' }] });
      const other = await request(app).post('/api/progress').send(logged);
      expect(other.status).toBe(400);
    });

    it('answers 400 for another unit on a goal that has no type', async () => {
      mockQuery.mockResolvedValueOnce(goalRow({ category_id: null }));
      const res = await request(app).post('/api/progress').send(logged);
      expect(res.status).toBe(400);
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('skips the unit checks when no logged_unit is sent', async () => {
      mockQuery.mockResolvedValueOnce(goalRow()).mockResolvedValueOnce({ rows: [sampleEntry] });
      await request(app).post('/api/progress').send(body);
      expect(mockQuery).toHaveBeenCalledTimes(2);
    });
  });
});

describe('PUT /api/progress/:id', () => {
  it('updates an entry on my goal, scoped to me in SQL', async () => {
    mockQuery.mockResolvedValueOnce(lockedGoal).mockResolvedValueOnce({ rows: [{ ...sampleEntry, value: '10.00' }] });
    const res = await request(app).put(`/api/progress/${VALID_UUID}`).send({ value: 10 });
    expect(res.status).toBe(200);
    expect(res.body.value).toBe('10.00');
    expect(mockQuery.mock.calls[0][1]).toEqual([VALID_UUID, ME_ID]);
    expect(mockQuery.mock.calls[1][1]).toEqual([10, VALID_UUID, ME_ID]);
  });

  it('returns 404 when the entry is not on one of my goals', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).put(`/api/progress/${VALID_UUID}`).send({ value: 10 });
    expect(res.status).toBe(404);
  });

  describe('logged_unit', () => {
    const entryGoal = (over: Record<string, unknown> = {}) => ({
      rows: [{ unit: 'pages', category_id: 'cat-1', ...over }],
    });
    const change = { value: 40, logged_unit: 'juz', logged_value: 2 };

    it('accepts a unit that converts to the goal unit, looking the goal up through the entry', async () => {
      mockQuery
        .mockResolvedValueOnce(entryGoal())
        .mockResolvedValueOnce({ rows: [{ name: 'pages', to_base: '1' }, { name: 'juz', to_base: '20' }] })
        .mockResolvedValueOnce({ rows: [{ ...sampleEntry, value: '40.00', logged_unit: 'juz', logged_value: '2.00' }] });
      const res = await request(app).put(`/api/progress/${VALID_UUID}`).send(change);

      expect(res.status).toBe(200);
      expect(res.body.logged_unit).toBe('juz');
      expect(mockQuery.mock.calls[0][1]).toEqual([VALID_UUID, ME_ID]);
      expect(mockQuery.mock.calls[2][1]).toEqual([40, 'juz', 2, VALID_UUID, ME_ID]);
    });

    it('answers 400 for a unit the type cannot convert, updating nothing', async () => {
      mockQuery.mockResolvedValueOnce(entryGoal()).mockResolvedValueOnce({ rows: [{ name: 'pages', to_base: '1' }] });
      const res = await request(app).put(`/api/progress/${VALID_UUID}`).send(change);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/unit/i);
      expect(mockQuery).toHaveBeenCalledTimes(2);
    });

    it('answers 404 when the entry is not on one of my goals', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      const res = await request(app).put(`/api/progress/${VALID_UUID}`).send(change);
      expect(res.status).toBe(404);
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('clears the logged unit back to the goal unit without any unit check', async () => {
      mockQuery.mockResolvedValueOnce(lockedGoal).mockResolvedValueOnce({ rows: [sampleEntry] });
      const res = await request(app)
        .put(`/api/progress/${VALID_UUID}`)
        .send({ value: 40, logged_unit: null, logged_value: null });
      expect(res.status).toBe(200);
      expect(mockQuery).toHaveBeenCalledTimes(2);
      expect(mockQuery.mock.calls[1][1]).toEqual([40, null, null, VALID_UUID, ME_ID]);
    });
  });
});

describe('DELETE /api/progress/:id', () => {
  it('deletes an entry on my goal and returns 204, scoped to me in SQL', async () => {
    mockQuery.mockResolvedValueOnce(lockedGoal).mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const res = await request(app).delete(`/api/progress/${VALID_UUID}`);
    expect(res.status).toBe(204);
    expect(mockQuery.mock.calls[0][1]).toEqual([VALID_UUID, ME_ID]);
    expect(mockQuery.mock.calls[1][1]).toEqual([VALID_UUID, ME_ID]);
  });

  it('returns 404 when the entry is not on one of my goals', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).delete(`/api/progress/${VALID_UUID}`);
    expect(res.status).toBe(404);
  });
});
