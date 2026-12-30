import request from 'supertest';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
// The real goalWriteLimiter is skipped under NODE_ENV=test; swap in one that counts, with a budget of 1
jest.mock('../../middleware/rateLimit', () => {
  const actual = jest.requireActual('../../middleware/rateLimit');
  return {
    ...actual,
    goalReadLimiter: actual.createRateLimiter({ windowMs: 60_000, max: 1, enabledInTest: true }),
    goalWriteLimiter: actual.createRateLimiter({ windowMs: 60_000, max: 1, enabledInTest: true }),
  };
});

import { app } from '../../app';
import { pool } from '../../db/pool';
import { mockMember } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const GOAL = '123e4567-e89b-12d3-a456-426614174000';

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('rate limiting on writing goals', () => {
  it('answers 429 past the limit, one budget for every write, per member', async () => {
    mockMember({ id: 'member-a' });
    expect((await request(app).put(`/api/goals/${GOAL}`).send({ title: 'x' })).status).not.toBe(429);
    const blocked = await request(app).post('/api/goals').send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Too many requests, please try again later' });
    expect((await request(app).delete(`/api/goals/${GOAL}`)).status).toBe(429);
    expect((await request(app).get('/api/goals')).status).not.toBe(429);

    mockMember({ id: 'member-b' });
    expect((await request(app).post('/api/goals').send({})).status).not.toBe(429);
  });

  it('limits the reads behind setting a goal on their own', async () => {
    mockMember({ id: 'member-c' });
    const read = () => request(app).get(`/api/goals/recent-pace?category_id=${GOAL}`);
    expect((await read()).status).not.toBe(429);
    expect((await read()).status).toBe(429);
    expect((await request(app).get('/api/seasons')).status).toBe(429);
    expect((await request(app).get('/api/big-goals')).status).toBe(429);
  });
});
