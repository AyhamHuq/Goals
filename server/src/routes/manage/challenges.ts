import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate';
import { memberOf } from '../../middleware/requireAuth';
import {
  cancelChallenge,
  createChallenge,
  getActiveChallenge,
  getChallengeHistory,
  getChallengeStandings,
  needsAdmin,
  pickWinner,
  setLeader,
  type Outcome,
} from '../../services/challengeService';

const router = Router();

const startSchema = z.object({
  gift_card_name: z.string().trim().min(1).max(200),
  gift_card_amount: z
    .string()
    .trim()
    .regex(/^\d{1,6}(\.\d{1,2})?$/)
    .optional(),
  duration_days: z.number().int().min(1).max(365),
});
const userSchema = z.object({ user_id: z.string() });

/** Maps a service outcome to the response; true when the request was answered with an error. */
function failed(res: Response, outcome: Outcome): boolean {
  switch (outcome.status) {
    case 'ok':
      return false;
    case 'not_found':
      res.status(404).json({ error: 'Challenge not found' });
      return true;
    case 'invalid_user':
      res.status(400).json({ error: 'That person is not in your group' });
      return true;
    default:
      res.status(409).json({ error: 'The challenge is not in the right state for that' });
      return true;
  }
}

// GET /api/manage/summary — what the Manage group badge needs
router.get('/summary', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const challenge = await getActiveChallenge(memberOf(req).group_id);
    const reason = needsAdmin(challenge);
    res.json({
      challenge: challenge ? { id: challenge.id, status: challenge.status, needs_you: reason !== null, reason } : null,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/manage/challenges/current — the running or just-ended challenge with the standings
router.get('/challenges/current', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const challenge = await getActiveChallenge(memberOf(req).group_id);
    if (!challenge) {
      res.json({ challenge: null, standings: [] });
      return;
    }
    res.json({ challenge, standings: await getChallengeStandings(challenge) });
  } catch (err) {
    next(err);
  }
});

// GET /api/manage/challenges/history
router.get('/challenges/history', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ challenges: await getChallengeHistory(memberOf(req).group_id) });
  } catch (err) {
    next(err);
  }
});

// POST /api/manage/challenges — start one (only while none is active or judging)
router.post(
  '/challenges',
  validate(startSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const me = memberOf(req);
      const { gift_card_name, gift_card_amount, duration_days } = req.body as z.infer<typeof startSchema>;
      const result = await createChallenge(me.group_id, duration_days, gift_card_name, gift_card_amount, me.id);
      if (result.status === 'exists') {
        res.status(409).json({ error: 'There is already an active or pending challenge' });
        return;
      }
      res.status(201).json({ challenge: result.challenge });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/manage/challenges/:id/leader
router.post(
  '/challenges/:id/leader',
  validate(userSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const me = memberOf(req);
      if (failed(res, await setLeader(me.group_id, req.params.id, req.body.user_id, me.id))) return;
      res.json({ challenge: await getActiveChallenge(me.group_id) });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/manage/challenges/:id/winner
router.post(
  '/challenges/:id/winner',
  validate(userSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const me = memberOf(req);
      if (failed(res, await pickWinner(me.group_id, req.params.id, req.body.user_id, me.id))) return;
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/manage/challenges/:id/cancel
router.post('/challenges/:id/cancel', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (failed(res, await cancelChallenge(memberOf(req).group_id, req.params.id))) return;
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
