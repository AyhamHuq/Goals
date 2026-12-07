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
jest.mock('../../config', () => {
  const actual = jest.requireActual('../../config');
  return {
    ...actual,
    config: { ...actual.config, betterAuthUrl: 'https://goals.example.com', timezone: 'America/New_York' },
  };
});

import { pool } from '../../db/pool';
import { deliver } from '../../services/notifications/dispatcher';
import { mockMember, mockNoProfile, mockSignedOut, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const mockPush = deliver as jest.Mock;

type Route = [RegExp, unknown | (() => unknown)];
function routeQueries(...routes: Route[]): void {
  mockQuery.mockImplementation(async (sql: string) => {
    for (const [pattern, result] of routes) {
      if (pattern.test(sql)) return typeof result === 'function' ? (result as () => unknown)() : result;
    }
    return { rows: [] };
  });
}
const calls = (pattern: RegExp) => mockQuery.mock.calls.filter((c) => pattern.test(String(c[0])));

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
  mockPush.mockReset();
  mockPush.mockResolvedValue({ outcome: 'sent', nid: 'log-1' });
});

describe('authentication and role', () => {
  const endpoints: Array<[string, string]> = [
    ['get', '/api/manage/members'],
    ['post', `/api/manage/members/${TEAMMATE_ID}/claim-link`],
    ['post', `/api/manage/members/${TEAMMATE_ID}/nudge`],
  ];
  const call = (method: string, url: string) =>
    (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url);

  it.each(endpoints)('%s %s answers 401 when signed out', async (method, url) => {
    mockSignedOut();
    expect((await call(method, url)).status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each(endpoints)('%s %s answers 403 without a profile', async (method, url) => {
    mockNoProfile();
    expect((await call(method, url)).status).toBe(403);
  });

  it.each(endpoints)('%s %s answers 403 for a plain member', async (method, url) => {
    mockMember({ role: 'member' });
    const res = await call(method, url);
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('GET /api/manage/members', () => {
  it('lists the admin’s group with sign-in methods and inactivity, never auth ids', async () => {
    mockMember({ role: 'admin' });
    const today = new Date().toISOString().slice(0, 10);
    routeQueries([
      /FROM users u\s+WHERE u\.group_id = \$1/,
      {
        rows: [
          {
            id: ME_ID, display_name: 'Omar', avatar_color: '#2F6B5A', role: 'admin', claimed: true,
            sign_in: ['email'], reminders_on: true, reminder_hour: 20, devices: 1,
            last_logged_on: today, created_at: new Date('2026-01-01'), nudged_today: false,
          },
          {
            id: TEAMMATE_ID, display_name: 'Maryam', avatar_color: '#4A6B2F', role: 'member', claimed: false,
            sign_in: [], reminders_on: true, reminder_hour: 20, devices: 0,
            last_logged_on: null, created_at: new Date('2026-01-01'), nudged_today: false,
          },
        ],
      },
    ]);

    const res = await request(app).get('/api/manage/members');
    expect(res.status).toBe(200);
    expect(res.body.inactive_after_days).toBe(3);
    expect(res.body.members).toHaveLength(2);
    expect(res.body.members[0]).toMatchObject({ display_name: 'Omar', sign_in: ['email'], inactive: false });
    expect(res.body.members[1]).toMatchObject({ display_name: 'Maryam', claimed: false, inactive: true });
    expect(JSON.stringify(res.body)).not.toContain('auth_user_id');
    expect(mockQuery.mock.calls[0][1][0]).toBe(MY_GROUP_ID);
  });
});

describe('POST /api/manage/members/:id/claim-link', () => {
  it('404s for a profile in another group or a bad id', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/SELECT auth_user_id FROM users/, { rows: [] }]);
    expect((await request(app).post(`/api/manage/members/${TEAMMATE_ID}/claim-link`)).status).toBe(404);
    expect((await request(app).post('/api/manage/members/not-a-uuid/claim-link')).status).toBe(404);
    expect(calls(/SELECT auth_user_id FROM users/)[0][1]).toEqual([TEAMMATE_ID, MY_GROUP_ID]);
  });

  it('409s for a profile that is already claimed (a claim would replace its login)', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/SELECT auth_user_id FROM users/, { rows: [{ auth_user_id: 'auth-x' }] }]);
    const res = await request(app).post(`/api/manage/members/${TEAMMATE_ID}/claim-link`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('already_claimed');
    expect(calls(/INSERT INTO profile_claims/)).toHaveLength(0);
  });

  it('expires older links and returns a claim URL on the app origin', async () => {
    mockMember({ role: 'admin' });
    routeQueries(
      [/SELECT auth_user_id FROM users/, { rows: [{ auth_user_id: null }] }],
      [/SELECT expires_at FROM profile_claims/, { rows: [{ expires_at: '2026-12-15T00:00:00.000Z' }] }],
    );
    const res = await request(app).post(`/api/manage/members/${TEAMMATE_ID}/claim-link`);
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/^https:\/\/goals\.example\.com\/claim\/[\w-]+$/);
    expect(res.body.expires_at).toBe('2026-12-15T00:00:00.000Z');
    expect(calls(/UPDATE profile_claims SET expires_at = NOW\(\)/)).toHaveLength(1);
    expect(calls(/INSERT INTO profile_claims/)).toHaveLength(1);
  });
});

describe('POST /api/manage/members/:id/nudge', () => {
  const memberRow = { rows: [{ id: TEAMMATE_ID, devices: 2, admin_name: 'Omar' }] };

  it('400s when nudging yourself', async () => {
    mockMember({ role: 'admin' });
    expect((await request(app).post(`/api/manage/members/${ME_ID}/nudge`)).status).toBe(400);
  });

  it('404s for someone outside the group', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/FROM users u WHERE u\.id = \$1 AND u\.group_id = \$2/, { rows: [] }]);
    expect((await request(app).post(`/api/manage/members/${TEAMMATE_ID}/nudge`)).status).toBe(404);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('409s when the member has no devices', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/FROM users u WHERE u\.id/, { rows: [{ id: TEAMMATE_ID, devices: 0, admin_name: 'Omar' }] }]);
    const res = await request(app).post(`/api/manage/members/${TEAMMATE_ID}/nudge`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('no_devices');
  });

  it('409s when the member was already nudged today', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/FROM users u WHERE u\.id/, memberRow]);
    mockPush.mockResolvedValue({ outcome: 'duplicate' }); // deliver() found the day's key already claimed
    const res = await request(app).post(`/api/manage/members/${TEAMMATE_ID}/nudge`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('already_nudged');
  });

  it('hands the nudge to deliver() as one claim for the member’s day, from this admin', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/FROM users u WHERE u\.id/, memberRow]);
    const res = await request(app).post(`/api/manage/members/${TEAMMATE_ID}/nudge`);
    expect(res.status).toBe(200);
    expect(res.body.devices).toBe(2);
    expect(mockPush).toHaveBeenCalledTimes(1);
    const [userId, msg] = mockPush.mock.calls[0];
    expect(userId).toBe(TEAMMATE_ID);
    expect(msg).toMatchObject({
      kind: 'nudge',
      channel: 'push',
      sentBy: ME_ID,
      title: 'Omar is cheering you on',
      body: 'One small log today is plenty.',
    });
    expect(msg.dedupeKey).toBe(`nudge:${msg.sentFor}`);
    expect(calls(/INSERT INTO notification_log/)).toHaveLength(0); // the claim lives in deliver()
  });

  it('keeps the once-a-day rule on the group clock, whatever zone the member is in', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/FROM users u WHERE u\.id/, { rows: [{ ...memberRow.rows[0], timezone: 'Pacific/Kiritimati' }] }]);
    await request(app).post(`/api/manage/members/${TEAMMATE_ID}/nudge`);
    // The date listMembers' nudged_today compares against: today on the group's clock
    const groupToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
    const msg = mockPush.mock.calls[0][1];
    expect(msg.dedupeKey).toBe(`nudge:${groupToday}`);
    expect(msg.sentFor).toBe(groupToday);
  });

  it('409s no_devices when deliver() has no device or address to reach', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/FROM users u WHERE u\.id/, memberRow]);
    mockPush.mockResolvedValue({ outcome: 'no_target' });
    const res = await request(app).post(`/api/manage/members/${TEAMMATE_ID}/nudge`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('no_devices');
  });

  it.each(['skipped_pref', 'skipped_cap'])('409s not_now when deliver() answers %s', async (outcome) => {
    mockMember({ role: 'admin' });
    routeQueries([/FROM users u WHERE u\.id/, memberRow]);
    mockPush.mockResolvedValue({ outcome });
    const res = await request(app).post(`/api/manage/members/${TEAMMATE_ID}/nudge`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('not_now');
  });

  it('counts a nudge held for quiet hours as sent', async () => {
    mockMember({ role: 'admin' });
    routeQueries([/FROM users u WHERE u\.id/, memberRow]);
    mockPush.mockResolvedValue({ outcome: 'queued', nid: 'log-1' });
    expect((await request(app).post(`/api/manage/members/${TEAMMATE_ID}/nudge`)).status).toBe(200);
  });
});
