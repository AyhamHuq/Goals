import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { errorHandler } from './middleware/errorHandler';
import { config } from './config';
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

export const app = express();

app.use(cors({ origin: true, credentials: true }));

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

app.use('/api/users', usersRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/goals', goalsRouter);
app.use('/api/progress', progressRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/history', historyRouter);
app.use('/api/sandbox', sandboxRouter);
app.use('/api/daily-completions', dailyCompletionsRouter);
app.use('/api/push', pushRouter);
app.use('/api/likes', likesRouter);
app.use('/api/admin', adminRouter);
app.use('/api/claims', claimsRouter);
app.use('/api', meRouter);

app.use(errorHandler);
