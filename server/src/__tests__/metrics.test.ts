import express, { Router } from 'express';
import http from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import { createLogger } from '../logger';
import { createRequestLogger } from '../middleware/requestLogger';
import {
  metrics,
  metricsMiddleware,
  normalizeAuthRoute,
  registerPoolMetrics,
  registry,
  setAppInfo,
  startMetricsServer,
  trackCronRun,
} from '../metrics';

type Sample = { value: number; labels: Record<string, string | number> };

/** All samples of one metric (histograms also return their _bucket/_sum/_count samples). */
async function samples(name: string): Promise<Sample[]> {
  const all = await registry.getMetricsAsJSON();
  const metric = all.find((m) => m.name === name);
  return (metric?.values ?? []) as Sample[];
}

/** The value of the sample whose labels include `labels` (a counter or gauge), or undefined. */
async function valueOf(name: string, labels: Record<string, string> = {}) {
  const found = (await samples(name)).find((s) =>
    Object.entries(labels).every(([k, v]) => String(s.labels[k]) === v),
  );
  return found?.value;
}

/** Histogram observation count for the given labels. */
async function countOf(name: string, labels: Record<string, string>) {
  const found = (await samples(`${name}`)).find(
    (s) =>
      (s as unknown as { metricName?: string }).metricName === `${name}_count` &&
      Object.entries(labels).every(([k, v]) => String(s.labels[k]) === v),
  );
  return found?.value;
}

/** The response `finish` event can land just after the client has its response. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  registry.resetMetrics();
});

describe('normalizeAuthRoute', () => {
  it.each([
    ['/api/auth/sign-in/email', '/api/auth/sign-in/email'],
    ['/api/auth/sign-in/social', '/api/auth/sign-in/social'],
    ['/api/auth/sign-up/email', '/api/auth/sign-up/email'],
    ['/api/auth/sign-out', '/api/auth/sign-out'],
    ['/api/auth/get-session', '/api/auth/get-session'],
    ['/api/auth/callback/google', '/api/auth/callback/:provider'],
    ['/api/auth/callback/github?code=abc&state=xyz', '/api/auth/callback/:provider'],
    ['/api/auth/forget-password', '/api/auth/forget-password'],
    ['/api/auth/reset-password', '/api/auth/reset-password'],
    [
      '/api/auth/reset-password/some-secret-token?callbackURL=%2Fx',
      '/api/auth/reset-password/:token',
    ],
    ['/api/auth/verify-email?token=secret', '/api/auth/verify-email'],
    ['/api/auth/sign-out/', '/api/auth/sign-out'],
  ])('maps %s to %s', (path, expected) => {
    expect(normalizeAuthRoute(path)).toBe(expected);
  });

  it.each([
    '/api/auth/some-new-endpoint',
    '/api/auth/random/garbage/123',
    '/api/auth/',
    '/api/auth',
  ])('maps the unknown action %s to /api/auth/other', (path) => {
    expect(normalizeAuthRoute(path)).toBe('/api/auth/other');
  });
});

describe('metricsMiddleware: HTTP histogram', () => {
  function build() {
    const app = express();
    app.use(createRequestLogger(createLogger({ level: 'silent' })));
    app.use(metricsMiddleware());
    const things = Router();
    things.get('/:id', (req, res) => {
      res.json({ id: req.params.id });
    });
    things.get('/:id/boom', (_req, res) => {
      res.status(500).json({ error: 'x' });
    });
    app.use('/api/things', things);
    app.get('/health', (_req, res) => {
      res.json({ status: 'ok' });
    });
    app.get('/api/health', (_req, res) => {
      res.json({ status: 'ok' });
    });
    return app;
  }

  it('observes method, matched route pattern and status, never the raw path', async () => {
    const app = build();
    await request(app).get('/api/things/abc-123');
    await request(app).get('/api/things/def-456');
    await settle();

    expect(
      await countOf('http_request_duration_seconds', {
        method: 'GET',
        route: '/api/things/:id',
        status_code: '200',
      }),
    ).toBe(2);
    const all = await samples('http_request_duration_seconds');
    expect(all.some((s) => String(s.labels.route).includes('abc-123'))).toBe(false);
  });

  it('labels a mount path typed in any case with the one lower-case pattern', async () => {
    const app = build();
    await request(app).get('/api/THINGS/1');
    await request(app).get('/api/tHiNgS/2');
    await settle();
    expect(await countOf('http_request_duration_seconds', { route: '/api/things/:id' })).toBe(2);
    const routes = (await samples('http_request_duration_seconds')).map((s) => s.labels.route);
    expect(new Set(routes)).toEqual(new Set(['/api/things/:id']));
  });

  it('records the status code of an error response', async () => {
    await request(build()).get('/api/things/1/boom');
    await settle();
    expect(
      await countOf('http_request_duration_seconds', {
        method: 'GET',
        route: '/api/things/:id/boom',
        status_code: '500',
      }),
    ).toBe(1);
  });

  it('labels requests that match no route as "unmatched"', async () => {
    const app = build();
    await request(app).get('/wp-admin/setup.php?x=secret');
    await request(app).get('/another/scanner/path');
    await settle();
    expect(
      await countOf('http_request_duration_seconds', {
        method: 'GET',
        route: 'unmatched',
        status_code: '404',
      }),
    ).toBe(2);
    const all = await samples('http_request_duration_seconds');
    expect(all.some((s) => String(s.labels.route).includes('wp-admin'))).toBe(false);
  });

  it('skips /health but records /api/health', async () => {
    const app = build();
    await request(app).get('/health');
    await request(app).get('/api/health');
    await settle();
    expect(
      await countOf('http_request_duration_seconds', { route: '/health', status_code: '200' }),
    ).toBeUndefined();
    expect(
      await countOf('http_request_duration_seconds', { route: '/api/health', status_code: '200' }),
    ).toBe(1);
  });

  it('records once per request even though both finish and close fire', async () => {
    await request(build()).get('/api/things/1');
    await settle();
    expect(await countOf('http_request_duration_seconds', { route: '/api/things/:id' })).toBe(1);
  });
});

describe('metricsMiddleware: Better Auth routes', () => {
  function build(respond: (res: express.Response) => void) {
    const app = express();
    app.use(createRequestLogger(createLogger({ level: 'silent' })));
    app.use(metricsMiddleware());
    app.all('/api/auth/*', (_req, res) => respond(res));
    return app;
  }

  it('normalises the catch-all route to an allowlisted action', async () => {
    const app = build((res) => {
      res.json({});
    });
    await request(app).post('/api/auth/sign-in/email').send({});
    await request(app).get('/api/auth/callback/google?code=secret');
    await request(app).get('/api/auth/surprise/12345');
    await settle();
    const routes = (await samples('http_request_duration_seconds')).map((s) => s.labels.route);
    expect(routes).toContain('/api/auth/sign-in/email');
    expect(routes).toContain('/api/auth/callback/:provider');
    expect(routes).toContain('/api/auth/other');
    expect(routes).not.toContain('/api/auth/*');
  });

  it('counts email sign-ins by outcome (2xx is success, anything else failure)', async () => {
    let status = 200;
    const app = build((res) => {
      res.status(status).json({});
    });
    await request(app).post('/api/auth/sign-in/email').send({});
    status = 401;
    await request(app).post('/api/auth/sign-in/email').send({});
    status = 429;
    await request(app).post('/api/auth/sign-in/email').send({});
    await settle();
    expect(await valueOf('goals_auth_signins_total', { method: 'email', outcome: 'success' })).toBe(
      1,
    );
    expect(await valueOf('goals_auth_signins_total', { method: 'email', outcome: 'failure' })).toBe(
      2,
    );
  });

  it('counts a social sign-in at the provider callback: a redirect without error is success', async () => {
    let location = '/';
    const app = build((res) => {
      res.redirect(302, location);
    });
    await request(app).get('/api/auth/callback/google?code=a');
    location = '/api/auth/error?error=access_denied';
    await request(app).get('/api/auth/callback/google?error=access_denied');
    await settle();
    expect(
      await valueOf('goals_auth_signins_total', { method: 'social', outcome: 'success' }),
    ).toBe(1);
    expect(
      await valueOf('goals_auth_signins_total', { method: 'social', outcome: 'failure' }),
    ).toBe(1);
  });

  it('does not count starting a social sign-in (the redirect to the provider) as a sign-in', async () => {
    const app = build((res) => {
      res.json({ url: 'https://accounts.google.com/...', redirect: true });
    });
    await request(app).post('/api/auth/sign-in/social').send({});
    await settle();
    expect(await samples('goals_auth_signins_total')).toEqual([]);
  });

  it('counts successful email sign-ups only', async () => {
    let status = 200;
    const app = build((res) => {
      res.status(status).json({});
    });
    await request(app).post('/api/auth/sign-up/email').send({});
    status = 422;
    await request(app).post('/api/auth/sign-up/email').send({});
    await settle();
    expect(await valueOf('goals_signups_total', { method: 'email' })).toBe(1);
  });

  it('does not count other auth actions as sign-ins or sign-ups', async () => {
    const app = build((res) => {
      res.json({});
    });
    await request(app).get('/api/auth/get-session');
    await request(app).post('/api/auth/sign-out').send({});
    await settle();
    expect(await samples('goals_auth_signins_total')).toEqual([]);
    expect(await samples('goals_signups_total')).toEqual([]);
  });
});

describe('Postgres pool gauges', () => {
  it('reads the pool counts at scrape time', async () => {
    const pool = { totalCount: 4, idleCount: 3, waitingCount: 1 };
    registerPoolMetrics(pool);
    expect(await valueOf('goals_db_pool_connections', { state: 'total' })).toBe(4);
    expect(await valueOf('goals_db_pool_connections', { state: 'idle' })).toBe(3);
    expect(await valueOf('goals_db_pool_connections', { state: 'waiting' })).toBe(1);

    pool.totalCount = 9;
    pool.idleCount = 0;
    pool.waitingCount = 5;
    expect(await valueOf('goals_db_pool_connections', { state: 'total' })).toBe(9);
    expect(await valueOf('goals_db_pool_connections', { state: 'idle' })).toBe(0);
    expect(await valueOf('goals_db_pool_connections', { state: 'waiting' })).toBe(5);
  });
});

describe('trackCronRun', () => {
  it('counts a success, records the duration and the last success time', async () => {
    const before = Date.now() / 1000;
    await trackCronRun('hourly', async () => undefined);
    expect(await valueOf('goals_cron_runs_total', { job: 'hourly', outcome: 'success' })).toBe(1);
    expect(await countOf('goals_cron_duration_seconds', { job: 'hourly' })).toBe(1);
    const last = await valueOf('goals_cron_last_success_timestamp_seconds', { job: 'hourly' });
    expect(last).toBeGreaterThanOrEqual(before - 1);
    expect(last).toBeLessThanOrEqual(Date.now() / 1000 + 1);
  });

  it('counts a failure, rethrows, and leaves the last success time alone', async () => {
    await expect(
      trackCronRun('hourly', async () => {
        throw new Error('db down');
      }),
    ).rejects.toThrow('db down');
    expect(await valueOf('goals_cron_runs_total', { job: 'hourly', outcome: 'failure' })).toBe(1);
    expect(
      await valueOf('goals_cron_runs_total', { job: 'hourly', outcome: 'success' }),
    ).toBeUndefined();
    expect(await countOf('goals_cron_duration_seconds', { job: 'hourly' })).toBe(1);
    expect(
      await valueOf('goals_cron_last_success_timestamp_seconds', { job: 'hourly' }),
    ).toBeUndefined();
  });
});

describe('setAppInfo', () => {
  it('sets goals_app_info{version} to 1, falling back to "unknown"', async () => {
    setAppInfo('abc1234');
    expect(await valueOf('goals_app_info', { version: 'abc1234' })).toBe(1);
    registry.resetMetrics();
    setAppInfo('');
    expect(await valueOf('goals_app_info', { version: 'unknown' })).toBe(1);
  });
});

describe('metric definitions', () => {
  it('exposes a counter for each business event, ready to increment', async () => {
    metrics.progressEntries.inc();
    metrics.dailyCompletions.inc();
    metrics.pushSent.inc({ outcome: 'sent' });
    metrics.emailSent.inc({ outcome: 'skipped' });
    expect(await valueOf('goals_progress_entries_total')).toBe(1);
    expect(await valueOf('goals_daily_completions_total')).toBe(1);
    expect(await valueOf('goals_push_sent_total', { outcome: 'sent' })).toBe(1);
    expect(await valueOf('goals_email_sent_total', { outcome: 'skipped' })).toBe(1);
  });
});

describe('metrics server', () => {
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    server = await startMetricsServer(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves the Prometheus text format on GET /metrics', async () => {
    metrics.progressEntries.inc(3);
    const res = await request(base).get('/metrics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    expect(res.text).toContain('# TYPE goals_progress_entries_total counter');
    expect(res.text).toContain('goals_progress_entries_total 3');
  });

  it('includes the default runtime metrics (heap, event-loop lag)', async () => {
    const res = await request(base).get('/metrics');
    expect(res.text).toContain('nodejs_heap_size_used_bytes');
    expect(res.text).toContain('nodejs_eventloop_lag_seconds');
  });

  it('serves nothing but /metrics', async () => {
    expect((await request(base).get('/')).status).toBe(404);
    expect((await request(base).get('/health')).status).toBe(404);
    expect((await request(base).get('/api/health')).status).toBe(404);
    expect((await request(base).get('/metrics/extra')).status).toBe(404);
  });

  it('only answers GET', async () => {
    expect((await request(base).post('/metrics').send({})).status).toBe(404);
  });

  it('ignores a query string on /metrics', async () => {
    expect((await request(base).get('/metrics?foo=bar')).status).toBe(200);
  });
});
