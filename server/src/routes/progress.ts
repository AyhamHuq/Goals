import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { goalInMyGroup } from '../services/accessService';
import { canLogInUnit } from '../services/goalTypeService';
import { GOAL_DATE_COLUMNS } from '../services/goalDates';
import { progressEditLimiter } from '../middleware/rateLimit';
import { metrics } from '../metrics';
import { logger } from '../logger';
import { onProgressLogged } from '../services/notifications/progressHook';

const router = Router();
const log = logger.child({ module: 'progress' });

/** True when `day` is not one of the goal's days: nothing can be logged for it. */
const outsideGoal = (day: string, goal: { start_date: string; end_date: string }): boolean =>
  day < goal.start_date || day > goal.end_date;

const OUTSIDE_GOAL_DATES = {
  error: 'outside_goal_dates',
  message: "That day is outside this goal's dates",
} as const;

const createProgressSchema = z.object({
  goal_id: z.guid(),
  value: z.number(),
  logged_for: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'logged_for must be YYYY-MM-DD'),
  note: z.string().max(500).optional(),
  logged_unit: z.string().max(50).optional(),
  logged_value: z.number().optional(),
});

const updateProgressSchema = z.object({
  value: z.number().optional(),
  logged_for: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().max(500).nullable().optional(),
  logged_unit: z.string().max(50).nullable().optional(),
  logged_value: z.number().nullable().optional(),
});

// GET /api/progress?goal_id= — entries of a goal in my group
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { goal_id } = req.query;
    if (!goal_id || typeof goal_id !== 'string') {
      res.status(400).json({ error: 'goal_id query parameter is required' });
      return;
    }
    if (!(await goalInMyGroup(memberOf(req), goal_id))) {
      res.status(404).json({ error: 'Goal not found' });
      return;
    }
    const result = await pool.query(
      `SELECT id, goal_id, value,
              TO_CHAR(logged_for, 'YYYY-MM-DD') AS logged_for,
              note, logged_unit, logged_value, created_at, updated_at
       FROM progress_entries WHERE goal_id = $1 ORDER BY logged_for DESC, created_at DESC`,
      [goal_id],
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/progress — only onto my own goals (the INSERT selects from the goal row, so it
// inserts nothing when the goal is not mine)
router.post(
  '/',
  validate(createProgressSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { goal_id, value, logged_for, note, logged_unit, logged_value } = req.body as z.infer<typeof createProgressSchema>;
      const me = memberOf(req);

      const { rows: goals } = await pool.query(
        `SELECT g.status, g.unit, g.category_id, ${GOAL_DATE_COLUMNS} FROM goals g WHERE g.id = $1 AND g.user_id = $2`,
        [goal_id, me.id],
      );
      if (goals.length === 0) {
        res.status(404).json({ error: 'Goal not found' });
        return;
      }
      // A goal waiting for approval (or refused) cannot be logged
      if (goals[0].status !== 'active') {
        res.status(409).json({ error: 'goal_not_active' });
        return;
      }
      if (outsideGoal(logged_for, goals[0])) {
        res.status(400).json(OUTSIDE_GOAL_DATES);
        return;
      }
      if (logged_unit && !(await canLogInUnit(goals[0].category_id, goals[0].unit, logged_unit))) {
        res.status(400).json({ error: 'Unit cannot be converted for this goal type' });
        return;
      }

      const result = await pool.query(
        `INSERT INTO progress_entries (goal_id, value, logged_for, note, logged_unit, logged_value)
         SELECT g.id, $2::numeric, $3::date, $4::varchar, $5::varchar, $6::numeric
         FROM goals g
         WHERE g.id = $1 AND g.user_id = $7 AND g.status = 'active'
         RETURNING *`,
        [goal_id, value, logged_for, note ?? null, logged_unit ?? null, logged_value ?? null, me.id],
      );
      if (result.rows.length === 0) {
        // Gone or deactivated since the check above
        res.status(409).json({ error: 'goal_not_active' });
        return;
      }
      metrics.progressEntries.inc();
      // Milestones and the lapse pause: fire and forget, a failure never fails the log
      void (async () => {
        await onProgressLogged({ userId: me.id, goalId: goal_id, entryId: result.rows[0].id, value });
      })().catch((err) => log.error({ err, userId: me.id, goalId: goal_id }, 'progress notification hook failed'));
      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

// PUT /api/progress/:id — only entries of my own goals
router.put(
  '/:id',
  progressEditLimiter,
  validate(updateProgressSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const fields = req.body as z.infer<typeof updateProgressSchema>;
      const me = memberOf(req);

      // A unit set on an entry must convert to its goal's unit, and a new day must be one of the
      // goal's, as when it is first logged
      if (fields.logged_unit || fields.logged_for !== undefined) {
        const { rows: goals } = await pool.query(
          `SELECT g.unit, g.category_id, ${GOAL_DATE_COLUMNS}, p.logged_for::text AS logged_for
           FROM progress_entries p JOIN goals g ON g.id = p.goal_id
           WHERE p.id = $1 AND g.user_id = $2`,
          [id, me.id],
        );
        if (goals.length === 0) {
          res.status(404).json({ error: 'Progress entry not found' });
          return;
        }
        // An entry already outside the goal (its dates moved) can still be corrected where it is
        const moved = fields.logged_for !== undefined && fields.logged_for !== goals[0].logged_for;
        if (moved && outsideGoal(fields.logged_for!, goals[0])) {
          res.status(400).json(OUTSIDE_GOAL_DATES);
          return;
        }
        if (fields.logged_unit && !(await canLogInUnit(goals[0].category_id, goals[0].unit, fields.logged_unit))) {
          res.status(400).json({ error: 'Unit cannot be converted for this goal type' });
          return;
        }
      }

      const setClauses: string[] = [];
      const values: unknown[] = [];
      let paramIdx = 1;

      if (fields.value !== undefined) {
        setClauses.push(`value = $${paramIdx++}`);
        values.push(fields.value);
      }
      if (fields.logged_for !== undefined) {
        setClauses.push(`logged_for = $${paramIdx++}`);
        values.push(fields.logged_for);
      }
      if (fields.note !== undefined) {
        setClauses.push(`note = $${paramIdx++}`);
        values.push(fields.note);
      }
      if (fields.logged_unit !== undefined) {
        setClauses.push(`logged_unit = $${paramIdx++}`);
        values.push(fields.logged_unit);
      }
      if (fields.logged_value !== undefined) {
        setClauses.push(`logged_value = $${paramIdx++}`);
        values.push(fields.logged_value);
      }

      if (setClauses.length === 0) {
        res.status(400).json({ error: 'No fields to update' });
        return;
      }

      setClauses.push(`updated_at = NOW()`);
      values.push(id, me.id);

      const result = await pool.query(
        `UPDATE progress_entries SET ${setClauses.join(', ')}
         WHERE id = $${paramIdx}
           AND goal_id IN (SELECT id FROM goals WHERE user_id = $${paramIdx + 1})
         RETURNING *`,
        values,
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Progress entry not found' });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /api/progress/:id — only entries of my own goals
router.delete('/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `DELETE FROM progress_entries
       WHERE id = $1 AND goal_id IN (SELECT id FROM goals WHERE user_id = $2)
       RETURNING id`,
      [id, memberOf(req).id],
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Progress entry not found' });
      return;
    }
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
