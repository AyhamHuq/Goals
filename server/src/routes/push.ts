import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { requireMember, memberOf } from '../middleware/requireAuth';
import { config } from '../config';
import { isAllowedPushEndpoint } from '../services/pushService';
import { pushSubscribeLimiter } from '../middleware/rateLimit';

const MAX_SUBSCRIPTIONS_PER_USER = 10;

const router = Router();

// GET /api/push/vapid-public-key — public, the service worker needs it before sign-in matters
router.get('/vapid-public-key', (_req: Request, res: Response): void => {
  res.json({ publicKey: config.vapidPublicKey });
});

// Everything below needs a signed-in member.
router.use(requireMember);

// userId is accepted (old clients still send it) but ignored: subscriptions are always mine.
const subscribeSchema = z.object({
  userId: z.string().optional(),
  subscription: z.object({
    // The server POSTs to this URL later, so only real push services over https are allowed.
    endpoint: z
      .string()
      .url()
      .refine((endpoint) => isAllowedPushEndpoint(endpoint), {
        message: 'Endpoint must be an https URL of a known push service',
      }),
    keys: z.object({
      p256dh: z.string(),
      auth: z.string(),
    }),
  }),
});

// POST /api/push/subscribe
router.post('/subscribe', pushSubscribeLimiter, validate(subscribeSchema), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { subscription } = req.body as z.infer<typeof subscribeSchema>;
    await pool.query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, endpoint) DO UPDATE SET p256dh = $3, auth = $4, created_at = NOW()`,
      [memberOf(req).id, subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth],
    );
    // Cap per user: keep the newest MAX_SUBSCRIPTIONS_PER_USER, drop the oldest beyond that.
    await pool.query(
      `DELETE FROM push_subscriptions
       WHERE user_id = $1
         AND id NOT IN (
           SELECT id FROM push_subscriptions WHERE user_id = $1
           ORDER BY created_at DESC, id DESC LIMIT $2
         )`,
      [memberOf(req).id, MAX_SUBSCRIPTIONS_PER_USER],
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url(),
});

// DELETE /api/push/unsubscribe — only my own subscription for that endpoint
router.delete('/unsubscribe', validate(unsubscribeSchema), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { endpoint } = req.body as z.infer<typeof unsubscribeSchema>;
    await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [
      endpoint,
      memberOf(req).id,
    ]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
