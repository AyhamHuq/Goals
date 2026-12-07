import request from 'supertest';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
// The real manageLimiter is skipped under NODE_ENV=test; swap in one that counts, with a budget of 1
jest.mock('../../middleware/rateLimit', () => {
  const actual = jest.requireActual('../../middleware/rateLimit');
  return {
    ...actual,
    manageLimiter: actual.createRateLimiter({ windowMs: 60_000, max: 1, enabledInTest: true }),
  };
});

import { app } from '../../app';
import { pool } from '../../db/pool';
import { mockMember } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [{ sent: '0', led: '0' }] });
});

describe('rate limiting on the admin notification routes', () => {
  it.each(['/api/manage/settings', '/api/manage/notifications/stats'])('%s answers 429 past the limit', async (path) => {
    mockMember({ id: `admin-${path}`, role: 'admin' });
    expect((await request(app).get(path)).status).toBe(200);
    const blocked = await request(app).get(path);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Too many requests, please try again later' });
  });
});
