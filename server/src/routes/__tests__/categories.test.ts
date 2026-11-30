import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { mockMember, MY_GROUP_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const OTHER_GROUP_ID = '99999999-9999-4999-8999-999999999999';

beforeEach(() => {
  mockQuery.mockReset();
  mockMember();
});

describe('GET /api/categories', () => {
  it('returns categories for my group ordered by sort_order', async () => {
    const cats = [
      { id: 'cat-1', name: 'Health', sort_order: 0 },
      { id: 'cat-2', name: 'Reading', sort_order: 1 },
    ];
    mockQuery.mockResolvedValueOnce({ rows: cats });

    const res = await request(app).get('/api/categories');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(cats);
    expect(mockQuery.mock.calls[0][1]).toEqual([MY_GROUP_ID]);
  });

  it("ignores another group's group_id query param", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/categories?group_id=${OTHER_GROUP_ID}`);
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]).toEqual([MY_GROUP_ID]);
  });
});

describe('POST /api/categories', () => {
  it('creates a category in my group and returns 201', async () => {
    const created = { id: 'cat-new', group_id: MY_GROUP_ID, name: 'Fitness', icon: '🏃' };
    mockQuery.mockResolvedValueOnce({ rows: [created] });

    const res = await request(app).post('/api/categories').send({ name: 'Fitness', icon: '🏃' });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Fitness');
    expect(mockQuery.mock.calls[0][1]).toEqual([MY_GROUP_ID, 'Fitness', '🏃']);
  });

  it('ignores a group_id in the body', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'c' }] });
    const res = await request(app)
      .post('/api/categories')
      .send({ group_id: OTHER_GROUP_ID, name: 'Sneaky' });
    expect(res.status).toBe(201);
    expect(mockQuery.mock.calls[0][1][0]).toBe(MY_GROUP_ID);
  });

  it('returns 400 when name is missing', async () => {
    const res = await request(app).post('/api/categories').send({ icon: 'x' });
    expect(res.status).toBe(400);
  });
});
