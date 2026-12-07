import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../../services/notifications/dispatcher', () => ({
  ...jest.requireActual('../../services/notifications/dispatcher'),
  deliver: jest.fn(),
}));

import { pool } from '../../db/pool';
import { deliver } from '../../services/notifications/dispatcher';
import { mockMember, mockNoProfile, mockSignedOut, ME_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const mockDeliver = deliver as jest.Mock;

const NID = '77777777-7777-4777-8777-777777777777';

type Route = [RegExp, unknown | (() => unknown)];
/** Answers each query by matching its SQL; anything unmatched gets no rows. */
function routeQueries(...routes: Route[]): void {
  mockQuery.mockImplementation(async (sql: string) => {
    for (const [pattern, result] of routes) {
      if (pattern.test(sql)) return typeof result === 'function' ? (result as () => unknown)() : result;
    }
    return { rows: [] };
  });
}
const calls = (pattern: RegExp) => mockQuery.mock.calls.filter((c) => pattern.test(String(c[0])));

const storedRow = {
  push_reminders_enabled: true,
  reminder_hour: 20,
  smart_timing: true,
  usual_log_hour: 19,
  timezone: 'Europe/London',
  quiet_start: 22,
  quiet_end: 7,
  daily_cap: 2,
  notification_channels: { recap: { push: true } },
};

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
  mockDeliver.mockReset();
  mockMember();
});

describe('authentication', () => {
  const endpoints: Array<[string, string]> = [
    ['get', '/api/notifications/preferences'],
    ['patch', '/api/notifications/preferences'],
    ['post', `/api/notifications/${NID}/opened`],
    ['post', `/api/notifications/${NID}/snooze`],
    ['post', '/api/notifications/test'],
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
});

describe('GET /api/notifications/preferences', () => {
  it('returns my settings with the effective channels, group included', async () => {
    routeQueries([/FROM users WHERE id = \$1/, { rows: [storedRow] }]);
    const res = await request(app).get('/api/notifications/preferences');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      push_reminders_enabled: true,
      reminder_hour: 20,
      smart_timing: true,
      usual_log_hour: 19,
      timezone: 'Europe/London',
      quiet_start: 22,
      quiet_end: 7,
      daily_cap: 2,
    });
    expect(res.body.channels.recap).toEqual({ push: true, email: true }); // override over the default
    expect(res.body.channels.pace).toEqual({ push: true, email: false });
    expect(res.body.channels.group).toEqual({ push: true, email: false });
    expect(Object.keys(res.body.channels)).toHaveLength(8);
    expect(res.body).not.toHaveProperty('notification_channels');
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID]);
  });

  it('falls back to the group clock while I have no time zone', async () => {
    routeQueries([/FROM users WHERE id = \$1/, { rows: [{ ...storedRow, timezone: null, notification_channels: {} }] }]);
    const res = await request(app).get('/api/notifications/preferences');
    expect(typeof res.body.timezone).toBe('string');
    expect(res.body.timezone.length).toBeGreaterThan(0);
  });
});

describe('PATCH /api/notifications/preferences', () => {
  const stored = () => [/SELECT notification_channels FROM users/, { rows: [{ notification_channels: { pace: { email: true } } }] }] as Route;
  const reread = [/FROM users WHERE id = \$1/, { rows: [storedRow] }] as Route;
  const updated = [/UPDATE users SET/, { rows: [{ id: ME_ID }] }] as Route;

  it('updates plain columns and answers with the same shape as GET', async () => {
    routeQueries(updated, reread);
    const res = await request(app)
      .patch('/api/notifications/preferences')
      .send({ quiet_start: 23, quiet_end: 6, daily_cap: 3, smart_timing: false, timezone: 'Asia/Tokyo' });
    expect(res.status).toBe(200);
    expect(res.body.channels).toBeDefined();
    const [sql, values] = calls(/UPDATE users SET/)[0];
    expect(sql).toContain('smart_timing = $1, timezone = $2, quiet_start = $3, quiet_end = $4, daily_cap = $5');
    expect(sql).toContain('WHERE id = $6');
    expect(values).toEqual([false, 'Asia/Tokyo', 23, 6, 3, ME_ID]);
  });

  it('merges channels into the stored overrides instead of replacing them', async () => {
    routeQueries(stored(), updated, reread);
    const res = await request(app)
      .patch('/api/notifications/preferences')
      .send({ channels: { pace: { push: false }, recap: { push: true } } });
    expect(res.status).toBe(200);
    const [sql, values] = calls(/UPDATE users SET/)[0];
    expect(sql).toContain('notification_channels = $1::jsonb');
    expect(JSON.parse(values[0])).toEqual({
      pace: { email: true, push: false }, // the stored email override survives
      recap: { push: true },
    });
  });

  it('rejects a time zone the runtime does not know', async () => {
    const res = await request(app).patch('/api/notifications/preferences').send({ timezone: 'Mars/Olympus' });
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each([
    [{ daily_cap: 0 }],
    [{ daily_cap: 4 }],
    [{ quiet_start: 24 }],
    [{ quiet_end: -1 }],
    [{ reminder_hour: 1.5 }],
    [{ channels: { group: { push: false } } }], // group events cannot be turned off
    [{ channels: { pace: { sms: true } } }],
    [{ channels: { nonsense: { push: true } } }],
    [{}],
  ])('rejects %j', async (body) => {
    const res = await request(app).patch('/api/notifications/preferences').send(body);
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('only ever writes my own row', async () => {
    routeQueries(updated, reread);
    await request(app).patch('/api/notifications/preferences').send({ daily_cap: 1, id: TEAMMATE_ID, user_id: TEAMMATE_ID }).expect(400);
    await request(app).patch('/api/notifications/preferences').send({ daily_cap: 1 }).expect(200);
    expect(calls(/UPDATE users SET/)[0][1].at(-1)).toBe(ME_ID);
  });
});

describe('POST /api/notifications/:nid/opened', () => {
  it('sets opened_at once, on my own row only, and answers 204', async () => {
    routeQueries([/UPDATE notification_log SET opened_at = COALESCE/, { rows: [{ id: NID }] }]);
    const res = await request(app).post(`/api/notifications/${NID}/opened`);
    expect(res.status).toBe(204);
    const [sql, values] = mockQuery.mock.calls[0];
    expect(sql).toContain('COALESCE(opened_at, NOW())');
    expect(values).toEqual([NID, ME_ID]);
  });

  it('answers 404 for someone else’s row or one that does not exist', async () => {
    expect((await request(app).post(`/api/notifications/${NID}/opened`)).status).toBe(404);
  });

  it('answers 404 for an id that is not a uuid, without querying', async () => {
    expect((await request(app).post('/api/notifications/nope/opened')).status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('POST /api/notifications/:nid/snooze', () => {
  const original = {
    notification_type: 'pace_checkin',
    category: 'pace',
    goal_id: null,
    sent_for: '2026-12-06',
    dedupe_key: 'pace_checkin:2026-12-06',
    payload: { title: 'T', body: 'B', url: '/x' },
    channel: 'push',
    timezone: 'UTC',
  };
  const found = (over: Record<string, unknown> = {}) =>
    [/FROM notification_log n JOIN users u/, { rows: [{ ...original, ...over }] }] as Route;
  const inserted = [/INSERT INTO notification_log/, { rows: [{ id: 'n2' }] }] as Route;

  it('queues a copy an hour from now by default, under its own dedupe key', async () => {
    routeQueries(found(), inserted);
    const before = Date.now();
    const res = await request(app).post(`/api/notifications/${NID}/snooze`);
    expect(res.status).toBe(202);
    const deliverAfter = new Date(res.body.deliver_after).getTime();
    expect(deliverAfter).toBeGreaterThanOrEqual(before + 60 * 60 * 1000);
    expect(deliverAfter).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000);

    const [sql, values] = calls(/INSERT INTO notification_log/)[0];
    expect(sql).toContain("'queued'");
    expect(sql).toContain('DO UPDATE SET deliver_after');
    expect(values[0]).toBe(ME_ID);
    expect(values[1]).toBe('pace_checkin');
    expect(values[5]).toBe('pace_checkin:2026-12-06:snooze');
    expect(JSON.parse(values[7])).toEqual(original.payload);
    expect(calls(/FROM notification_log n JOIN users u/)[0][1]).toEqual([NID, ME_ID]);
  });

  it('queues for the next time my own clock reads the hour', async () => {
    routeQueries(found({ timezone: 'Asia/Tokyo' }), inserted);
    const res = await request(app).post(`/api/notifications/${NID}/snooze`).send({ hour: 21 });
    expect(res.status).toBe(202);
    const at = new Date(res.body.deliver_after);
    // 21:00 in Tokyo (UTC+9) is 12:00 UTC, within the next day
    expect(at.getUTCHours()).toBe(12);
    expect(at.getUTCMinutes()).toBe(0);
    expect(at.getTime()).toBeGreaterThan(Date.now());
    expect(at.getTime() - Date.now()).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
  });

  it('rejects an hour outside 0-23', async () => {
    expect((await request(app).post(`/api/notifications/${NID}/snooze`).send({ hour: 24 })).status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers 404 for a row that is not mine, and for a bad id', async () => {
    expect((await request(app).post(`/api/notifications/${NID}/snooze`)).status).toBe(404);
    expect((await request(app).post('/api/notifications/nope/snooze')).status).toBe(404);
  });

  it('answers 409 for a row with no push payload (an email, or one from before the payload was stored)', async () => {
    routeQueries(found({ payload: null }));
    expect((await request(app).post(`/api/notifications/${NID}/snooze`)).status).toBe(409);
    routeQueries(found({ channel: 'email' }));
    expect((await request(app).post(`/api/notifications/${NID}/snooze`)).status).toBe(409);
    expect(calls(/INSERT INTO notification_log/)).toHaveLength(0);
  });

  it('answers 409 when the earlier snooze has already gone out', async () => {
    routeQueries(found(), [/INSERT INTO notification_log/, { rows: [] }]);
    expect((await request(app).post(`/api/notifications/${NID}/snooze`)).status).toBe(409);
  });
});

describe('POST /api/notifications/test', () => {
  it('delivers a test message to me and answers its outcome', async () => {
    routeQueries([/SELECT timezone FROM users/, { rows: [{ timezone: 'UTC' }] }]);
    mockDeliver.mockResolvedValue({ outcome: 'no_target' });
    const res = await request(app).post('/api/notifications/test');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ outcome: 'no_target' });
    expect(mockDeliver).toHaveBeenCalledTimes(1);
    const [userId, msg] = mockDeliver.mock.calls[0];
    expect(userId).toBe(ME_ID);
    expect(msg).toMatchObject({ kind: 'test', channel: 'push', url: '/' });
    expect(msg.dedupeKey).toMatch(/^test:[0-9a-f-]{36}$/);
    expect(msg.sentFor).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('gives each press its own dedupe key', async () => {
    mockDeliver.mockResolvedValue({ outcome: 'sent' });
    await request(app).post('/api/notifications/test');
    await request(app).post('/api/notifications/test');
    expect(mockDeliver.mock.calls[0][1].dedupeKey).not.toBe(mockDeliver.mock.calls[1][1].dedupeKey);
  });
});
