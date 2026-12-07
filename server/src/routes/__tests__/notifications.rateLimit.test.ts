import request from 'supertest';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
// The real notificationsLimiter is skipped under NODE_ENV=test; swap in one that counts, with a budget of 1
jest.mock('../../middleware/rateLimit', () => {
  const actual = jest.requireActual('../../middleware/rateLimit');
  return {
    ...actual,
    notificationsLimiter: actual.createRateLimiter({ windowMs: 60_000, max: 1, enabledInTest: true }),
  };
});

import { app } from '../../app';
import { pool } from '../../db/pool';
import { mockMember } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const NID = '00000000-0000-4000-8000-000000000001';

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('rate limiting on my notification routes', () => {
  it.each([
    ['GET', '/api/notifications/preferences'],
    ['PATCH', '/api/notifications/preferences'],
    ['POST', `/api/notifications/${NID}/opened`],
    ['POST', `/api/notifications/${NID}/snooze`],
  ])('%s %s answers 429 past the limit', async (method, path) => {
    mockMember({ id: `member-${method}-${path}` });
    const send = () => {
      const r = request(app);
      if (method === 'GET') return r.get(path);
      if (method === 'PATCH') return r.patch(path).send({ daily_cap: 2 });
      return r.post(path);
    };
    expect((await send()).status).not.toBe(429);
    const blocked = await send();
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Too many requests, please try again later' });
  });
});
