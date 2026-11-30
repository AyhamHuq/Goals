import request from 'supertest';

jest.mock('../../config', () => {
  const actual = jest.requireActual('../../config');
  return { ...actual, config: { ...actual.config, adminPin: '1234' } };
});
jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../../services/adminAnalyticsService');

import { app } from '../../app';
import * as analytics from '../../services/adminAnalyticsService';
import { mockSignedOut } from '../../test/auth';

const GROUP_ID = '223e4567-e89b-42d3-a456-426614174000';
const USER_ID = '123e4567-e89b-42d3-a456-426614174000';
const m = analytics as jest.Mocked<typeof analytics>;

async function adminAgent() {
  const agent = request.agent(app);
  await agent.post('/api/admin/auth').send({ pin: '1234' }).expect(200);
  return agent;
}

beforeEach(() => {
  jest.resetAllMocks();
  mockSignedOut();
});

// path, the mocked service function, and the index of the groupId argument it must receive
const endpoints: Array<[string, () => jest.Mock, number]> = [
  ['/api/admin/overview', () => m.getOverview as jest.Mock, 2],
  ['/api/admin/trends', () => m.getTrends as jest.Mock, 3],
  ['/api/admin/heatmap', () => m.getHeatmap as jest.Mock, 2],
  ['/api/admin/users', () => m.getUsers as jest.Mock, 2],
  [`/api/admin/users/${USER_ID}/detail`, () => m.getUserDetail as jest.Mock, 3],
  ['/api/admin/goals/goal-1/detail', () => m.getGoalDetail as jest.Mock, 1],
  ['/api/admin/engagement', () => m.getEngagement as jest.Mock, 2],
  ['/api/admin/notifications', () => m.getNotificationStats as jest.Mock, 0],
];

describe.each(endpoints)('GET %s group filtering', (path, fn, idx) => {
  beforeEach(() => {
    fn().mockResolvedValue({ ok: true });
  });

  it('passes a valid group_id to the service', async () => {
    const agent = await adminAgent();
    const res = await agent.get(path).query({ group_id: GROUP_ID });
    expect(res.status).toBe(200);
    expect(fn().mock.calls[0][idx]).toBe(GROUP_ID);
  });

  it('is global when group_id is omitted', async () => {
    const agent = await adminAgent();
    const res = await agent.get(path);
    expect(res.status).toBe(200);
    expect(fn().mock.calls[0][idx]).toBeUndefined();
  });

  it('rejects a malformed group_id with 400 and never queries', async () => {
    const agent = await adminAgent();
    const res = await agent.get(path).query({ group_id: 'not-a-uuid' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/group_id/);
    expect(fn()).not.toHaveBeenCalled();
  });

  it('rejects a repeated group_id with 400', async () => {
    const agent = await adminAgent();
    const res = await agent.get(`${path}?group_id=${GROUP_ID}&group_id=${GROUP_ID}`);
    expect(res.status).toBe(400);
  });
});

describe('heatmap with user_id', () => {
  it('passes user and group', async () => {
    (m.getHeatmap as jest.Mock).mockResolvedValue([]);
    const agent = await adminAgent();
    await agent.get('/api/admin/heatmap').query({ year: '2026', user_id: USER_ID, group_id: GROUP_ID }).expect(200);
    expect(m.getHeatmap).toHaveBeenCalledWith(2026, USER_ID, GROUP_ID);
  });
});

describe('detail routes return 404 when the target is outside the group', () => {
  it('user detail', async () => {
    (m.getUserDetail as jest.Mock).mockResolvedValue(null);
    const agent = await adminAgent();
    await agent.get(`/api/admin/users/${USER_ID}/detail`).query({ group_id: GROUP_ID }).expect(404);
  });

  it('goal detail', async () => {
    (m.getGoalDetail as jest.Mock).mockResolvedValue(null);
    const agent = await adminAgent();
    await agent.get('/api/admin/goals/goal-1/detail').query({ group_id: GROUP_ID }).expect(404);
  });
});
