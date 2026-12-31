import express, { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { getCurrentMember } from '../auth/currentMember';
import { logger } from '../logger';
import { metrics } from '../metrics';
import { validate } from '../middleware/validate';
import { clientErrorLimiter } from '../middleware/rateLimit';
import { SANE_REQUEST_ID } from '../middleware/requestLogger';

/** Lines about crashes in people's browsers, kept apart from the server's own (`source: 'client'`). */
export const clientErrorLog = logger.child({ module: 'client', source: 'client' });

const MAX_BODY = '16kb';
const MAX_USER_AGENT = 200;

/**
 * Path segments that are secrets: a claim link's token and a group's invite code, in a page path
 * (/claim/<token>, /join/<code>) or an API path (/api/claims/<token>, /api/groups/lookup/<code>).
 * A segment is the URL-safe characters a token or code is made of, so a match ends at the `)` or
 * quote around a URL in a stack. The client replaces them before sending
 * (client/src/utils/errorReporter.ts); doing it again here keeps them out of the log whatever a
 * client sends.
 */
const SECRET_SEGMENTS: ReadonlyArray<[RegExp, string]> = [
  [/\/(claims?)\/[\w.~%-]+/gi, '/$1/:token'],
  [/\/(join|groups\/lookup)\/[\w.~%-]+/gi, '/$1/:code'],
];

/** `text` with each secret path segment replaced by a placeholder, wherever it appears. */
function redactSecrets(text: string): string {
  return SECRET_SEGMENTS.reduce(
    (out, [pattern, placeholder]) => out.replace(pattern, placeholder),
    text,
  );
}

/** Free text from the browser, capped, with secrets replaced (an API failure names its path). */
const errorText = (max: number) => z.string().max(max).transform(redactSecrets);

/**
 * What the browser may tell us. Hard caps on every field and no unknown keys, so the endpoint
 * cannot be used to push free-form data into the logs. `path` is a path only: a query string or
 * hash can carry a token (a password-reset link), so it is cut off here even if the client
 * already did so.
 */
export const clientErrorSchema = z.strictObject({
  kind: z.enum(['render', 'error', 'unhandledrejection', 'api']),
  message: errorText(1000),
  stack: errorText(8000).optional(),
  path: z
    .string()
    .max(500)
    .transform((p) => redactSecrets(p.split(/[?#]/)[0])),
  requestId: z.string().regex(SANE_REQUEST_ID).optional(),
  status: z.number().int().min(0).max(599).optional(),
  appVersion: z.string().max(64).optional(),
  componentStack: errorText(4000).optional(),
  /** The tour chapter being played, when the crash was in the practice family and not in real data. */
  practice: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .optional(),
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
    metrics.clientErrors.inc({ kind: report.kind });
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
