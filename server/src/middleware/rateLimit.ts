import type { Request, RequestHandler } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { config } from '../config';

/**
 * Who a request counts against. Requests come through Cloudflare, Caddy and nginx, so req.ip is
 * often a proxy/edge address that many different people share; the signed-in identity is the
 * fair key. Put these limiters AFTER requireMember / requireSession so the identity is attached,
 * and fall back to the client IP only when it is not.
 */
export function rateLimitKey(req: Request): string {
  if (req.member) return `member:${req.member.id}`;
  if (req.authUser) return `user:${req.authUser.id}`;
  return `ip:${ipKeyGenerator(req.ip ?? '')}`;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  /** Count requests under NODE_ENV=test too. Off by default so route tests don't trip limits. */
  enabledInTest?: boolean;
}

/**
 * A fixed-window limiter keyed per signed-in person (see rateLimitKey). Over the limit it
 * answers 429 { error } like the rest of the API, with draft-7 RateLimit headers.
 *
 * Counters live in memory (express-rate-limit's default store). That is correct for the single
 * server instance this app runs as; with several instances each would count on its own and a
 * shared store (e.g. Redis) would be needed.
 */
export function createRateLimiter({
  windowMs,
  max,
  enabledInTest = false,
}: RateLimiterOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: rateLimitKey,
    skip: () => config.nodeEnv === 'test' && !enabledInTest,
    handler: (_req, res) => {
      res.status(429).json({ error: 'Too many requests, please try again later' });
    },
  });
}

const ONE_MINUTE = 60 * 1000;
const FIFTEEN_MINUTES = 15 * 60 * 1000;

/** GET /api/health: open and runs a query. An uptime probe needs a few a minute. */
export const healthLimiter = createRateLimiter({ windowMs: ONE_MINUTE, max: 30 });

/** POST /api/push/subscribe */
export const pushSubscribeLimiter = createRateLimiter({ windowMs: FIFTEEN_MINUTES, max: 20 });

/** POST /api/claims/:token: slows guessing of claim links. */
export const claimRedeemLimiter = createRateLimiter({ windowMs: FIFTEEN_MINUTES, max: 10 });

/** Invite-code routes (group lookup and join request): slows guessing of invite codes. One shared budget. */
export const inviteCodeLimiter = createRateLimiter({ windowMs: FIFTEEN_MINUTES, max: 20 });

/** POST /api/client-errors: crash reports from browsers. Per person, or per IP when signed out. */
export const clientErrorLimiter = createRateLimiter({ windowMs: FIFTEEN_MINUTES, max: 30 });

/** The admin panel's notification settings and stats (/api/manage/settings, /api/manage/notifications/stats). */
export const manageLimiter = createRateLimiter({ windowMs: ONE_MINUTE, max: 60 });

/** Creating, changing, copying and deleting goals (/api/goals). */
export const goalWriteLimiter = createRateLimiter({ windowMs: ONE_MINUTE, max: 60 });

/** Reads behind setting a goal, like GET /api/goals/recent-pace. Far above what the screens ask for. */
export const goalReadLimiter = createRateLimiter({ windowMs: ONE_MINUTE, max: 300 });

/** PUT /api/progress/:id: editing a logged entry. Far above how fast anyone edits by hand. */
export const progressEditLimiter = createRateLimiter({ windowMs: ONE_MINUTE, max: 60 });

/** Creating, changing and deleting big goals (/api/big-goals). */
export const bigGoalLimiter = createRateLimiter({ windowMs: ONE_MINUTE, max: 60 });

/** My notification settings, and the service worker's opened/snooze calls (/api/notifications/*). */
export const notificationsLimiter = createRateLimiter({ windowMs: ONE_MINUTE, max: 60 });
