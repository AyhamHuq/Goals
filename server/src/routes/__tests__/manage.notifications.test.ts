import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { mockMember, mockSignedOut, MY_GROUP_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [{ sent: '10', led: '4' }] });
});

describe('GET /api/manage/notifications/stats', () => {
  it('401s signed out and 403s for plain members', async () => {
    mockSignedOut();
    expect((await request(app).get('/api/manage/notifications/stats')).status).toBe(401);
    mockMember({ role: 'member' });
    expect((await request(app).get('/api/manage/notifications/stats')).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('counts the last 7 days of sent pace check-ins in the admin’s own group', async () => {
    mockMember({ role: 'admin' });
    const res = await request(app).get('/api/manage/notifications/stats');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ checkins_sent_7d: 10, led_to_log_2h_pct: 40 });
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain("category = 'pace'");
    expect(sql).toContain("status = 'sent'");
    expect(sql).toContain('progress_entries');
    expect(sql).toContain("INTERVAL '2 hours'");
    expect(params).toEqual([MY_GROUP_ID]);
  });

  it('answers null for the share when nothing was sent', async () => {
    mockMember({ role: 'admin' });
    mockQuery.mockResolvedValue({ rows: [{ sent: '0', led: '0' }] });
    const res = await request(app).get('/api/manage/notifications/stats');
    expect(res.body).toEqual({ checkins_sent_7d: 0, led_to_log_2h_pct: null });
  });
});
