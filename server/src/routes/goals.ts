import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { categoryInMyGroup, resolveReadableUserId } from '../services/accessService';

const router = Router();

// user_id is accepted (old clients still send it) but ignored: goals are always created for
// the signed-in member.
const createGoalSchema = z
  .object({
    user_id: z.string().optional(),
    category_id: z.guid().optional(),
    period_key: z.string().regex(/^\d{4}-\d{2}$/),
    title: z.string().max(255).default(''),
    target_value: z.number().positive(),
    unit: z.string().min(1).max(50),
    frequency_type: z.enum(['total', 'daily', 'weekly']),
    goal_type: z.enum(['accumulation', 'measurement']).default('accumulation'),
    start_value: z.number().positive().optional(),
  })
  .refine(
    (data) => data.goal_type !== 'measurement' || data.start_value !== undefined,
    { message: 'start_value is required for measurement goals', path: ['start_value'] },
  );

const updateGoalSchema = z.object({
  title: z.string().max(255).optional(),
  target_value: z.number().positive().optional(),
  unit: z.string().min(1).max(50).optional(),
  frequency_type: z.enum(['total', 'daily', 'weekly']).optional(),
  goal_type: z.enum(['accumulation', 'measurement']).optional(),
  start_value: z.number().positive().nullable().optional(),
  category_id: z.guid().nullable().optional(),
});

const copyGoalsSchema = z.object({
  user_id: z.string().optional(), // ignored, see createGoalSchema
  from_period_key: z.string().regex(/^\d{4}-\d{2}$/),
  to_period_key: z.string().regex(/^\d{4}-\d{2}$/),
});

// GET /api/goals?user_id=&period_key= — user_id defaults to me; anyone in my group is readable
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { period_key } = req.query;
    if (!period_key || typeof period_key !== 'string') {
      res.status(400).json({ error: 'period_key query parameter is required' });
      return;
    }
    const userId = await resolveReadableUserId(memberOf(req), req.query.user_id);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const result = await pool.query(
      `SELECT g.*, c.name AS category_name, c.icon AS category_icon
       FROM goals g
       LEFT JOIN categories c ON g.category_id = c.id
       WHERE g.user_id = $1 AND g.period_key = $2
       ORDER BY g.created_at ASC`,
      [userId, period_key],
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/goals/copy-from-previous — must come BEFORE /:id routes
router.post(
  '/copy-from-previous',
  validate(copyGoalsSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { from_period_key, to_period_key } = req.body as z.infer<typeof copyGoalsSchema>;
      const me = memberOf(req);

      // Fetch my goals from the source period
      const source = await pool.query(
        `SELECT * FROM goals WHERE user_id = $1 AND period_key = $2 AND is_archived = FALSE`,
        [me.id, from_period_key],
      );

      const goals = source.rows;
      let copied = 0;

      for (const goal of goals) {
        await pool.query(
          `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            me.id,
            goal.category_id,
            to_period_key,
            goal.title,
            goal.target_value,
            goal.unit,
            goal.frequency_type,
            goal.goal_type,
            goal.start_value,
          ],
        );
        copied++;
      }

      res.status(201).json({ copied });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/goals
router.post(
  '/',
  validate(createGoalSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value } =
        req.body as z.infer<typeof createGoalSchema>;
      const me = memberOf(req);
      if (category_id && !(await categoryInMyGroup(me, category_id))) {
        res.status(400).json({ error: 'Unknown category' });
        return;
      }
      const result = await pool.query(
        `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [me.id, category_id ?? null, period_key, title, target_value, unit, frequency_type, goal_type, start_value ?? null],
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

// PUT /api/goals/:id — only my own goals
router.put(
  '/:id',
  validate(updateGoalSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const me = memberOf(req);
      const fields = req.body as z.infer<typeof updateGoalSchema>;

      const setClauses: string[] = [];
      const values: unknown[] = [];
      let paramIdx = 1;

      if (fields.title !== undefined) {
        setClauses.push(`title = $${paramIdx++}`);
        values.push(fields.title);
      }
      if (fields.target_value !== undefined) {
        setClauses.push(`target_value = $${paramIdx++}`);
        values.push(fields.target_value);
      }
      if (fields.unit !== undefined) {
        setClauses.push(`unit = $${paramIdx++}`);
        values.push(fields.unit);
      }
      if (fields.frequency_type !== undefined) {
        setClauses.push(`frequency_type = $${paramIdx++}`);
        values.push(fields.frequency_type);
      }
      if (fields.goal_type !== undefined) {
        setClauses.push(`goal_type = $${paramIdx++}`);
        values.push(fields.goal_type);
      }
      if (fields.start_value !== undefined) {
        setClauses.push(`start_value = $${paramIdx++}`);
        values.push(fields.start_value);
      }
      if (fields.category_id !== undefined) {
        if (fields.category_id !== null && !(await categoryInMyGroup(me, fields.category_id))) {
          res.status(400).json({ error: 'Unknown category' });
          return;
        }
        setClauses.push(`category_id = $${paramIdx++}`);
        values.push(fields.category_id);
      }

      if (setClauses.length === 0) {
        res.status(400).json({ error: 'No fields to update' });
        return;
      }

      setClauses.push(`updated_at = NOW()`);
      values.push(id, me.id);

      const result = await pool.query(
        `UPDATE goals SET ${setClauses.join(', ')}
         WHERE id = $${paramIdx} AND user_id = $${paramIdx + 1} RETURNING *`,
        values,
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Goal not found' });
        return;
      }
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /api/goals/:id — only my own goals
router.delete('/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'DELETE FROM goals WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, memberOf(req).id],
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Goal not found' });
      return;
    }
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
