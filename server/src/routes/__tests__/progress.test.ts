import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { mockMember, ME_ID, MY_GROUP_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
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

  it('creates an entry on my goal and returns 201', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleEntry] });
    const res = await request(app).post('/api/progress').send(body);
    expect(res.status).toBe(201);
    expect(res.body.goal_id).toBe(VALID_UUID);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/g\.user_id = \$7/);
    expect(params[0]).toBe(VALID_UUID);
    expect(params[6]).toBe(ME_ID);
  });

  it('returns 404 when the goal is not mine (inserts nothing)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post('/api/progress').send(body);
    expect(res.status).toBe(404);
  });

  it('creates entry with note', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ...sampleEntry, note: 'Great run!' }] });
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

  it('returns 400 when logged_for is invalid date', async () => {
    const res = await request(app)
      .post('/api/progress')
      .send({ ...body, logged_for: 'not-a-date' });
    expect(res.status).toBe(400);
  });

  it('creates entry with logged_unit and logged_value for multi-unit logging', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ ...sampleEntry, value: '120.00', logged_unit: 'minutes', logged_value: '2.00' }],
    });
    const res = await request(app)
      .post('/api/progress')
      .send({ ...body, value: 120, logged_unit: 'minutes', logged_value: 2 });
    expect(res.status).toBe(201);
    expect(res.body.logged_unit).toBe('minutes');
    expect(res.body.logged_value).toBe('2.00');
  });
});

describe('PUT /api/progress/:id', () => {
  it('updates an entry on my goal, scoped to me in SQL', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ...sampleEntry, value: '10.00' }] });
    const res = await request(app).put(`/api/progress/${VALID_UUID}`).send({ value: 10 });
    expect(res.status).toBe(200);
    expect(res.body.value).toBe('10.00');
    expect(mockQuery.mock.calls[0][1]).toEqual([10, VALID_UUID, ME_ID]);
  });

  it('returns 404 when the entry is not on one of my goals', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).put(`/api/progress/${VALID_UUID}`).send({ value: 10 });
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/progress/:id', () => {
  it('deletes an entry on my goal and returns 204, scoped to me in SQL', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [sampleEntry] });
    const res = await request(app).delete(`/api/progress/${VALID_UUID}`);
    expect(res.status).toBe(204);
    expect(mockQuery.mock.calls[0][1]).toEqual([VALID_UUID, ME_ID]);
  });

  it('returns 404 when the entry is not on one of my goals', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).delete(`/api/progress/${VALID_UUID}`);
    expect(res.status).toBe(404);
  });
});
