import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

// Mock the dashboard service so we don't have to chain many queries
jest.mock('../../services/dashboardService', () => ({
  getPersonalDashboard: jest.fn(),
  getGroupDashboard: jest.fn(),
}));
jest.mock('../../services/compareService', () => ({ getGroupCompare: jest.fn() }));

import { pool } from '../../db/pool';
import { getPersonalDashboard, getGroupDashboard } from '../../services/dashboardService';
import { getGroupCompare } from '../../services/compareService';
import { mockMember, mockSignedOut, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const mockPersonal = getPersonalDashboard as jest.Mock;
const mockGroup = getGroupDashboard as jest.Mock;
const mockCompare = getGroupCompare as jest.Mock;

const FOREIGN_USER_ID = '999e4567-e89b-12d3-a456-426614174000';
const FOREIGN_GROUP_ID = '888e4567-e89b-12d3-a456-426614174000';

beforeEach(() => {
  mockQuery.mockReset();
  mockPersonal.mockReset();
  mockGroup.mockReset();
  mockCompare.mockReset();
  mockMember();
});

describe('GET /api/dashboard/personal', () => {
  const data = {
    period_key: '2026-04',
    days_in_month: 30,
    days_elapsed: 3,
    weeks_elapsed: 0.43,
    goals: [],
  };

  it('defaults to my own dashboard', async () => {
    mockPersonal.mockResolvedValueOnce(data);
    const res = await request(app).get('/api/dashboard/personal?period_key=2026-04');
    expect(res.status).toBe(200);
    expect(res.body.period_key).toBe('2026-04');
    expect(mockPersonal).toHaveBeenCalledWith(ME_ID, '2026-04', undefined, { activeOnly: false });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns a teammate in my group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] });
    mockPersonal.mockResolvedValueOnce(data);
    const res = await request(app).get(
      `/api/dashboard/personal?user_id=${TEAMMATE_ID}&period_key=2026-04`,
    );
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]).toEqual([TEAMMATE_ID, MY_GROUP_ID]);
    expect(mockPersonal).toHaveBeenCalledWith(TEAMMATE_ID, '2026-04', undefined, { activeOnly: true });
  });

  it("returns 404 for another group's user and never builds the dashboard", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(
      `/api/dashboard/personal?user_id=${FOREIGN_USER_ID}&period_key=2026-04`,
    );
    expect(res.status).toBe(404);
    expect(mockPersonal).not.toHaveBeenCalled();
  });

  it('returns 400 when period_key is missing', async () => {
    const res = await request(app).get('/api/dashboard/personal');
    expect(res.status).toBe(400);
  });
});

describe('GET /api/dashboard/group', () => {
  const data = {
    users: [{ user: { id: ME_ID, display_name: 'Alice', avatar_color: '#1976d2' }, goals: [] }],
  };

  it('returns my group dashboard', async () => {
    mockGroup.mockResolvedValueOnce(data);
    const res = await request(app).get('/api/dashboard/group?period_key=2026-04');
    expect(res.status).toBe(200);
    expect(res.body.users[0].user.display_name).toBe('Alice');
    expect(mockGroup).toHaveBeenCalledWith(MY_GROUP_ID, '2026-04', undefined);
  });

  it("ignores another group's group_id param", async () => {
    mockGroup.mockResolvedValueOnce(data);
    const res = await request(app).get(
      `/api/dashboard/group?group_id=${FOREIGN_GROUP_ID}&period_key=2026-04`,
    );
    expect(res.status).toBe(200);
    expect(mockGroup).toHaveBeenCalledWith(MY_GROUP_ID, '2026-04', undefined);
  });

  it('returns 400 when period_key is missing', async () => {
    const res = await request(app).get('/api/dashboard/group');
    expect(res.status).toBe(400);
  });
});

describe('GET /api/dashboard/group/compare', () => {
  const CATEGORY_ID = '44444444-4444-4444-8444-444444444444';
  const url = (query: string) => `/api/dashboard/group/compare?${query}`;
  const data = {
    category: { id: CATEGORY_ID, name: 'Reading', units: [] },
    period_key: '2026-12',
    start_date: '2026-12-01',
    end_date: '2026-12-10',
    days: 10,
    members: [],
    unconverted: [],
  };

  it('returns the comparison for a category in my group, with the group taken from the session', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] }); // categoryInMyGroup
    mockCompare.mockResolvedValueOnce(data);

    const res = await request(app).get(
      url(`category_id=${CATEGORY_ID}&period_key=2026-12&group_id=${FOREIGN_GROUP_ID}`),
    );

    expect(res.status).toBe(200);
    expect(res.body.days).toBe(10);
    expect(mockQuery.mock.calls[0][1]).toEqual([CATEGORY_ID, MY_GROUP_ID]);
    expect(mockCompare).toHaveBeenCalledWith(MY_GROUP_ID, CATEGORY_ID, '2026-12', undefined);
  });

  it('passes reference_date through', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] });
    mockCompare.mockResolvedValueOnce(data);

    const res = await request(app).get(
      url(`category_id=${CATEGORY_ID}&period_key=2026-12&reference_date=2026-12-05`),
    );

    expect(res.status).toBe(200);
    expect(mockCompare).toHaveBeenCalledWith(MY_GROUP_ID, CATEGORY_ID, '2026-12', '2026-12-05');
  });

  it.each([
    ['category_id is missing', 'period_key=2026-12'],
    ['category_id is not a uuid', 'category_id=reading&period_key=2026-12'],
    ['period_key is missing', `category_id=${CATEGORY_ID}`],
    ['period_key is not YYYY-MM', `category_id=${CATEGORY_ID}&period_key=2026-13`],
    ['period_key has a day', `category_id=${CATEGORY_ID}&period_key=2026-12-01`],
    ['reference_date is not YYYY-MM-DD', `category_id=${CATEGORY_ID}&period_key=2026-12&reference_date=yesterday`],
    ['reference_date is not a real day', `category_id=${CATEGORY_ID}&period_key=2026-12&reference_date=2026-02-30`],
    ['a parameter is repeated', `category_id=${CATEGORY_ID}&category_id=${CATEGORY_ID}&period_key=2026-12`],
  ])('returns 400 when %s', async (_name, query) => {
    const res = await request(app).get(url(query));
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockCompare).not.toHaveBeenCalled();
  });

  it("returns 404 for another group's category and never builds the comparison", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(url(`category_id=${CATEGORY_ID}&period_key=2026-12`));
    expect(res.status).toBe(404);
    expect(mockCompare).not.toHaveBeenCalled();
  });

  it('returns 404 when the service says the category is not an approved type', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] });
    mockCompare.mockResolvedValueOnce({ error: 'not_found' });
    const res = await request(app).get(url(`category_id=${CATEGORY_ID}&period_key=2026-12`));
    expect(res.status).toBe(404);
  });

  it('returns 400 not_comparable for a measurement type', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] });
    mockCompare.mockResolvedValueOnce({ error: 'not_comparable' });
    const res = await request(app).get(url(`category_id=${CATEGORY_ID}&period_key=2026-12`));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'not_comparable' });
  });

  it('returns 401 when signed out', async () => {
    mockSignedOut();
    const res = await request(app).get(url(`category_id=${CATEGORY_ID}&period_key=2026-12`));
    expect(res.status).toBe(401);
    expect(mockCompare).not.toHaveBeenCalled();
  });
});
