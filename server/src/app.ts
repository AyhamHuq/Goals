import express from 'express';
import cors, { CorsOptions } from 'cors';
import cookieParser from 'cookie-parser';
import { errorHandler } from './middleware/errorHandler';
import { config, getAllowedOrigins } from './config';
import { requireMember } from './middleware/requireAuth';
import { getAuth } from './auth/auth';
import usersRouter from './routes/users';
import categoriesRouter from './routes/categories';
import goalsRouter from './routes/goals';
import progressRouter from './routes/progress';
import dashboardRouter from './routes/dashboard';
import historyRouter from './routes/history';
import sandboxRouter from './routes/sandbox';
import dailyCompletionsRouter from './routes/dailyCompletions';
import pushRouter from './routes/push';
import likesRouter from './routes/likes';
import adminRouter from './routes/admin';
import meRouter from './routes/me';
import claimsRouter from './routes/claims';
import groupsRouter from './routes/groups';

export const app = express();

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

app.use(express.json());
app.use(cookieParser());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', sandbox: config.sandbox, timestamp: new Date().toISOString() });
});

// Every /api route needs a signed-in member (requireMember: 401 without a session, 403
// { error: 'no_profile' } without a profile) except the ones listed under "Open" below.
app.use('/api/users', requireMember, usersRouter);
app.use('/api/categories', requireMember, categoriesRouter);
app.use('/api/goals', requireMember, goalsRouter);
app.use('/api/progress', requireMember, progressRouter);
app.use('/api/dashboard', requireMember, dashboardRouter);
app.use('/api/history', requireMember, historyRouter);
app.use('/api/daily-completions', requireMember, dailyCompletionsRouter);
app.use('/api/likes', requireMember, likesRouter);

// Open: /api/auth/* (Better Auth, above), /api/me and /api/auth-config (session-optional),
// /api/claims (needs a session, not a profile), /api/admin (PIN-gated), /api/sandbox
// (sandbox mode only), /api/groups (per-route auth: some routes are for people without a profile), and /api/push (public vapid-public-key; the rest applies requireMember itself).
app.use('/api/sandbox', sandboxRouter);
app.use('/api/push', pushRouter);
app.use('/api/admin', adminRouter);
app.use('/api/claims', claimsRouter);
app.use('/api/groups', groupsRouter); // each route picks requireSession / requireMember / requireGroupAdmin
app.use('/api', meRouter);

app.use(errorHandler);
