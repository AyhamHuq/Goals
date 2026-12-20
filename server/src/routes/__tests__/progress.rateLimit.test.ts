import request from 'supertest';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
// The real progressEditLimiter is skipped under NODE_ENV=test; swap in one that counts, with a budget of 1
jest.mock('../../middleware/rateLimit', () => {
  const actual = jest.requireActual('../../middleware/rateLimit');
  return {
    ...actual,
    progressEditLimiter: actual.createRateLimiter({ windowMs: 60_000, max: 1, enabledInTest: true }),
  };
});

import { app } from '../../app';
import { pool } from '../../db/pool';
import { mockMember } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const ENTRY = '123e4567-e89b-12d3-a456-426614174000';

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('rate limiting on editing an entry', () => {
  it('PUT /api/progress/:id answers 429 past the limit, per member', async () => {
    mockMember({ id: 'member-a' });
    const send = () => request(app).put(`/api/progress/${ENTRY}`).send({ value: 10 });
    expect((await send()).status).not.toBe(429);
    const blocked = await send();
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Too many requests, please try again later' });

    mockMember({ id: 'member-b' });
    expect((await send()).status).not.toBe(429);
  });
});
