import request from 'supertest';
import { app } from '../../app';
import { config } from '../../config';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
import { pool } from '../../db/pool';
const mockQuery = pool.query as jest.Mock;
jest.mock('../../auth/currentMember', () => ({
  getCurrentMember: jest.fn(),
}));

import { getCurrentMember } from '../../auth/currentMember';
const mockGetCurrentMember = getCurrentMember as jest.Mock;

const authUser = { id: 'auth-1', email: 'a@example.com', name: 'Alice' };
const member = {
  id: '123e4567-e89b-12d3-a456-426614174000',
  group_id: '223e4567-e89b-12d3-a456-426614174000',
  display_name: 'Alice',
  role: 'member',
  auth_user_id: 'auth-1',
};

beforeEach(() => {
  mockGetCurrentMember.mockReset();
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('GET /api/me', () => {
  it('returns 200 with nulls when signed out', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser: null, member: null });
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ authUser: null, member: null, pendingRequest: null });
  });

  it('returns the auth user, null member and no pending request when signed in without a profile', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ authUser, member: null, pendingRequest: null });
    expect(mockQuery.mock.calls[0][1]).toEqual([authUser.id]);
  });

  it('includes the join request a profile-less login is waiting on', async () => {
    const pending = { id: 'r1', group_name: 'The Smiths', created_at: '2026-01-01T00:00:00.000Z' };
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    mockQuery.mockResolvedValueOnce({ rows: [pending] });
    const res = await request(app).get('/api/me');
    expect(res.body.pendingRequest).toEqual(pending);
  });

  it('does not look for a pending request when signed out or when a profile exists', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser: null, member: null });
    await request(app).get('/api/me');
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member });
    const res = await request(app).get('/api/me');
    expect(res.body.pendingRequest).toBeNull();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns the auth user and linked profile', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member });
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(200);
    expect(res.body.authUser).toEqual(authUser);
    expect(res.body.member.id).toBe(member.id);
    expect(res.body.member.role).toBe('member');
  });

  it('only exposes id, email and name of the auth user', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({
      authUser: { ...authUser, emailVerified: true, image: null },
      member: null,
    });
    const res = await request(app).get('/api/me');
    expect(res.body.authUser).toEqual(authUser);
  });
});

describe('GET /api/auth-config', () => {
  const original = {
    id: config.googleClientId,
    secret: config.googleClientSecret,
    quickLogin: config.quickLogin,
    emailEnabled: config.emailEnabled,
  };
  beforeEach(() => {
    config.quickLogin = false;
    config.emailEnabled = false;
    mockQuery.mockReset();
  });
  afterEach(() => {
    config.emailEnabled = original.emailEnabled;
    config.googleClientId = original.id;
    config.googleClientSecret = original.secret;
    config.quickLogin = original.quickLogin;
  });

  it('reports google disabled when no credentials are configured', async () => {
    config.googleClientId = '';
    config.googleClientSecret = '';
    const res = await request(app).get('/api/auth-config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ google: false, quickLogin: false, passwordReset: false });
  });

  it('reports google disabled when only one credential is set', async () => {
    config.googleClientId = 'id';
    config.googleClientSecret = '';
    const res = await request(app).get('/api/auth-config');
    expect(res.body).toEqual({ google: false, quickLogin: false, passwordReset: false });
  });

  it('reports google enabled when both credentials are set', async () => {
    config.googleClientId = 'id';
    config.googleClientSecret = 'secret';
    const res = await request(app).get('/api/auth-config');
    expect(res.body).toEqual({ google: true, quickLogin: false, passwordReset: false });
  });

  it('reports passwordReset when email is configured', async () => {
    config.emailEnabled = true;
    const res = await request(app).get('/api/auth-config');
    expect(res.body.passwordReset).toBe(true);
  });

  it('reports passwordReset alongside the demo accounts when quickLogin is on', async () => {
    config.quickLogin = true;
    config.emailEnabled = true;
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get('/api/auth-config');
    expect(res.body.passwordReset).toBe(true);
  });

  it('works without a session and never touches the database when quickLogin is off', async () => {
    const res = await request(app).get('/api/auth-config');
    expect(res.status).toBe(200);
    expect(res.body.demoAccounts).toBeUndefined();
    expect(res.body.demoPassword).toBeUndefined();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('lists the demo accounts and password when quickLogin is on', async () => {
    config.quickLogin = true;
    const accounts = [
      { display_name: 'Alex', email: 'alex@demo.local', avatar_color: '#1976d2' },
      { display_name: 'Jordan', email: 'jordan@demo.local', avatar_color: '#388e3c' },
    ];
    mockQuery.mockResolvedValueOnce({ rows: accounts });
    const res = await request(app).get('/api/auth-config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      google: false,
      quickLogin: true,
      passwordReset: false,
      demoAccounts: accounts,
      demoPassword: config.demoPassword,
    });
    expect(mockQuery.mock.calls[0][1]).toEqual(['%@demo.local']);
  });
});
