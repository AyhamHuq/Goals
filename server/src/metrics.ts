import http from 'http';
import type { RequestHandler, Request } from 'express';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';
import { logger } from './logger';
import { isDockerHealthcheck, routePatternOf } from './middleware/requestLogger';

const log = logger.child({ module: 'metrics' });

/**
 * A dedicated registry rather than prom-client's global one, so tests can reset it and nothing
 * else in the process can add series to what we serve.
 *
 * Cardinality rule: every label value comes from a small fixed set (an allowlist, an enum or a
 * route pattern). Never a user id, a raw URL, an email or an error message.
 *
 * To add a metric: define it here with `registers: [registry]`, add it to `metrics`, and
 * increment it where the event happens.
 */
export const registry = new Registry();

const HTTP_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
const CRON_BUCKETS = [0.1, 0.5, 1, 5, 15, 30, 60, 120, 300];

export const metrics = {
  httpRequestDuration: new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration by method, matched route pattern and status code',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: HTTP_BUCKETS,
    registers: [registry],
  }),
  progressEntries: new Counter({
    name: 'goals_progress_entries_total',
    help: 'Progress entries created',
    registers: [registry],
  }),
  dailyCompletions: new Counter({
    name: 'goals_daily_completions_total',
    help: 'Days newly marked as done (closed out)',
    registers: [registry],
  }),
  authSignins: new Counter({
    name: 'goals_auth_signins_total',
    help: 'Sign-in attempts by method (email, social) and outcome (success, failure)',
    labelNames: ['method', 'outcome'] as const,
    registers: [registry],
  }),
  signups: new Counter({
    name: 'goals_signups_total',
    help: 'Successful sign-ups by method',
    labelNames: ['method'] as const,
    registers: [registry],
  }),
  pushSent: new Counter({
    name: 'goals_push_sent_total',
    help: 'Web Push deliveries by outcome (sent, failed, expired: subscription gone)',
    labelNames: ['outcome'] as const,
    registers: [registry],
  }),
  emailSent: new Counter({
    name: 'goals_email_sent_total',
    help: 'Transactional emails by outcome (sent, failed, skipped: email not configured)',
    labelNames: ['outcome'] as const,
    registers: [registry],
  }),
  notifications: new Counter({
    name: 'goals_notifications_total',
    help: 'Notifications by category, channel and delivery outcome (sent, queued, skipped_pref, skipped_cap, duplicate, no_target, failed)',
    labelNames: ['category', 'channel', 'outcome'] as const,
    registers: [registry],
  }),
  cronRuns: new Counter({
    name: 'goals_cron_runs_total',
    help: 'Scheduled job runs by job and outcome (success, failure)',
    labelNames: ['job', 'outcome'] as const,
    registers: [registry],
  }),
  cronDuration: new Histogram({
    name: 'goals_cron_duration_seconds',
    help: 'Scheduled job duration by job',
    labelNames: ['job'] as const,
    buckets: CRON_BUCKETS,
    registers: [registry],
  }),
  cronLastSuccess: new Gauge({
    name: 'goals_cron_last_success_timestamp_seconds',
    help: 'Unix time of the last successful run of each scheduled job',
    labelNames: ['job'] as const,
    registers: [registry],
  }),
  clientErrors: new Counter({
    name: 'goals_client_errors_total',
    help: 'Client error reports accepted, by kind',
    labelNames: ['kind'] as const,
    registers: [registry],
  }),
  appInfo: new Gauge({
    name: 'goals_app_info',
    help: 'Always 1; the version label says which build is running',
    labelNames: ['version'] as const,
    registers: [registry],
  }),
};

/** Sets goals_app_info{version} = 1. An empty version (APP_VERSION unset) shows as "unknown". */
export function setAppInfo(version: string): void {
  metrics.appInfo.set({ version: version || 'unknown' }, 1);
}

// ── Postgres pool ────────────────────────────────────────────────────────────────────────────

interface PoolCounts {
  readonly totalCount: number;
  readonly idleCount: number;
  readonly waitingCount: number;
}

/** goals_db_pool_connections{state="total|idle|waiting"}, read from the pool at each scrape. */
export function registerPoolMetrics(pool: PoolCounts): void {
  registry.removeSingleMetric('goals_db_pool_connections'); // re-registering (tests) would throw
  new Gauge({
    name: 'goals_db_pool_connections',
    help: 'Postgres pool connections: total open, idle, and callers waiting for one',
    labelNames: ['state'] as const,
    registers: [registry],
    collect() {
      this.set({ state: 'total' }, pool.totalCount);
      this.set({ state: 'idle' }, pool.idleCount);
      this.set({ state: 'waiting' }, pool.waitingCount);
    },
  });
}

// ── Cron ─────────────────────────────────────────────────────────────────────────────────────

/**
 * Runs a scheduled job, recording its outcome, duration and last success time. Rethrows failures.
 * `job` is a fixed, short list (a label value per job, never per member): 'hourly', 'notifications'.
 */
export async function trackCronRun(job: string, run: () => Promise<void>): Promise<void> {
  const startedAt = process.hrtime.bigint();
  const seconds = () => Number(process.hrtime.bigint() - startedAt) / 1e9;
  try {
    await run();
  } catch (err) {
    metrics.cronRuns.inc({ job, outcome: 'failure' });
    metrics.cronDuration.observe({ job }, seconds());
    throw err;
  }
  metrics.cronRuns.inc({ job, outcome: 'success' });
  metrics.cronDuration.observe({ job }, seconds());
  metrics.cronLastSuccess.set({ job }, Date.now() / 1000);
}

// ── HTTP ─────────────────────────────────────────────────────────────────────────────────────

/** The catch-all route Better Auth is mounted on in app.ts. */
const AUTH_CATCH_ALL = '/api/auth/*';

/** Better Auth actions worth their own label; anything else is `/api/auth/other`. */
const AUTH_ACTIONS = new Set([
  'sign-in/email',
  'sign-in/social',
  'sign-up/email',
  'sign-out',
  'get-session',
  'forget-password',
  'reset-password',
  'verify-email',
  'send-verification-email',
  'change-password',
  'change-email',
  'update-user',
  'delete-user',
  'list-sessions',
  'revoke-session',
  'revoke-sessions',
  'revoke-other-sessions',
  'link-social',
  'unlink-account',
  'error',
  'ok',
]);

/**
 * The label for a request under /api/auth/*. The catch-all route pattern says nothing about the
 * action, and the raw path carries tokens (reset-password/<token>) and OAuth codes, so map the
 * path onto a fixed allowlist instead.
 */
export function normalizeAuthRoute(path: string): string {
  const action = path
    .split('?')[0]
    .replace(/^\/api\/auth\/?/, '')
    .replace(/\/$/, '');
  if (AUTH_ACTIONS.has(action)) return `/api/auth/${action}`;
  if (/^callback\/[^/]+$/.test(action)) return '/api/auth/callback/:provider';
  if (/^reset-password\/[^/]+$/.test(action)) return '/api/auth/reset-password/:token';
  return '/api/auth/other';
}

/**
 * The route label: the matched route pattern, `/api/auth/<action>` for Better Auth, or
 * `unmatched`. Never the raw path, which is unbounded (scanners, ids, tokens). Requests that
 * fail before reaching a route (401 from requireMember, a malformed JSON body, a 404) are
 * `unmatched` too.
 */
function routeLabel(req: Request): string {
  const pattern = routePatternOf(req);
  if (!pattern) return 'unmatched';
  return pattern === AUTH_CATCH_ALL ? normalizeAuthRoute(req.originalUrl) : pattern;
}

const isSuccess = (status: number) => status >= 200 && status < 300;

/**
 * Sign-ins and sign-ups are read off the Better Auth response rather than from its internals:
 * Better Auth stays untouched and an upgrade cannot silently break the counts.
 *   - Email sign-in: POST /sign-in/email, 2xx is success, anything else (401, 429, ...) failure.
 *   - Social sign-in: counted when the provider sends the browser back (/callback/:provider).
 *     Starting it (/sign-in/social) only redirects to the provider, so it is not a sign-in. A
 *     redirect without `error=` in its Location is success.
 *   - Sign-up: POST /sign-up/email answering 2xx. A first-time social sign-in cannot be told
 *     from a returning one here, so it counts as a social sign-in only.
 */
function countAuthOutcome(route: string, status: number, location: unknown): void {
  switch (route) {
    case '/api/auth/sign-in/email':
      metrics.authSignins.inc({
        method: 'email',
        outcome: isSuccess(status) ? 'success' : 'failure',
      });
      break;
    case '/api/auth/callback/:provider': {
      const redirected = status >= 300 && status < 400;
      const failed = !redirected || (typeof location === 'string' && /[?&]error=/.test(location));
      metrics.authSignins.inc({ method: 'social', outcome: failed ? 'failure' : 'success' });
      break;
    }
    case '/api/auth/sign-up/email':
      if (isSuccess(status)) metrics.signups.inc({ method: 'email' });
      break;
  }
}

/** Status recorded for a request whose client hung up before the response finished (nginx's 499). */
const CLIENT_CLOSED = 499;

/**
 * Observes every request into http_request_duration_seconds, and counts sign-ins and sign-ups.
 * Mount it after createRequestLogger (which records the route pattern). /health is skipped:
 * Docker calls it every 15 seconds. Recorded once, on `finish` or, for an aborted request, `close`.
 */
export function metricsMiddleware(): RequestHandler {
  return (req, res, next) => {
    if (isDockerHealthcheck(req)) {
      next();
      return;
    }
    const startedAt = process.hrtime.bigint();
    let recorded = false;
    const record = () => {
      if (recorded) return;
      recorded = true;
      const route = routeLabel(req);
      const status = res.writableFinished ? res.statusCode : CLIENT_CLOSED;
      metrics.httpRequestDuration.observe(
        { method: req.method, route, status_code: String(status) },
        Number(process.hrtime.bigint() - startedAt) / 1e9,
      );
      if (route.startsWith('/api/auth/'))
        countAuthOutcome(route, status, res.getHeader('location'));
    };
    res.once('finish', record);
    res.once('close', record);
    next();
  };
}

// ── The /metrics server ──────────────────────────────────────────────────────────────────────

let defaultsRegistered = false;

/** Node runtime metrics: heap, GC, event-loop lag, CPU, handles. Registered once. */
function registerDefaultMetrics(): void {
  if (defaultsRegistered) return;
  defaultsRegistered = true;
  collectDefaultMetrics({ register: registry });
}

/**
 * Serves GET /metrics (Prometheus text format) and nothing else, on its own port. It is a
 * separate server from the app so that no proxy change can ever expose it by accident: nginx
 * only forwards /api/ to the app port, and this port is never published by Docker.
 * Resolves once listening (port 0 picks a free port, for tests); rejects if it cannot bind.
 */
export function startMetricsServer(port: number): Promise<http.Server> {
  registerDefaultMetrics();
  const server = http.createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0];
    if (req.method !== 'GET' || path !== '/metrics') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found\n');
      return;
    }
    registry
      .metrics()
      .then((body) => {
        res.writeHead(200, { 'Content-Type': registry.contentType });
        res.end(body);
      })
      .catch((err: unknown) => {
        log.error({ err }, 'failed to render metrics');
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Error\n');
      });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      server.off('error', reject);
      server.on('error', (err) => log.error({ err }, 'metrics server error'));
      resolve(server);
    });
  });
}
