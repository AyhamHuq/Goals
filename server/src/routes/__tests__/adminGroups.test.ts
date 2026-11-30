import request from 'supertest';

jest.mock('../../config', () => {
  const actual = jest.requireActual('../../config');
  return { ...actual, config: { ...actual.config, adminPin: '1234' } };
});
jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { app } from '../../app';
import { pool } from '../../db/pool';
import { mockSignedOut } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
  mockSignedOut(); // the admin host has no member session
});

describe('GET /api/admin/groups', () => {
  it('requires the admin PIN cookie', async () => {
    const res = await request(app).get('/api/admin/groups');
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('lists every group with member, claimed and activity stats, without any member session', async () => {
    const groups = [
      { id: 'g1', name: 'Our Family', member_count: 6, claimed_count: 4, pending_requests: 2, created_at: '2026-01-01T00:00:00.000Z', last_active_at: '2026-04-10T12:00:00.000Z' },
      { id: 'g2', name: 'Book Club', member_count: 3, claimed_count: 0, pending_requests: 0, created_at: '2026-02-01T00:00:00.000Z', last_active_at: null },
    ];
    const agent = request.agent(app);
    await agent.post('/api/admin/auth').send({ pin: '1234' }).expect(200);

    mockQuery.mockResolvedValueOnce({ rows: groups });
    const res = await agent.get('/api/admin/groups');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(groups);
    expect(mockQuery.mock.calls[0][0]).toMatch(/COUNT\(u\.id\)/);
    expect(mockQuery.mock.calls[0][0]).toMatch(/COUNT\(u\.auth_user_id\)/);
    expect(mockQuery.mock.calls[0][0]).toMatch(/MAX\(u\.last_active_at\)/);
    // pending requests are counted per group, only while still pending
    expect(mockQuery.mock.calls[0][0]).toMatch(/FROM group_join_requests/);
    expect(mockQuery.mock.calls[0][0]).toMatch(/status = 'pending'/);
    expect(mockQuery.mock.calls[0][0]).toMatch(/AS pending_requests/);
  });
});
