import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { mockMember, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';
import { registry } from '../../metrics';

const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
  mockMember();
});

const FOREIGN_USER_ID = '999e4567-e89b-12d3-a456-426614174000';
const TODAY = new Date().toISOString().split('T')[0];
const YESTERDAY = (() => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().split('T')[0];
})();
const TOMORROW = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().split('T')[0];
})();

describe('POST /api/daily-completions', () => {
  it('marks today as done for me and returns 201', async () => {
    const row = { id: 'comp-1', user_id: ME_ID, completed_date: TODAY };
    mockQuery.mockResolvedValueOnce({ rows: [row] });

    const res = await request(app).post('/api/daily-completions').send({ completed_date: TODAY });

    expect(res.status).toBe(201);
    expect(res.body.completed_date).toBe(TODAY);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, TODAY]);
  });

  it('ignores a user_id in the body (cannot mark days for someone else)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'c', user_id: ME_ID, completed_date: TODAY }] });

    const res = await request(app)
      .post('/api/daily-completions')
      .send({ user_id: FOREIGN_USER_ID, completed_date: TODAY });

    expect(res.status).toBe(201);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, TODAY]);
  });

  it('marks a past day as done', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'comp-2', user_id: ME_ID, completed_date: YESTERDAY }],
    });
    const res = await request(app)
      .post('/api/daily-completions')
      .send({ completed_date: YESTERDAY });
    expect(res.status).toBe(201);
  });

  it('rejects future dates with 400', async () => {
    const res = await request(app)
      .post('/api/daily-completions')
      .send({ completed_date: TOMORROW });
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('is idempotent: returns 201 even if already completed', async () => {
    // DO UPDATE SET ... RETURNING always returns the row
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'comp-1', user_id: ME_ID, completed_date: TODAY }],
    });
    const res = await request(app).post('/api/daily-completions').send({ completed_date: TODAY });
    expect(res.status).toBe(201);
  });

  it('returns 400 when completed_date is missing', async () => {
    const res = await request(app).post('/api/daily-completions').send({});
    expect(res.status).toBe(400);
  });

  describe('goals_daily_completions_total', () => {
    const completions = async () =>
      (await registry.getMetricsAsJSON()).find((m) => m.name === 'goals_daily_completions_total')
        ?.values[0]?.value;

    beforeEach(() => registry.resetMetrics());

    it('counts a day newly marked as done, and keeps the row the way the client saw it', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'c', user_id: ME_ID, completed_date: TODAY, inserted: true }],
      });
      const res = await request(app).post('/api/daily-completions').send({ completed_date: TODAY });
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ id: 'c', user_id: ME_ID, completed_date: TODAY });
      expect(await completions()).toBe(1);
    });

    it('does not count a day that was already marked (the upsert hit the conflict)', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'c', user_id: ME_ID, completed_date: TODAY, inserted: false }],
      });
      const res = await request(app).post('/api/daily-completions').send({ completed_date: TODAY });
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ id: 'c', user_id: ME_ID, completed_date: TODAY });
      expect(await completions()).toBe(0);
    });
  });
});

describe('DELETE /api/daily-completions', () => {
  it('deletes my completion and returns 204', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app).delete(`/api/daily-completions?completed_date=${TODAY}`);

    expect(res.status).toBe(204);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('DELETE'), [ME_ID, TODAY]);
  });

  it('ignores a user_id param (only ever deletes my own)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app).delete(
      `/api/daily-completions?user_id=${FOREIGN_USER_ID}&completed_date=${TODAY}`,
    );
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, TODAY]);
  });

  it('returns 400 when completed_date is missing', async () => {
    const res = await request(app).delete('/api/daily-completions');
    expect(res.status).toBe(400);
  });
});

describe('GET /api/daily-completions', () => {
  it('defaults to my own completions in range', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ completed_date: YESTERDAY }, { completed_date: TODAY }],
    });

    const res = await request(app).get(`/api/daily-completions?from=${YESTERDAY}&to=${TODAY}`);

    expect(res.status).toBe(200);
    expect(res.body.completions).toHaveLength(2);
    expect(res.body.completions).toContain(TODAY);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, YESTERDAY, TODAY]);
  });

  it('reads a teammate in my group', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] }) // same-group check
      .mockResolvedValueOnce({ rows: [{ completed_date: TODAY }] });
    const res = await request(app).get(
      `/api/daily-completions?user_id=${TEAMMATE_ID}&from=${TODAY}&to=${TODAY}`,
    );
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]).toEqual([TEAMMATE_ID, MY_GROUP_ID]);
    expect(mockQuery.mock.calls[1][1]).toEqual([TEAMMATE_ID, TODAY, TODAY]);
  });

  it("returns 404 for another group's user", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(
      `/api/daily-completions?user_id=${FOREIGN_USER_ID}&from=${TODAY}&to=${TODAY}`,
    );
    expect(res.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('returns empty array when no completions in range', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/daily-completions?from=${TODAY}&to=${TODAY}`);
    expect(res.status).toBe(200);
    expect(res.body.completions).toEqual([]);
  });

  it('returns 400 when from/to are missing', async () => {
    const res = await request(app).get('/api/daily-completions');
    expect(res.status).toBe(400);
  });
});
