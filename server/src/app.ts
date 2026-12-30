import express from 'express';
import cors, { CorsOptions } from 'cors';
import { errorHandler } from './middleware/errorHandler';
import { createRequestLogger } from './middleware/requestLogger';
import { metricsMiddleware } from './metrics';
import healthRouter from './routes/health';
import { config, getAllowedOrigins } from './config';
import { requireGroupAdmin, requireMember } from './middleware/requireAuth';
import { getAuth } from './auth/auth';
import usersRouter from './routes/users';
import categoriesRouter from './routes/categories';
import goalsRouter from './routes/goals';
import bigGoalsRouter from './routes/bigGoals';
import progressRouter from './routes/progress';
import dashboardRouter from './routes/dashboard';
import seasonsRouter from './routes/seasons';
import historyRouter from './routes/history';
import sandboxRouter from './routes/sandbox';
import dailyCompletionsRouter from './routes/dailyCompletions';
import pushRouter from './routes/push';
import notificationsRouter from './routes/notifications';
import likesRouter from './routes/likes';
import meRouter from './routes/me';
import claimsRouter from './routes/claims';
import groupsRouter from './routes/groups';
import manageRouter from './routes/manage';
import clientErrorsRouter from './routes/clientErrors';

export const app = express();

app.disable('x-powered-by');
// Requests arrive via the upstream TLS proxy, then nginx in the client container, then here, all
// over private Docker networks. Trusting only private/loopback hops means req.ip and req.secure
// reflect X-Forwarded-* from those hops and a client cannot spoof them from the public internet.
// (Express code does not read req.ip today; Better Auth resolves client IPs itself via
// advanced.ipAddress in auth/auth.ts, with the same private ranges.)
app.set('trust proxy', 'loopback, linklocal, uniquelocal');

// First, so every request gets an id and one log line, including /api/auth/* (Better Auth) and
// requests CORS rejects.
app.use(createRequestLogger());
// Right after it: the route label comes from the pattern the request logger records.
app.use(metricsMiddleware());

/**
 * Cross-origin callers must be on the allowlist (BETTER_AUTH_URL + TRUSTED_ORIGINS, plus the
 * Vite dev server in development). Requests without an Origin header (same-origin, curl,
 * server-to-server) are not CORS requests and pass through.
 */
export const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    callback(null, !origin || getAllowedOrigins().includes(origin));
  },
  credentials: true,
};

app.use(cors(corsOptions));

// Better Auth owns /api/auth/* and parses its own request bodies, so it must be mounted
// before express.json(). better-auth is ESM-only; see auth/auth.ts for the lazy import.
app.all('/api/auth/*', async (req, res, next) => {
  try {
    const [auth, { toNodeHandler }] = await Promise.all([getAuth(), import('better-auth/node')]);
    await toNodeHandler(auth)(req, res);
  } catch (err) {
    next(err);
  }
});

// Browser crash reports: session optional, with its own tighter body limit (16 kb). Mounted
// before the app-wide express.json() (100 kb default), which would otherwise parse the body first.
app.use('/api/client-errors', clientErrorsRouter);

app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', sandbox: config.sandbox, timestamp: new Date().toISOString() });
});

// Open, for an outside uptime probe: answers only whether the database is reachable.
app.use('/api/health', healthRouter);

// Every /api route needs a signed-in member (requireMember: 401 without a session, 403
// { error: 'no_profile' } without a profile) except the ones listed under "Open" below.
app.use('/api/users', requireMember, usersRouter);
app.use('/api/categories', requireMember, categoriesRouter);
app.use('/api/goals', requireMember, goalsRouter);
app.use('/api/big-goals', requireMember, bigGoalsRouter);
app.use('/api/progress', requireMember, progressRouter);
app.use('/api/dashboard', requireMember, dashboardRouter);
app.use('/api/seasons', requireMember, seasonsRouter);
app.use('/api/history', requireMember, historyRouter);
app.use('/api/daily-completions', requireMember, dailyCompletionsRouter);
app.use('/api/likes', requireMember, likesRouter);
app.use('/api/manage', requireGroupAdmin, manageRouter); // the admin panel: group admins only

// Open: /api/auth/* (Better Auth, above), /api/client-errors (above, session optional), /api/me and /api/auth-config (session-optional),
// /api/claims (needs a session, not a profile), /api/sandbox
// (sandbox mode only), /api/groups (per-route auth: some routes are for people without a profile), and /api/push (public vapid-public-key; the rest applies requireMember itself).
app.use('/api/sandbox', sandboxRouter);
app.use('/api/push', pushRouter);
app.use('/api/notifications', notificationsRouter); // requires a member itself (unsubscribe links will not)
app.use('/api/claims', claimsRouter);
app.use('/api/groups', groupsRouter); // each route picks requireSession / requireMember / requireGroupAdmin
app.use('/api', meRouter);

app.use(errorHandler);
