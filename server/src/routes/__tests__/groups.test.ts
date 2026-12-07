import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => {
  const query = jest.fn();
  return { pool: { query, connect: jest.fn(async () => ({ query, release: jest.fn() })) } };
});
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../../services/notifications/dispatcher', () => ({
  ...jest.requireActual('../../services/notifications/dispatcher'),
  deliver: jest.fn(),
}));
// Record what the app logs (JSON lines) so a test can assert on a failed background push
const mockLogLines: string[] = [];
jest.mock('../../logger', () => {
  const actual = jest.requireActual('../../logger');
  return {
    ...actual,
    logger: actual.createLogger({
      level: 'trace',
      destination: { write: (line: string) => mockLogLines.push(line) },
    }),
  };
});

import { pool } from '../../db/pool';
import { config } from '../../config';
import { deliver } from '../../services/notifications/dispatcher';
import { mockMember, mockNoProfile, mockSignedOut, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const mockPush = deliver as jest.Mock;

const REQUEST_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_PROFILE_ID = '55555555-5555-4555-8555-555555555555';

type Route = [RegExp, unknown | (() => unknown)];

/** Answers each query by matching its SQL; anything unmatched (BEGIN, COMMIT, ...) gets no rows. */
function routeQueries(...routes: Route[]): void {
  mockQuery.mockImplementation(async (sql: string) => {
    for (const [pattern, result] of routes) {
      if (pattern.test(sql)) {
        const value = typeof result === 'function' ? (result as () => unknown)() : result;
        if (value instanceof Error) throw value;
        return value;
      }
    }
    return { rows: [] };
  });
}

const uniqueViolation = () => Object.assign(new Error('duplicate key'), { code: '23505' });
const calls = (pattern: RegExp) => mockQuery.mock.calls.filter((c) => pattern.test(String(c[0])));

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
  mockPush.mockReset();
  mockPush.mockResolvedValue({ outcome: 'sent' });
});

describe('authentication', () => {
  const endpoints: Array<[string, string, 'member' | 'admin' | 'session']> = [
    ['post', '/api/groups', 'session'],
    ['get', '/api/groups/lookup/ABCD2345', 'session'],
    ['post', '/api/groups/join', 'session'],
    ['delete', '/api/groups/join', 'session'],
    ['get', '/api/groups/current', 'member'],
    ['get', '/api/groups/requests', 'admin'],
    ['post', `/api/groups/requests/${REQUEST_ID}/approve`, 'admin'],
    ['post', `/api/groups/requests/${REQUEST_ID}/reject`, 'admin'],
    ['post', '/api/groups/invite-code/regenerate', 'admin'],
    ['patch', `/api/groups/members/${TEAMMATE_ID}/role`, 'admin'],
  ];

  it.each(endpoints)('%s %s answers 401 when signed out', async (method, url) => {
    mockSignedOut();
    const res = await (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url);
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each(endpoints.filter(([, , level]) => level !== 'session'))(
    '%s %s answers 403 without a profile',
    async (method, url) => {
      mockNoProfile();
      const res = await (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url);
      expect(res.status).toBe(403);
    },
  );

  it.each(endpoints.filter(([, , level]) => level === 'admin'))(
    '%s %s answers 403 for a plain member',
    async (method, url) => {
      mockMember({ role: 'member' });
      const res = await (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url);
      expect(res.status).toBe(403);
      expect(mockQuery).not.toHaveBeenCalled();
    },
  );
});

describe('POST /api/groups', () => {
  const group = { id: 'g1', name: 'The Smiths', invite_code: 'ABCD2345' };
  const member = { id: 'm1', group_id: 'g1', display_name: 'Sam', role: 'admin' };

  it('creates the group with me as admin', async () => {
    mockNoProfile();
    routeQueries([/INSERT INTO groups/, { rows: [group] }], [/INSERT INTO users/, { rows: [member] }], [/INSERT INTO categories/, { rows: [{ id: 'cat-1' }] }]);
    const res = await request(app).post('/api/groups').send({ name: ' The Smiths ', display_name: 'Sam' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ group, member });
    expect(calls(/INSERT INTO groups/)[0][1][0]).toBe('The Smiths');
    expect(calls(/INSERT INTO users/)[0][1][4]).toBe('auth-new'); // the login, from the session
  });

  it('answers 409 when I already have a profile', async () => {
    mockMember();
    const res = await request(app).post('/api/groups').send({ name: 'Another', display_name: 'Me' });
    expect(res.status).toBe(409);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers 409 when a concurrent request already gave this login a profile', async () => {
    mockNoProfile();
    routeQueries(
      [/INSERT INTO groups/, { rows: [group] }],
      [/INSERT INTO users/, () => uniqueViolation()],
    );
    const res = await request(app).post('/api/groups').send({ name: 'X', display_name: 'Y' });
    expect(res.status).toBe(409);
  });

  it.each([
    [{}],
    [{ name: 'Only a name' }],
    [{ name: '   ', display_name: 'Sam' }],
    [{ name: 'x'.repeat(101), display_name: 'Sam' }],
  ])('answers 400 for an invalid body %j', async (body) => {
    mockNoProfile();
    const res = await request(app).post('/api/groups').send(body);
    expect(res.status).toBe(400);
  });
});

describe('GET /api/groups/lookup/:code', () => {
  it('returns the group name and member count to a profile-less login', async () => {
    mockNoProfile();
    mockQuery.mockResolvedValueOnce({ rows: [{ name: 'The Smiths', member_count: 4 }] });
    const res = await request(app).get('/api/groups/lookup/abcd2345');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: 'The Smiths', member_count: 4 });
    expect(mockQuery.mock.calls[0][1]).toEqual(['ABCD2345']);
  });

  it('answers 404 for an unknown code', async () => {
    mockNoProfile();
    const res = await request(app).get('/api/groups/lookup/NOPE');
    expect(res.status).toBe(404);
  });
});

describe('POST /api/groups/join', () => {
  const body = { code: 'abcd2345', display_name: 'Sam' };

  function groupWithAdmins(adminIds: string[]) {
    routeQueries(
      [/FROM groups WHERE invite_code/, { rows: [{ id: 'g1', name: 'The Smiths' }] }],
      [/INSERT INTO group_join_requests/, { rows: [{ id: 'r1', group_id: 'g1', display_name: 'Sam', status: 'pending' }] }],
      [/role = 'admin'/, { rows: adminIds.map((id) => ({ id })) }],
    );
  }

  it('creates a pending request and notifies every admin of the group', async () => {
    mockNoProfile();
    groupWithAdmins(['a1', 'a2']);
    const res = await request(app).post('/api/groups/join').send(body);
    expect(res.status).toBe(201);
    expect(res.body.group_name).toBe('The Smiths');
    expect(res.body.request.status).toBe('pending');

    expect(mockPush).toHaveBeenCalledTimes(2);
    for (const adminId of ['a1', 'a2']) {
      expect(mockPush).toHaveBeenCalledWith(
        adminId,
        expect.objectContaining({
          kind: 'join_request',
          channel: 'push',
          dedupeKey: 'join_request:r1',
          title: 'New join request',
          body: 'Sam would like to join The Smiths.',
          url: '/members',
        }),
      );
    }
  });

  it('does not fail the request when a push notification fails', async () => {
    mockNoProfile();
    groupWithAdmins(['a1']);
    mockPush.mockRejectedValue(new Error('push service down'));
    const res = await request(app).post('/api/groups/join').send(body);
    expect(res.status).toBe(201);
    await new Promise((resolve) => setImmediate(resolve));
    const logged = mockLogLines.map((line) => JSON.parse(line));
    expect(logged).toContainEqual(
      expect.objectContaining({ level: 'error', msg: 'join request notification failed', userId: 'a1' }),
    );
  });

  it('answers 404 for an unknown code and sends nothing', async () => {
    mockNoProfile();
    const res = await request(app).post('/api/groups/join').send(body);
    expect(res.status).toBe(404);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('answers 409 when I already have a profile', async () => {
    mockMember();
    const res = await request(app).post('/api/groups/join').send(body);
    expect(res.status).toBe(409);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers 409 when I already have a pending request, without notifying again', async () => {
    mockNoProfile();
    routeQueries(
      [/FROM groups WHERE invite_code/, { rows: [{ id: 'g1', name: 'The Smiths' }] }],
      [/INSERT INTO group_join_requests/, () => uniqueViolation()],
    );
    const res = await request(app).post('/api/groups/join').send(body);
    expect(res.status).toBe(409);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('answers 400 without a code or display name', async () => {
    mockNoProfile();
    expect((await request(app).post('/api/groups/join').send({ code: 'ABCD2345' })).status).toBe(400);
    expect((await request(app).post('/api/groups/join').send({ display_name: 'Sam' })).status).toBe(400);
  });
});

describe('DELETE /api/groups/join', () => {
  it('cancels my pending request', async () => {
    mockNoProfile();
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'r1' }] });
    const res = await request(app).delete('/api/groups/join');
    expect(res.status).toBe(204);
    expect(mockQuery.mock.calls[0][1]).toEqual(['auth-new']);
  });

  it('answers 404 when there is nothing to cancel', async () => {
    mockNoProfile();
    const res = await request(app).delete('/api/groups/join');
    expect(res.status).toBe(404);
  });
});

describe('GET /api/groups/current', () => {
  const members = [
    { id: ME_ID, display_name: 'Me', avatar_color: '#1976d2', role: 'admin', claimed: true },
    { id: TEAMMATE_ID, display_name: 'Alex', avatar_color: '#388e3c', role: 'member', claimed: false },
  ];
  const group = { id: MY_GROUP_ID, name: 'The Smiths', invite_code: 'ABCD2345' };

  it('shows an admin the members and the invite code', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/FROM groups WHERE id/, { rows: [group] }], [/FROM users WHERE group_id/, { rows: members }]);
    const res = await request(app).get('/api/groups/current');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: MY_GROUP_ID,
      name: 'The Smiths',
      members,
      closeout_reminder_enabled: false,
      invite_code: 'ABCD2345',
    });
    expect(mockQuery.mock.calls[0][1]).toEqual([MY_GROUP_ID]);
  });

  it('keeps the invite code from plain members', async () => {
    mockMember({ role: 'member' });
    routeQueries([/FROM groups WHERE id/, { rows: [group] }], [/FROM users WHERE group_id/, { rows: members }]);
    const res = await request(app).get('/api/groups/current');
    expect(res.status).toBe(200);
    expect(res.body.members).toEqual(members);
    expect(res.body).not.toHaveProperty('invite_code');
    expect(JSON.stringify(res.body)).not.toContain('ABCD2345');
  });
});

describe('GET /api/groups/requests', () => {
  it('lists my group requests and unclaimed profiles', async () => {
    mockMember({ role: 'admin' });
    const requests = [{ id: REQUEST_ID, display_name: 'Sam', email: 'sam@example.com', created_at: '2026-01-01T00:00:00.000Z' }];
    const unclaimed = [{ id: OTHER_PROFILE_ID, display_name: 'Old Sam', avatar_color: '#1976d2' }];
    routeQueries([/FROM group_join_requests/, { rows: requests }], [/auth_user_id IS NULL/, { rows: unclaimed }]);
    const res = await request(app).get('/api/groups/requests');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ requests, unclaimed_profiles: unclaimed });
    expect(calls(/FROM group_join_requests/)[0][1]).toEqual([MY_GROUP_ID]);
  });
});

describe('POST /api/groups/requests/:id/approve', () => {
  const pending = { auth_user_id: 'auth-9', display_name: 'Sam', status: 'pending' };
  const approve = (body: object = {}) =>
    request(app).post(`/api/groups/requests/${REQUEST_ID}/approve`).send(body);

  beforeEach(() => mockMember({ role: 'admin' }));

  it('creates a new profile for the requester', async () => {
    const created = { id: 'm9', display_name: 'Sam' };
    routeQueries(
      [/FROM group_join_requests/, { rows: [pending] }],
      [/COUNT\(\*\)/, { rows: [{ count: 1 }] }],
      [/INSERT INTO users/, { rows: [created] }],
    );
    const res = await approve();
    expect(res.status).toBe(200);
    expect(res.body.member).toEqual(created);
    // scoped to the admin's own group, taken from the session
    expect(calls(/FROM group_join_requests/)[0][1]).toEqual([REQUEST_ID, MY_GROUP_ID]);
  });

  it('links the requester to an unclaimed profile of my group when link_user_id is given', async () => {
    const linked = { id: OTHER_PROFILE_ID, display_name: 'Old Sam' };
    routeQueries(
      [/FROM group_join_requests/, { rows: [pending] }],
      [/UPDATE users SET auth_user_id/, { rows: [linked] }],
    );
    const res = await approve({ link_user_id: OTHER_PROFILE_ID });
    expect(res.status).toBe(200);
    expect(res.body.member).toEqual(linked);
    expect(calls(/UPDATE users SET auth_user_id/)[0][1]).toEqual(['auth-9', OTHER_PROFILE_ID, MY_GROUP_ID]);
    expect(calls(/INSERT INTO users/)).toHaveLength(0);
  });

  it('answers 400 when link_user_id is not an unclaimed profile of my group', async () => {
    routeQueries([/FROM group_join_requests/, { rows: [pending] }]); // the UPDATE matches no rows
    const res = await approve({ link_user_id: OTHER_PROFILE_ID });
    expect(res.status).toBe(400);
    expect(calls(/SET status = 'approved'/)).toHaveLength(0);
  });

  it('answers 400 for a malformed link_user_id', async () => {
    const res = await approve({ link_user_id: 'nope' });
    expect(res.status).toBe(400);
  });

  it("answers 404 for another group's request (or an unknown one)", async () => {
    const res = await approve();
    expect(res.status).toBe(404);
  });

  it('answers 404 for a malformed request id', async () => {
    const res = await request(app).post('/api/groups/requests/nope/approve').send({});
    expect(res.status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers 409 when the request is no longer pending', async () => {
    routeQueries([/FROM group_join_requests/, { rows: [{ ...pending, status: 'cancelled' }] }]);
    const res = await approve();
    expect(res.status).toBe(409);
  });

  it('answers 409 when the requester already has a profile', async () => {
    routeQueries(
      [/FROM group_join_requests/, { rows: [pending] }],
      [/SELECT 1 FROM users WHERE auth_user_id/, { rows: [{}] }],
    );
    const res = await approve();
    expect(res.status).toBe(409);
  });
});

describe('POST /api/groups/requests/:id/reject', () => {
  const reject = () => request(app).post(`/api/groups/requests/${REQUEST_ID}/reject`);
  beforeEach(() => mockMember({ role: 'admin' }));

  it('rejects a pending request of my group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: REQUEST_ID }] });
    const res = await reject();
    expect(res.status).toBe(204);
    expect(mockQuery.mock.calls[0][1]).toEqual([REQUEST_ID, MY_GROUP_ID, ME_ID]);
  });

  it("answers 404 for another group's request", async () => {
    expect((await reject()).status).toBe(404);
  });

  it('answers 409 when it was already decided', async () => {
    routeQueries([/SELECT 1 FROM group_join_requests/, { rows: [{}] }]);
    expect((await reject()).status).toBe(409);
  });
});

describe('POST /api/groups/invite-code/regenerate', () => {
  it('returns a new code for my group', async () => {
    mockMember({ role: 'admin' });
    const res = await request(app).post('/api/groups/invite-code/regenerate');
    expect(res.status).toBe(200);
    expect(res.body.invite_code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(mockQuery.mock.calls[0][1]).toEqual([res.body.invite_code, MY_GROUP_ID]);
  });
});

describe('PATCH /api/groups/members/:id/role', () => {
  const patch = (id: string, body: object) => request(app).patch(`/api/groups/members/${id}/role`).send(body);
  const updated = { id: TEAMMATE_ID, display_name: 'Alex', avatar_color: '#388e3c', role: 'admin', claimed: true };

  beforeEach(() => mockMember({ role: 'admin' }));

  it('promotes a member of my group', async () => {
    routeQueries(
      [/SELECT role FROM users/, { rows: [{ role: 'member' }] }],
      [/UPDATE users SET role/, { rows: [updated] }],
    );
    const res = await patch(TEAMMATE_ID, { role: 'admin' });
    expect(res.status).toBe(200);
    expect(res.body.member).toEqual(updated);
    expect(calls(/UPDATE users SET role/)[0][1]).toEqual(['admin', TEAMMATE_ID, MY_GROUP_ID]);
  });

  it('answers 409 when demoting the last admin', async () => {
    routeQueries(
      [/SELECT role FROM users/, { rows: [{ role: 'admin' }] }],
      [/COUNT\(\*\)/, { rows: [{ count: 1 }] }],
    );
    const res = await patch(ME_ID, { role: 'member' });
    expect(res.status).toBe(409);
    expect(calls(/UPDATE users SET role/)).toHaveLength(0);
  });

  it('answers 404 for a profile outside my group', async () => {
    expect((await patch(TEAMMATE_ID, { role: 'admin' })).status).toBe(404);
  });

  it('answers 400 for an unknown role', async () => {
    expect((await patch(TEAMMATE_ID, { role: 'owner' })).status).toBe(400);
    expect((await patch(TEAMMATE_ID, {})).status).toBe(400);
  });
});

describe('invite-code rate limit (lookup and join share 20 per 15 minutes per person)', () => {
  const realEnv = config.nodeEnv;
  beforeEach(() => {
    config.nodeEnv = 'production'; // the limiter is skipped under NODE_ENV=test
  });
  afterEach(() => {
    config.nodeEnv = realEnv;
  });

  it('answers 429 { error } after 20 attempts, but only for that person', async () => {
    mockNoProfile();
    for (let i = 0; i < 20; i++) {
      expect((await request(app).get('/api/groups/lookup/NOPE')).status).toBe(404);
    }
    const blocked = await request(app).post('/api/groups/join').send({ code: 'NOPE', display_name: 'X' });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Too many requests, please try again later' });
    expect((await request(app).get('/api/groups/lookup/NOPE')).status).toBe(429);

    mockMember(); // a different identity has its own budget
    expect((await request(app).get('/api/groups/lookup/NOPE')).status).toBe(404);
  });
});
