import { Router, Request, Response, NextFunction } from 'express';
import { adminLogin, adminLogout, adminGuard } from '../middleware/adminAuth';
import * as analytics from '../services/adminAnalyticsService';
import { pool } from '../db/pool';
import { config } from '../config';
import { createClaimToken } from '../services/claimService';
import {
  createChallenge,
  getActiveChallenge,
  getChallengeActivityFeed,
  pickWinner,
  setLeader,
  cancelChallenge,
  getChallengeHistory,
} from '../services/challengeService';

const router = Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Optional `?group_id=<uuid>` on the analytics routes. Omitted means all groups (the owner's
 * super-admin view); present-but-malformed is a 400. The validated id lands in res.locals.groupId.
 */
function groupScope(req: Request, res: Response, next: NextFunction): void {
  const raw = req.query.group_id;
  if (raw === undefined) {
    res.locals.groupId = undefined;
    next();
    return;
  }
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) {
    res.status(400).json({ error: 'group_id must be a valid UUID' });
    return;
  }
  res.locals.groupId = raw;
  next();
}

// POST /api/admin/auth — no guard
router.post('/auth', (req: Request, res: Response) => {
  adminLogin(req, res);
});

// POST /api/admin/logout — no guard
router.post('/logout', (req: Request, res: Response) => {
  adminLogout(req, res);
});

// All routes below require auth
router.use(adminGuard);

// GET /api/admin/check — verify cookie is valid
router.get('/check', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// GET /api/admin/groups — every group, for pickers (the admin host has no member session)
router.get('/groups', async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT g.id, g.name,
              COUNT(u.id)::int AS member_count,
              COUNT(u.auth_user_id)::int AS claimed_count,
              (SELECT COUNT(*)::int FROM group_join_requests r
                WHERE r.group_id = g.id AND r.status = 'pending') AS pending_requests,
              g.created_at,
              MAX(u.last_active_at) AS last_active_at
       FROM groups g LEFT JOIN users u ON u.group_id = g.id
       GROUP BY g.id, g.name, g.created_at
       ORDER BY g.created_at ASC, g.name ASC`,
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/overview?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/overview', groupScope, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { from = defaultFrom(), to = today() } = req.query as Record<string, string>;
    const data = await analytics.getOverview(from, to, res.locals.groupId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/trends?from&to&granularity=day|week|month
router.get('/trends', groupScope, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { from = defaultFrom(), to = today(), granularity = 'day' } = req.query as Record<string, string>;
    const g = granularity as 'day' | 'week' | 'month';
    const data = await analytics.getTrends(from, to, g, res.locals.groupId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/heatmap?year=2026&user_id=<optional>
router.get('/heatmap', groupScope, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { year = String(new Date().getFullYear()), user_id } = req.query as Record<string, string>;
    const data = await analytics.getHeatmap(Number(year), user_id, res.locals.groupId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/users?from&to
router.get('/users', groupScope, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { from = defaultFrom(), to = today() } = req.query as Record<string, string>;
    const data = await analytics.getUsers(from, to, res.locals.groupId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/users/:id/detail?from&to
router.get('/users/:id/detail', groupScope, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { from = defaultFrom(), to = today() } = req.query as Record<string, string>;
    const data = await analytics.getUserDetail(req.params.id, from, to, res.locals.groupId);
    if (!data) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/goals/:id/detail
router.get('/goals/:id/detail', groupScope, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await analytics.getGoalDetail(req.params.id, res.locals.groupId);
    if (!data) {
      res.status(404).json({ error: 'Goal not found' });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/engagement?from&to
router.get('/engagement', groupScope, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { from = defaultFrom(), to = today() } = req.query as Record<string, string>;
    const data = await analytics.getEngagement(from, to, res.locals.groupId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/notifications
router.get('/notifications', groupScope, async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await analytics.getNotificationStats(res.locals.groupId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/challenges — create a new challenge
router.post('/challenges', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { group_id, duration_days, gift_card_name, gift_card_amount } = req.body;
    if (!group_id || typeof group_id !== 'string' || !UUID_RE.test(group_id)) {
      res.status(400).json({ error: 'Valid group_id (UUID) is required' });
      return;
    }
    if (!duration_days || typeof duration_days !== 'number' || !Number.isInteger(duration_days) || duration_days < 1 || duration_days > 365) {
      res.status(400).json({ error: 'duration_days must be an integer between 1 and 365' });
      return;
    }
    const challenge = await createChallenge(group_id, duration_days, gift_card_name, gift_card_amount);
    res.status(201).json(challenge);
  } catch (err) {
    if (err instanceof Error && err.message.includes('already an active')) {
      res.status(409).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// GET /api/admin/challenges/current?group_id=
router.get('/challenges/current', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { group_id } = req.query;
    if (!group_id || typeof group_id !== 'string' || !UUID_RE.test(group_id)) {
      res.status(400).json({ error: 'Valid group_id (UUID) is required' });
      return;
    }
    const challenge = await getActiveChallenge(group_id);
    res.json({ challenge });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/challenges/:id/activity — full activity feed for judging
router.get('/challenges/:id/activity', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid challenge ID' });
      return;
    }
    const feed = await getChallengeActivityFeed(req.params.id);
    res.json(feed);
  } catch (err) {
    if (err instanceof Error && err.message.includes('not found')) {
      res.status(404).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// POST /api/admin/challenges/:id/winner — pick a winner
router.post('/challenges/:id/winner', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid challenge ID' });
      return;
    }
    const { user_id } = req.body;
    if (!user_id || typeof user_id !== 'string' || !UUID_RE.test(user_id)) {
      res.status(400).json({ error: 'Valid user_id (UUID) is required' });
      return;
    }
    await pickWinner(req.params.id, user_id);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof Error && err.message.includes('not found')) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof Error && err.message.includes('judging')) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// POST /api/admin/challenges/:id/leader — set the current leader
router.post('/challenges/:id/leader', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid challenge ID' });
      return;
    }
    const { user_id } = req.body;
    if (!user_id || typeof user_id !== 'string' || !UUID_RE.test(user_id)) {
      res.status(400).json({ error: 'Valid user_id (UUID) is required' });
      return;
    }
    await setLeader(req.params.id, user_id);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof Error && err.message.includes('not found')) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof Error && (err.message.includes('active') || err.message.includes('member'))) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// POST /api/admin/challenges/:id/cancel — cancel a challenge
router.post('/challenges/:id/cancel', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid challenge ID' });
      return;
    }
    await cancelChallenge(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Cannot cancel')) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// GET /api/admin/challenges/history?group_id=
router.get('/challenges/history', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { group_id } = req.query;
    if (!group_id || typeof group_id !== 'string' || !UUID_RE.test(group_id)) {
      res.status(400).json({ error: 'Valid group_id (UUID) is required' });
      return;
    }
    const history = await getChallengeHistory(group_id);
    res.json(history);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/claims — issue a one-time link that attaches a login to an existing profile
router.post('/claims', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { user_id } = req.body;
    if (!user_id || typeof user_id !== 'string' || !UUID_RE.test(user_id)) {
      res.status(400).json({ error: 'Valid user_id (UUID) is required' });
      return;
    }
    const { rows } = await pool.query('SELECT id FROM users WHERE id = $1', [user_id]);
    if (rows.length === 0) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const token = await createClaimToken(user_id);
    // The admin dashboard lives on its own subdomain, so the link must point at the main app.
    const origin =
      config.betterAuthUrl ||
      `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`;
    res.status(201).json({ url: `${origin.replace(/\/+$/, '')}/claim/${token}` });
  } catch (err) {
    next(err);
  }
});

function today(): string {
  return new Date().toISOString().split('T')[0];
}

function defaultFrom(): string {
  const d = new Date();
  d.setDate(d.getDate() - 30);
  return d.toISOString().split('T')[0];
}

export default router;
