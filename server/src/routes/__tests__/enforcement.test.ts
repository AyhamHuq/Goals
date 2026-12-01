import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { mockSignedOut, mockNoProfile } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

const UUID = '123e4567-e89b-12d3-a456-426614174000';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

// Every route that needs a signed-in member. The handlers must never run (and never query)
// without one, whatever the body or query says.
const PROTECTED: Array<[Method, string]> = [
  ['get', '/api/users'],
  ['patch', `/api/users/${UUID}/touch`],
  ['patch', `/api/users/${UUID}/preferences`],
  ['get', '/api/categories'],
  ['post', '/api/categories'],
  ['get', '/api/goals?period_key=2026-04'],
  ['post', '/api/goals'],
  ['post', '/api/goals/copy-from-previous'],
  ['put', `/api/goals/${UUID}`],
  ['delete', `/api/goals/${UUID}`],
  ['get', `/api/progress?goal_id=${UUID}`],
  ['post', '/api/progress'],
  ['put', `/api/progress/${UUID}`],
  ['delete', `/api/progress/${UUID}`],
  ['get', '/api/dashboard/personal?period_key=2026-04'],
  ['get', '/api/dashboard/group?period_key=2026-04'],
  ['get', '/api/history'],
  ['get', '/api/history/2026-04'],
  ['post', '/api/daily-completions'],
  ['delete', '/api/daily-completions?completed_date=2026-04-01'],
  ['get', '/api/daily-completions?from=2026-04-01&to=2026-04-30'],
  ['get', `/api/likes/goal/${UUID}`],
  ['post', '/api/likes'],
  ['delete', '/api/likes'],
  ['post', '/api/push/subscribe'],
  ['delete', '/api/push/unsubscribe'],
];

beforeEach(() => {
  mockQuery.mockReset();
});

describe.each(PROTECTED)('%s %s', (method, path) => {
  it('answers 401 without a session', async () => {
    mockSignedOut();
    const res = await request(app)[method](path).send({});
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers 403 no_profile for a login without a profile', async () => {
    mockNoProfile();
    const res = await request(app)[method](path).send({});
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'no_profile' });
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('routes that stay open', () => {
  beforeEach(() => {
    mockSignedOut();
  });

  it('GET /health needs no session', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
  });

  it('GET /api/me answers 200 with nulls', async () => {
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ authUser: null, member: null, pendingRequest: null });
  });

  it('GET /api/auth-config needs no session', async () => {
    const res = await request(app).get('/api/auth-config');
    expect(res.status).toBe(200);
  });

  it('GET /api/push/vapid-public-key needs no session', async () => {
    const res = await request(app).get('/api/push/vapid-public-key');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('publicKey');
  });

  it('POST /api/claims/:token needs a session, but not a profile', async () => {
    const res = await request(app).post('/api/claims/sometoken');
    expect(res.status).toBe(401); // from the claims route itself ("Sign in to claim")
    expect(res.body.error).toMatch(/sign in/i);
  });

  it('/api/manage (the admin panel) needs a session like everything else', async () => {
    const res = await request(app).get('/api/manage/members');
    expect(res.status).toBe(401);
  });

  it('the old PIN-gated /api/admin site is gone', async () => {
    const res = await request(app).get('/api/admin/check');
    expect(res.status).toBe(404);
  });
});
