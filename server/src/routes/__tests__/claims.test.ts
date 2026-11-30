import crypto from 'crypto';
import request from 'supertest';
import { app } from '../../app';
import { config } from '../../config';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({
  getCurrentMember: jest.fn(),
}));

import { pool } from '../../db/pool';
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

describe('POST /api/admin/claims', () => {
  const originalPin = config.adminPin;
  const originalUrl = config.betterAuthUrl;
  let cookie: string;

  beforeAll(async () => {
    config.adminPin = 'test-pin';
    const res = await request(app).post('/api/admin/auth').send({ pin: 'test-pin' });
    cookie = (res.headers['set-cookie'] as unknown as string[])[0];
  });
  afterAll(() => {
    config.adminPin = originalPin;
    config.betterAuthUrl = originalUrl;
  });
  beforeEach(() => {
    config.betterAuthUrl = 'https://goals.example.com';
  });

  it('returns 401 without the admin cookie', async () => {
    const res = await request(app).post('/api/admin/claims').send({ user_id: USER_ID });
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 400 for a missing or malformed user_id', async () => {
    const missing = await request(app).post('/api/admin/claims').set('Cookie', cookie).send({});
    const bad = await request(app)
      .post('/api/admin/claims')
      .set('Cookie', cookie)
      .send({ user_id: 'nope' });
    expect(missing.status).toBe(400);
    expect(bad.status).toBe(400);
  });

  it('returns 404 when the profile does not exist', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .post('/api/admin/claims')
      .set('Cookie', cookie)
      .send({ user_id: USER_ID });
    expect(res.status).toBe(404);
  });

  it('stores only the token hash and returns a claim url', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: USER_ID }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .post('/api/admin/claims')
      .set('Cookie', cookie)
      .send({ user_id: USER_ID });
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/^https:\/\/goals\.example\.com\/claim\/[A-Za-z0-9_-]{43}$/);

    const token = res.body.url.split('/claim/')[1];
    const [sql, params] = mockQuery.mock.calls[1];
    expect(sql).toMatch(/INSERT INTO profile_claims/);
    expect(params[0]).toBe(USER_ID);
    expect(params[1]).toBe(crypto.createHash('sha256').update(token).digest('hex'));
    expect(params).not.toContain(token);
    const expiresInMs = new Date(params[2]).getTime() - Date.now();
    expect(expiresInMs).toBeGreaterThan(13 * 24 * 3600 * 1000);
    expect(expiresInMs).toBeLessThanOrEqual(14 * 24 * 3600 * 1000);
  });

  it('falls back to the request origin when BETTER_AUTH_URL is unset', async () => {
    config.betterAuthUrl = '';
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: USER_ID }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .post('/api/admin/claims')
      .set('Cookie', cookie)
      .set('Host', 'localhost:5173')
      .send({ user_id: USER_ID });
    expect(res.body.url).toMatch(/^http:\/\/localhost:5173\/claim\//);
  });
});
