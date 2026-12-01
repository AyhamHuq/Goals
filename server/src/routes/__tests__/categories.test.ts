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

const THIS_MONTH = new Date().toISOString().slice(0, 7);

describe('GET /api/categories', () => {
  const unit = (over: Record<string, unknown> = {}) => ({
    id: 'u-1',
    name: 'pages',
    to_base: 1,
    is_main: true,
    sort_order: 0,
    ...over,
  });

  it('returns my group categories with goal_type, units and goals_this_month', async () => {
    const cats = [
      {
        id: 'cat-1',
        name: 'Health',
        icon: 'heart',
        sort_order: 0,
        goal_type: 'accumulation',
        units: [unit({ id: 'u-1', name: 'days' })],
        goals_this_month: 2,
      },
      {
        id: 'cat-2',
        name: 'Weight Loss',
        icon: 'scale',
        sort_order: 1,
        goal_type: 'measurement',
        units: [unit({ id: 'u-2', name: 'lbs' }), unit({ id: 'u-3', name: 'kg', to_base: 2.2, is_main: false, sort_order: 1 })],
        goals_this_month: 0,
      },
    ];
    mockQuery.mockResolvedValueOnce({ rows: cats });

    const res = await request(app).get('/api/categories');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(cats);
  });

  it("scopes the query to my group and counts this month's non-archived goals", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/categories');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(params).toEqual([MY_GROUP_ID, THIS_MONTH]);
    expect(sql).toMatch(/FROM categories/);
    expect(sql).toMatch(/category_units/);
    expect(sql).toMatch(/is_archived/);
    expect(sql).toMatch(/ORDER BY[\s\S]*sort_order/);
  });

  it('turns NUMERIC strings and missing units into numbers, null and []', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'cat-1',
          name: 'Swimming',
          icon: 'star',
          sort_order: 0,
          goal_type: 'accumulation',
          units: [unit({ name: 'laps', to_base: '1' }), unit({ id: 'u-2', name: 'meters', to_base: '0.04', is_main: false }), unit({ id: 'u-3', name: 'lengths', to_base: null, is_main: false })],
          goals_this_month: '3',
        },
        { id: 'cat-2', name: 'Gardening', icon: 'star', sort_order: 1, goal_type: 'accumulation', units: null, goals_this_month: 0 },
      ],
    });

    const res = await request(app).get('/api/categories');
    expect(res.body[0].units.map((u: { to_base: unknown }) => u.to_base)).toEqual([1, 0.04, null]);
    expect(res.body[0].goals_this_month).toBe(3);
    expect(res.body[1].units).toEqual([]);
  });

  it("ignores another group's group_id query param", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/categories?group_id=${OTHER_GROUP_ID}`);
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1][0]).toBe(MY_GROUP_ID);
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
