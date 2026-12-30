import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

jest.mock('../../services/dashboardService', () => ({
  getPersonalDashboard: jest.fn(),
  getGroupDashboard: jest.fn(),
}));

import { pool } from '../../db/pool';
import { getPersonalDashboard } from '../../services/dashboardService';
import { mockMember, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const mockPersonal = getPersonalDashboard as jest.Mock;

const FOREIGN_USER_ID = '999e4567-e89b-12d3-a456-426614174000';

beforeEach(() => {
  mockQuery.mockReset();
  mockPersonal.mockReset();
  mockMember();
});

describe('GET /api/history', () => {
  it('returns my distinct period_keys sorted desc by default', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ period_key: '2026-04' }, { period_key: '2026-03' }, { period_key: '2026-02' }],
    });

    const res = await request(app).get('/api/history');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(['2026-04', '2026-03', '2026-02']);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, expect.any(String)]);
  });

  it('lists only periods that have active goals', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/history');
    expect(mockQuery.mock.calls[0][0]).toMatch(/status = 'active'/);
  });

  it('reads a teammate in my group', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] })
      .mockResolvedValueOnce({ rows: [{ period_key: '2026-04' }] });
    const res = await request(app).get(`/api/history?user_id=${TEAMMATE_ID}`);
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]).toEqual([TEAMMATE_ID, MY_GROUP_ID]);
    expect(mockQuery.mock.calls[1][1]).toEqual([TEAMMATE_ID, expect.any(String)]);
  });

  it("returns 404 for another group's user", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/history?user_id=${FOREIGN_USER_ID}`);
    expect(res.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});

describe('GET /api/history/:period_key', () => {
  const data = {
    period_key: '2026-03',
    days_in_month: 31,
    days_elapsed: 31,
    weeks_elapsed: 4.43,
    goals: [],
  };

  it('returns my dashboard data for the given period by default', async () => {
    mockPersonal.mockResolvedValueOnce(data);
    const res = await request(app).get('/api/history/2026-03');
    expect(res.status).toBe(200);
    expect(res.body.period_key).toBe('2026-03');
    expect(mockPersonal).toHaveBeenCalledWith(ME_ID, '2026-03', undefined, { activeOnly: true, history: true });
  });

  it("returns 404 for another group's user and never builds the dashboard", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/history/2026-03?user_id=${FOREIGN_USER_ID}`);
    expect(res.status).toBe(404);
    expect(mockPersonal).not.toHaveBeenCalled();
  });
});
