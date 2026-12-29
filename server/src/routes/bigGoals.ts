import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { inTransaction } from '../db/transaction';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { bigGoalLimiter, goalReadLimiter } from '../middleware/rateLimit';
import { resolveReadableUserId } from '../services/accessService';
import { appToday } from '../services/appClock';
import {
  MAX_OPEN_BIG_GOALS,
  atBigGoalLimit,
  deleteBigGoal,
  findBigGoal,
  insertBigGoal,
  listBigGoals,
  updateBigGoal,
} from '../services/bigGoalService';
import { getBigGoalGoals } from '../services/dashboardService';
import { isIsoDay } from '../services/goalDates';
import { createGoal, createGoalSchema, goalDay } from './goals';

const router = Router();

const title = z.string().trim().min(1).max(120);
const note = z.string().trim().max(300).nullable();

const createSchema = z.object({
  title,
  note: note.optional(),
  target_date: goalDay.nullable().optional(),
  /** Smaller goals to create with it, each as POST /api/goals takes it */
  goals: z.array(createGoalSchema).max(10).default([]),
});

const updateSchema = z.object({
  title: title.optional(),
  note: note.optional(),
  target_date: goalDay.nullable().optional(),
  /** The day it was achieved; null undoes it */
  achieved_on: goalDay.nullable().optional(),
});

/** A refusal inside a transaction: throwing it rolls back, the route turns it into a response. */
class Refusal extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

const LIMIT_REACHED = `You can have up to ${MAX_OPEN_BIG_GOALS} big goals at once. Mark one achieved or delete it first.`;

function sendError(err: unknown, res: Response, next: NextFunction): void {
  if (err instanceof Refusal) res.status(err.status).json({ error: err.message });
  else next(err);
}

// GET /api/big-goals?user_id= — user_id defaults to me; anyone in my group is readable
router.get('/', goalReadLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const me = memberOf(req);
    const userId = await resolveReadableUserId(me, req.query.user_id);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json(await listBigGoals(userId, userId !== me.id));
  } catch (err) {
    next(err);
  }
});

// GET /api/big-goals/:id?day= — with its smaller goals as they stand on that day (default today).
// Someone else's shows only the active ones.
router.get('/:id', goalReadLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const day = req.query.day ?? appToday();
    if (typeof day !== 'string' || !isIsoDay(day)) {
      res.status(400).json({ error: 'day query parameter must be YYYY-MM-DD' });
      return;
    }
    const me = memberOf(req);
    const bigGoal = await findBigGoal(me, req.params.id);
    if (!bigGoal) {
      res.status(404).json({ error: 'Big goal not found' });
      return;
    }
    const goals = await getBigGoalGoals(bigGoal.id, day, bigGoal.user_id !== me.id);
    res.json({ ...bigGoal, goals });
  } catch (err) {
    next(err);
  }
});

// POST /api/big-goals — the big goal and its smaller goals, all or none
router.post(
  '/',
  bigGoalLimiter,
  validate(createSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const me = memberOf(req);
      const { goals, ...fields } = req.body as z.infer<typeof createSchema>;
      const bigGoal = await inTransaction(async (client) => {
        if (await atBigGoalLimit(client, me.id)) throw new Refusal(409, LIMIT_REACHED);
        const id = await insertBigGoal(client, me.id, fields);
        for (const goal of goals) {
          const created = await createGoal(client, me, { ...goal, big_goal_id: id });
          if ('error' in created) throw new Refusal(400, created.error);
        }
        return findBigGoal(me, id, client);
      });
      res.status(201).json(bigGoal);
    } catch (err) {
      sendError(err, res, next);
    }
  },
);

// PUT /api/big-goals/:id — only my own
router.put(
  '/:id',
  bigGoalLimiter,
  validate(updateSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const me = memberOf(req);
      const fields = req.body as z.infer<typeof updateSchema>;
      if (Object.keys(fields).length === 0) {
        res.status(400).json({ error: 'No fields to update' });
        return;
      }
      if (fields.achieved_on) {
        // The day is the member's own, which can be ahead of the group's clock
        const { rows } = await pool.query<{ timezone: string | null }>('SELECT timezone FROM users WHERE id = $1', [me.id]);
        if (fields.achieved_on > appToday(new Date(), rows[0]?.timezone ?? undefined)) {
          res.status(400).json({ error: 'The day it was achieved cannot be in the future' });
          return;
        }
      }
      const bigGoal = await inTransaction(async (client) => {
        const current = await findBigGoal(me, req.params.id, client);
        if (!current || current.user_id !== me.id) throw new Refusal(404, 'Big goal not found');
        // Undoing "achieved" opens it again, so the limit applies
        if (fields.achieved_on === null && current.achieved_on && (await atBigGoalLimit(client, me.id))) {
          throw new Refusal(409, LIMIT_REACHED);
        }
        await updateBigGoal(client, me.id, current.id, fields);
        return findBigGoal(me, current.id, client);
      });
      res.json(bigGoal);
    } catch (err) {
      sendError(err, res, next);
    }
  },
);

// DELETE /api/big-goals/:id — only my own; its smaller goals stay
router.delete('/:id', bigGoalLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!(await deleteBigGoal(memberOf(req).id, req.params.id))) {
      res.status(404).json({ error: 'Big goal not found' });
      return;
    }
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
