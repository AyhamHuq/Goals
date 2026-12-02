import crypto from 'crypto';
import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({
  getCurrentMember: jest.fn(),
}));

import { pool } from '../../db/pool';
import { config } from '../../config';
import { getCurrentMember } from '../../auth/currentMember';
const mockQuery = pool.query as jest.Mock;
const mockGetCurrentMember = getCurrentMember as jest.Mock;

const USER_ID = '123e4567-e89b-12d3-a456-426614174000';
const OTHER_USER_ID = '323e4567-e89b-12d3-a456-426614174000';
const authUser = { id: 'auth-1', email: 'a@example.com', name: 'Alice' };
const TOKEN = 'abc123_-token';
const TOKEN_HASH = crypto.createHash('sha256').update(TOKEN).digest('hex');

const future = () => new Date(Date.now() + 60_000).toISOString();
const past = () => new Date(Date.now() - 60_000).toISOString();

beforeEach(() => {
  mockQuery.mockReset();
  mockGetCurrentMember.mockReset();
});

describe('POST /api/claims/:token', () => {
  it('returns 401 when signed out', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser: null, member: null });
    const res = await request(app).post(`/api/claims/${TOKEN}`);
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown token', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post(`/api/claims/${TOKEN}`);
    expect(res.status).toBe(404);
  });

  it('looks the token up by its sha256 hash, never the raw token', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app).post(`/api/claims/${TOKEN}`);
    expect(mockQuery.mock.calls[0][1]).toEqual([TOKEN_HASH]);
  });

  it('returns 410 for an expired token', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery.mockResolvedValueOnce({
      rows: [{ user_id: USER_ID, expires_at: past(), used_at: null }],
    });
    const res = await request(app).post(`/api/claims/${TOKEN}`);
    expect(res.status).toBe(410);
  });

  it('returns 410 for an already used token', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery.mockResolvedValueOnce({
      rows: [{ user_id: USER_ID, expires_at: future(), used_at: past() }],
    });
    const res = await request(app).post(`/api/claims/${TOKEN}`);
    expect(res.status).toBe(410);
  });

  it('returns 409 when this login is already linked to a different profile', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_id: USER_ID, expires_at: future(), used_at: null }] })
      .mockResolvedValueOnce({ rows: [{ id: OTHER_USER_ID }] });
    const res = await request(app).post(`/api/claims/${TOKEN}`);
    expect(res.status).toBe(409);
    // the token must not be consumed by a conflicting attempt
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('links the login to the profile and returns it', async () => {
    const member = { id: USER_ID, display_name: 'Alice', auth_user_id: 'auth-1', role: 'member' };
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_id: USER_ID, expires_at: future(), used_at: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [member] });
    const res = await request(app).post(`/api/claims/${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.body.member).toEqual(member);
    const [sql, params] = mockQuery.mock.calls[2];
    expect(sql).toMatch(/used_at/);
    // the login now has a profile: its pending join request is closed in the same statement
    expect(sql).toMatch(/UPDATE group_join_requests SET status = 'cancelled'/);
    expect(sql).toMatch(/auth_user_id = [$]2 AND status = .pending./);
    expect(sql).toMatch(/auth_user_id/);
    expect(params).toEqual([TOKEN_HASH, 'auth-1']);
  });

  it('allows re-claiming the profile this login is already linked to', async () => {
    const member = { id: USER_ID, display_name: 'Alice', auth_user_id: 'auth-1', role: 'member' };
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_id: USER_ID, expires_at: future(), used_at: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [member] });
    const res = await request(app).post(`/api/claims/${TOKEN}`);
    expect(res.status).toBe(200);
    // the conflict check excludes the profile being claimed
    expect(mockQuery.mock.calls[1][1]).toEqual(['auth-1', USER_ID]);
  });

  it('returns 410 when the token is consumed concurrently', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_id: USER_ID, expires_at: future(), used_at: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post(`/api/claims/${TOKEN}`);
    expect(res.status).toBe(410);
  });

  it('returns 409 when a concurrent claim violates the unique login constraint', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_id: USER_ID, expires_at: future(), used_at: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(Object.assign(new Error('duplicate key'), { code: '23505' }));
    const res = await request(app).post(`/api/claims/${TOKEN}`);
    expect(res.status).toBe(409);
  });
});

describe('POST /api/claims/:token rate limit (10 per 15 minutes per login)', () => {
  const realEnv = config.nodeEnv;
  beforeEach(() => {
    config.nodeEnv = 'production'; // the limiter is skipped under NODE_ENV=test
  });
  afterEach(() => {
    config.nodeEnv = realEnv;
  });

  it('answers 429 { error } after 10 attempts, but only for that login', async () => {
    mockGetCurrentMember.mockResolvedValue({ authUser, member: null });
    mockQuery.mockResolvedValue({ rows: [] }); // every token is "not found"
    for (let i = 0; i < 10; i++) {
      expect((await request(app).post(`/api/claims/guess-${i}`)).status).toBe(404);
    }
    const blocked = await request(app).post(`/api/claims/guess-11`);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Too many requests, please try again later' });

    mockGetCurrentMember.mockResolvedValue({ authUser: { ...authUser, id: 'auth-2' }, member: null });
    expect((await request(app).post(`/api/claims/guess-12`)).status).toBe(404);
  });

  it('still asks signed-out callers to sign in before counting them', async () => {
    mockGetCurrentMember.mockResolvedValue({ authUser: null, member: null });
    for (let i = 0; i < 12; i++) {
      expect((await request(app).post(`/api/claims/${TOKEN}`)).status).toBe(401);
    }
  });
});
