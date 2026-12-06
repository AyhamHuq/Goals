import { randomUUID } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { logger } from '../logger';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** An id we are willing to echo into logs and response headers: short, no spaces, quotes or slashes. */
export const SANE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

/** Path of the matched route, e.g. `/api/users/:id`. Recorded while Express routes the request. */
const routePatterns = new WeakMap<IncomingMessage, string>();

/**
 * Express resets req.baseUrl as a request leaves a router, so by the time an error reaches the
 * error handler `req.baseUrl + req.route.path` is only the tail of the route. Snapshot the full
 * pattern at the moment Express sets req.route, when the base URL is still right.
 */
function trackRoutePattern(req: IncomingMessage): void {
  let route: unknown;
  Object.defineProperty(req, 'route', {
    configurable: true,
    enumerable: true,
    get: () => route,
    set: (value: { path?: unknown } | undefined) => {
      route = value;
      if (typeof value?.path === 'string') {
        // Express matches mount paths in any case but keeps the text as typed in req.baseUrl,
        // so /api/THINGS/1 would otherwise be a route of its own. app.ts mounts in lower case.
        const base = ((req as { baseUrl?: string }).baseUrl ?? '').toLowerCase();
        routePatterns.set(req, base + value.path);
      }
    },
  });
}

/**
 * The matched route pattern (`/api/goals/:id`) once Express has routed the request, else
 * undefined (no route matched, or the request logger is not mounted). Shared with the metrics
 * middleware so the log line and the metric label never disagree.
 */
export function routePatternOf(req: IncomingMessage): string | undefined {
  const pattern = routePatterns.get(req);
  if (!pattern) return undefined;
  return pattern.length > 1 ? pattern.replace(/\/$/, '') : pattern;
}

/** The route pattern where known, else the path without its query string (which can carry tokens). */
function routeOf(req: IncomingMessage): string {
  const pattern = routePatternOf(req);
  if (pattern) return pattern;
  const url = (req as { originalUrl?: string }).originalUrl ?? req.url ?? '';
  return url.split('?')[0];
}

function pathOf(req: IncomingMessage): string {
  return (req.url ?? '').split('?')[0];
}

/**
 * Docker's healthcheck (GET /health every 15 s): neither logged nor measured. Shared with the
 * metrics middleware so the log and the request histogram skip the same requests.
 */
export function isDockerHealthcheck(req: IncomingMessage): boolean {
  return pathOf(req) === '/health';
}

function requestFields(req: IncomingMessage, res: ServerResponse, responseTime: number) {
  const memberId = (req as { member?: { id?: unknown } }).member?.id;
  return {
    method: req.method,
    route: routeOf(req),
    status: res.statusCode,
    durationMs: responseTime,
    ...(typeof memberId === 'string' ? { memberId } : {}),
  };
}

/**
 * Gives every request an id (the incoming X-Request-Id from nginx when it is sane, else a new
 * UUID), echoes it on the response, and writes one line per completed request. Handlers get
 * `req.log`, a child logger that carries the id. /health is skipped: Docker polls it every 15 s.
 *
 * Mount it before CORS and the Better Auth handler so /api/auth/* is logged too. The line holds
 * method, route pattern, status, duration and the member's UUID, and never bodies, headers or
 * query strings.
 */
export function createRequestLogger(log: Logger = logger) {
  return pinoHttp({
    logger: log,
    // req.log and the finish line carry only { reqId }; the request line below adds the rest.
    quietReqLogger: true,
    quietResLogger: true,
    genReqId: (req, res) => {
      const incoming = req.headers['x-request-id'];
      const id =
        typeof incoming === 'string' && SANE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
      res.setHeader(REQUEST_ID_HEADER, id);
      trackRoutePattern(req);
      return id;
    },
    autoLogging: { ignore: isDockerHealthcheck },
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : 'info'),
    customSuccessMessage: (_req, res) =>
      res.writableEnded ? 'request completed' : 'request aborted',
    customErrorMessage: () => 'request failed',
    // The 5xx line has no err: the error handler logs the error with its stack under the same reqId.
    customSuccessObject: (req, res, val) => requestFields(req, res, val.responseTime),
    customErrorObject: (req, res, _err, val) => requestFields(req, res, val.responseTime),
  });
}
