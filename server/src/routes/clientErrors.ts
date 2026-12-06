import express, { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { getCurrentMember } from '../auth/currentMember';
import { logger } from '../logger';
import { validate } from '../middleware/validate';
import { clientErrorLimiter } from '../middleware/rateLimit';
import { SANE_REQUEST_ID } from '../middleware/requestLogger';

/** Lines about crashes in people's browsers, kept apart from the server's own (`source: 'client'`). */
export const clientErrorLog = logger.child({ module: 'client', source: 'client' });

const MAX_BODY = '16kb';
const MAX_USER_AGENT = 200;

/**
 * What the browser may tell us. Hard caps on every field and no unknown keys, so the endpoint
 * cannot be used to push free-form data into the logs. `path` is a path only: a query string or
 * hash can carry a token (a password-reset link), so it is cut off here even if the client
 * already did so.
 */
export const clientErrorSchema = z.strictObject({
  kind: z.enum(['render', 'error', 'unhandledrejection', 'api']),
  message: z.string().max(1000),
  stack: z.string().max(8000).optional(),
  path: z
    .string()
    .max(500)
    .transform((p) => p.split(/[?#]/)[0]),
  requestId: z.string().regex(SANE_REQUEST_ID).optional(),
  status: z.number().int().min(0).max(599).optional(),
  appVersion: z.string().max(64).optional(),
  componentStack: z.string().max(4000).optional(),
});

/**
 * Who is reporting, if anyone: errors on the sign-in page must count, so no session is fine.
 * A failed lookup (database down, which is also when reports matter most) must not turn the
 * report into a 500: it is accepted as an anonymous one. Sets req.member and req.authUser so
 * the rate limiter and the request line use the person, like requireSession does.
 */
async function optionalSession(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const { authUser, member } = await getCurrentMember(req);
    if (authUser) req.authUser = authUser;
    if (member) req.member = { id: member.id, group_id: member.group_id, role: member.role };
  } catch (err) {
    req.log?.debug({ err }, 'session lookup failed for a client error report');
  }
  next();
}

const router = Router();

// This router is mounted before the app-wide express.json() (100 kb) so the body is bounded
// here first. text/plain is accepted too: navigator.sendBeacon(url, string) sends that type
// (the client sends a Blob typed application/json, which needs no special case).
router.post(
  '/',
  optionalSession,
  clientErrorLimiter,
  express.json({ limit: MAX_BODY, type: ['application/json', 'text/plain'] }),
  validate(clientErrorSchema),
  (req: Request, res: Response): void => {
    const report = req.body as z.infer<typeof clientErrorSchema>;
    // goals_client_errors_total{kind} is incremented here once the metrics module lands (PR2).
    clientErrorLog.warn(
      {
        ...report,
        userAgent: req.get('user-agent')?.slice(0, MAX_USER_AGENT),
        ...(req.member ? { memberId: req.member.id } : {}),
      },
      'client error',
    );
    res.status(204).end();
  },
);

export default router;
