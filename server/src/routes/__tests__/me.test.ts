import request from 'supertest';
import { app } from '../../app';
import { config } from '../../config';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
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
});

describe('GET /api/me', () => {
  it('returns 200 with nulls when signed out', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser: null, member: null });
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ authUser: null, member: null });
  });

  it('returns the auth user and null member when signed in without a profile', async () => {
    mockGetCurrentMember.mockResolvedValueOnce({ authUser, member: null });
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ authUser, member: null });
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
  const original = { id: config.googleClientId, secret: config.googleClientSecret };
  afterEach(() => {
    config.googleClientId = original.id;
    config.googleClientSecret = original.secret;
  });

  it('reports google disabled when no credentials are configured', async () => {
    config.googleClientId = '';
    config.googleClientSecret = '';
    const res = await request(app).get('/api/auth-config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ google: false });
  });

  it('reports google disabled when only one credential is set', async () => {
    config.googleClientId = 'id';
    config.googleClientSecret = '';
    const res = await request(app).get('/api/auth-config');
    expect(res.body).toEqual({ google: false });
  });

  it('reports google enabled when both credentials are set', async () => {
    config.googleClientId = 'id';
    config.googleClientSecret = 'secret';
    const res = await request(app).get('/api/auth-config');
    expect(res.body).toEqual({ google: true });
  });
});
