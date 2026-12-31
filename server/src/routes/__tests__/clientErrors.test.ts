import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { config } from '../../config';
import { getCurrentMember } from '../../auth/currentMember';
import { clientErrorLog } from '../clientErrors';
import { registry } from '../../metrics';
import { mockMember, mockSignedOut, ME_ID } from '../../test/auth';

const warn = jest.spyOn(clientErrorLog, 'warn').mockImplementation(() => undefined);

const report = {
  kind: 'error',
  message: 'Cannot read properties of undefined',
  path: '/dashboard',
};

/** The fields object of the Nth warn call. */
const loggedFields = (n = 0) => warn.mock.calls[n][0] as unknown as Record<string, unknown>;

beforeEach(() => {
  warn.mockClear();
  registry.resetMetrics();
  mockSignedOut();
});

type Sample = { value: number; labels: Record<string, string | number>; metricName?: string };
async function samples(name: string): Promise<Sample[]> {
  const metric = (await registry.getMetricsAsJSON()).find((m) => m.name === name);
  return (metric?.values ?? []) as Sample[];
}
const reportsOfKind = async (kind: string) =>
  (await samples('goals_client_errors_total')).find((s) => s.labels.kind === kind)?.value;

describe('goals_client_errors_total', () => {
  it('counts accepted reports by kind', async () => {
    await request(app)
      .post('/api/client-errors')
      .send({ ...report, kind: 'render' });
    await request(app)
      .post('/api/client-errors')
      .send({ ...report, kind: 'api' });
    await request(app)
      .post('/api/client-errors')
      .send({ ...report, kind: 'api', message: 'b' });
    expect(await reportsOfKind('render')).toBe(1);
    expect(await reportsOfKind('api')).toBe(2);
    expect(await reportsOfKind('error')).toBeUndefined();
  });

  it('does not count rejected or rate-limited reports', async () => {
    await request(app)
      .post('/api/client-errors')
      .send({ ...report, kind: 'crash' });
    await request(app)
      .post('/api/client-errors')
      .send({ ...report, extra: 1 });
    expect(await samples('goals_client_errors_total')).toEqual([]);
  });

  it('labels the request metric with the route pattern, not "unmatched"', async () => {
    await request(app).post('/api/client-errors?token=secret').send(report);
    await new Promise((resolve) => setTimeout(resolve, 20)); // the finish event can land late
    const routes = (await samples('http_request_duration_seconds')).map((s) => s.labels.route);
    expect(routes).toContain('/api/client-errors');
    expect(routes).not.toContain('unmatched');
    expect(JSON.stringify(routes)).not.toContain('secret');
  });
});

describe('POST /api/client-errors', () => {
  it('answers 204 and logs a warn line with the report fields', async () => {
    const res = await request(app)
      .post('/api/client-errors')
      .set('User-Agent', 'TestBrowser/1.0')
      .send({
        kind: 'api',
        message: 'Request failed with status code 500',
        stack: 'Error: boom\n    at x',
        path: '/goals',
        requestId: 'trace-me-42',
        status: 500,
        appVersion: '1.2.3',
        componentStack: '\n    at Goals',
      });
    expect(res.status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(loggedFields()).toEqual({
      kind: 'api',
      message: 'Request failed with status code 500',
      stack: 'Error: boom\n    at x',
      path: '/goals',
      requestId: 'trace-me-42',
      status: 500,
      appVersion: '1.2.3',
      componentStack: '\n    at Goals',
      userAgent: 'TestBrowser/1.0',
    });
    expect(warn.mock.calls[0][1]).toBe('client error');
  });

  it('logs through a child logger tagged module client / source client', () => {
    expect(clientErrorLog.bindings()).toMatchObject({ module: 'client', source: 'client' });
  });

  it('accepts the minimal report and omits absent optional fields', async () => {
    const res = await request(app).post('/api/client-errors').send(report);
    expect(res.status).toBe(204);
    const fields = loggedFields();
    expect(fields).toMatchObject(report);
    for (const key of [
      'stack',
      'requestId',
      'status',
      'appVersion',
      'componentStack',
      'practice',
      'memberId',
    ]) {
      expect(fields).not.toHaveProperty(key);
    }
  });

  it('logs which tour chapter a crash in the practice family happened in, and counts it as any other', async () => {
    const res = await request(app)
      .post('/api/client-errors')
      .send({ ...report, kind: 'render', practice: 'big-goals' });
    expect(res.status).toBe(204);
    expect(loggedFields()).toMatchObject({ ...report, kind: 'render', practice: 'big-goals' });
    const counted = await samples('goals_client_errors_total');
    expect(counted.map((s) => s.labels)).toEqual([{ kind: 'render' }]);
  });

  it('accepts every kind', async () => {
    for (const kind of ['render', 'error', 'unhandledrejection', 'api']) {
      expect(
        (
          await request(app)
            .post('/api/client-errors')
            .send({ ...report, kind })
        ).status,
      ).toBe(204);
    }
  });

  it('works without a session', async () => {
    mockSignedOut();
    const res = await request(app).post('/api/client-errors').send(report);
    expect(res.status).toBe(204);
    expect(loggedFields()).not.toHaveProperty('memberId');
  });

  it('tags the line with the member UUID (only) when a profile is signed in', async () => {
    mockMember();
    const res = await request(app).post('/api/client-errors').send(report);
    expect(res.status).toBe(204);
    expect(loggedFields().memberId).toBe(ME_ID);
    expect(JSON.stringify(loggedFields())).not.toContain('me@example.com');
  });

  it('still logs the report anonymously when the session lookup fails', async () => {
    (getCurrentMember as jest.Mock).mockRejectedValue(new Error('db down'));
    const res = await request(app).post('/api/client-errors').send(report);
    expect(res.status).toBe(204);
    expect(loggedFields()).not.toHaveProperty('memberId');
  });

  it('strips the query string and hash from path', async () => {
    const res = await request(app)
      .post('/api/client-errors')
      .send({ ...report, path: '/reset-password?token=secret#frag' });
    expect(res.status).toBe(204);
    expect(loggedFields().path).toBe('/reset-password');
    expect(JSON.stringify(loggedFields())).not.toContain('secret');
  });

  it('replaces a claim token or invite code with a placeholder in every text field', async () => {
    const res = await request(app).post('/api/client-errors').send({
      kind: 'api',
      message: 'POST /api/claims/abc123secret failed with 500',
      path: '/Claim/abc123secret?x=1',
      stack: 'Error: GET /api/groups/lookup/INVITE99 got no response',
      componentStack: '\n    at JoinPage (/join/INVITE99)',
    });
    expect(res.status).toBe(204);
    expect(loggedFields()).toMatchObject({
      message: 'POST /api/claims/:token failed with 500',
      path: '/Claim/:token',
      stack: 'Error: GET /api/groups/lookup/:code got no response',
      componentStack: '\n    at JoinPage (/join/:code)',
    });
    expect(JSON.stringify(loggedFields())).not.toMatch(/abc123secret|INVITE99/);
  });

  it('leaves a path without a secret alone', async () => {
    await request(app)
      .post('/api/client-errors')
      .send({ ...report, message: 'POST /api/groups/join failed with 500', path: '/group' });
    expect(loggedFields()).toMatchObject({
      message: 'POST /api/groups/join failed with 500',
      path: '/group',
    });
  });

  it('truncates the user agent', async () => {
    await request(app).post('/api/client-errors').set('User-Agent', 'x'.repeat(1000)).send(report);
    expect((loggedFields().userAgent as string).length).toBe(200);
  });

  it('accepts a JSON body sent as text/plain (sendBeacon with a plain string)', async () => {
    const res = await request(app)
      .post('/api/client-errors')
      .set('Content-Type', 'text/plain;charset=UTF-8')
      .send(JSON.stringify(report));
    expect(res.status).toBe(204);
    expect(loggedFields()).toMatchObject(report);
  });
});

describe('POST /api/client-errors validation', () => {
  const rejected = async (body: unknown) => {
    const res = await request(app)
      .post('/api/client-errors')
      .send(body as object);
    expect(res.status).toBe(400);
    expect(warn).not.toHaveBeenCalled();
  };

  it('rejects an unknown kind', () => rejected({ ...report, kind: 'crash' }));
  it('rejects a missing kind, message or path', async () => {
    await rejected({ message: 'x', path: '/' });
    await rejected({ kind: 'error', path: '/' });
    await rejected({ kind: 'error', message: 'x' });
  });
  it('rejects unknown fields', () => rejected({ ...report, extra: 'free-form' }));
  it('rejects a message over 1000 characters', () =>
    rejected({ ...report, message: 'm'.repeat(1001) }));
  it('rejects a stack over 8000 characters', () =>
    rejected({ ...report, stack: 's'.repeat(8001) }));
  it('rejects a path over 500 characters', () =>
    rejected({ ...report, path: '/' + 'p'.repeat(500) }));
  it('rejects a componentStack over 4000 characters', () =>
    rejected({ ...report, componentStack: 'c'.repeat(4001) }));
  it('rejects an appVersion over 64 characters', () =>
    rejected({ ...report, appVersion: 'v'.repeat(65) }));
  it('rejects a request id that is not a sane id', () =>
    rejected({ ...report, requestId: 'has spaces and "quotes"' }));
  it.each(['', 'Big goals', 'BIG', 'a/b', 'a\nb', 'a\n', 'x'.repeat(41), true, null])(
    'rejects a practice value that is not a chapter id: %j',
    (practice) => rejected({ ...report, practice }),
  );
  it('rejects a non-integer or out-of-range status', async () => {
    await rejected({ ...report, status: 'abc' });
    await rejected({ ...report, status: 1.5 });
    await rejected({ ...report, status: 1000 });
  });
  it('rejects a non-object body', async () => {
    await rejected([report]);
    await rejected('just text');
  });

  it('accepts values exactly at the caps', async () => {
    const res = await request(app)
      .post('/api/client-errors')
      .send({
        kind: 'render',
        message: 'm'.repeat(1000),
        stack: 's'.repeat(8000),
        path: '/' + 'p'.repeat(499),
        componentStack: 'c'.repeat(4000),
        appVersion: 'v'.repeat(64),
        practice: 'x'.repeat(40),
      });
    expect(res.status).toBe(204);
  });

  it('refuses a body over 16 kb with 413, before the global 100 kb parser', async () => {
    const res = await request(app)
      .post('/api/client-errors')
      .send({ ...report, message: 'm'.repeat(20 * 1024) });
    expect(res.status).toBe(413);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('POST /api/client-errors rate limit (30 per 15 minutes per person)', () => {
  const realEnv = config.nodeEnv;
  beforeEach(() => {
    config.nodeEnv = 'production'; // the limiter is skipped under NODE_ENV=test
  });
  afterEach(() => {
    config.nodeEnv = realEnv;
  });

  it('answers 429 after 30 reports without logging the excess, per person', async () => {
    mockMember();
    for (let i = 0; i < 30; i++) {
      expect((await request(app).post('/api/client-errors').send(report)).status).toBe(204);
    }
    expect(warn).toHaveBeenCalledTimes(30);

    const blocked = await request(app).post('/api/client-errors').send(report);
    expect(blocked.status).toBe(429);
    expect(warn).toHaveBeenCalledTimes(30);

    // someone else (and signed-out callers, keyed by IP) have their own budget
    mockMember({ id: '33333333-3333-4333-8333-333333333333' });
    expect((await request(app).post('/api/client-errors').send(report)).status).toBe(204);
    mockSignedOut();
    expect((await request(app).post('/api/client-errors').send(report)).status).toBe(204);
  });
});
