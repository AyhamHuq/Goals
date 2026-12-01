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

import { pool } from '../../db/pool';
import { getPersonalDashboard, getGroupDashboard } from '../../services/dashboardService';
import { mockMember, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const mockPersonal = getPersonalDashboard as jest.Mock;
const mockGroup = getGroupDashboard as jest.Mock;

const FOREIGN_USER_ID = '999e4567-e89b-12d3-a456-426614174000';
const FOREIGN_GROUP_ID = '888e4567-e89b-12d3-a456-426614174000';

beforeEach(() => {
  mockQuery.mockReset();
  mockPersonal.mockReset();
  mockGroup.mockReset();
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
