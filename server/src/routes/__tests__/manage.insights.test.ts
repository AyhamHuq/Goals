import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../../services/insightsService', () => ({
  ...jest.requireActual('../../services/insightsService'),
  getInsights: jest.fn(),
}));

import { getInsights } from '../../services/insightsService';
import { mockMember, mockSignedOut, MY_GROUP_ID } from '../../test/auth';

const mockGetInsights = getInsights as jest.Mock;

beforeEach(() => {
  mockGetInsights.mockReset();
  mockGetInsights.mockResolvedValue({ today: '2026-12-17', members: [] });
});

describe('GET /api/manage/insights', () => {
  it('401s when signed out and 403s for plain members', async () => {
    mockSignedOut();
    expect((await request(app).get('/api/manage/insights')).status).toBe(401);
    mockMember({ role: 'member' });
    expect((await request(app).get('/api/manage/insights')).status).toBe(403);
    expect(mockGetInsights).not.toHaveBeenCalled();
  });

  it('defaults to the month and always uses the admin’s own group', async () => {
    mockMember({ role: 'admin' });
    const res = await request(app).get('/api/manage/insights').query({ group_id: 'someone-elses' });
    expect(res.status).toBe(200);
    expect(mockGetInsights).toHaveBeenCalledWith(MY_GROUP_ID, 'month');
  });

  it.each(['week', 'month', 'quarter', 'all'])('accepts range=%s', async (range) => {
    mockMember({ role: 'admin' });
    expect((await request(app).get('/api/manage/insights').query({ range })).status).toBe(200);
    expect(mockGetInsights).toHaveBeenCalledWith(MY_GROUP_ID, range);
  });

  it('400s for an unknown range', async () => {
    mockMember({ role: 'admin' });
    expect((await request(app).get('/api/manage/insights').query({ range: 'year' })).status).toBe(400);
    expect(mockGetInsights).not.toHaveBeenCalled();
  });
});
