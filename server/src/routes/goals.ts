import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { resolveReadableUserId } from '../services/accessService';
import { resolveGoalType } from '../services/goalTypeService';

const router = Router();

// user_id is accepted (old clients still send it) but ignored: goals are always created for
// the signed-in member. goal_type is accepted too and ignored: the goal type decides it.
const createGoalSchema = z.object({
  user_id: z.string().optional(),
  category_id: z.guid(),
  period_key: z.string().regex(/^\d{4}-\d{2}$/),
  title: z.string().max(255).default(''),
  target_value: z.number().positive(),
  unit: z.string().min(1).max(50),
  frequency_type: z.enum(['total', 'daily', 'weekly']),
  start_value: z.number().positive().optional(),
});

const updateGoalSchema = z.object({
  title: z.string().max(255).optional(),
  target_value: z.number().positive().optional(),
  unit: z.string().min(1).max(50).optional(),
  frequency_type: z.enum(['total', 'daily', 'weekly']).optional(),
  start_value: z.number().positive().nullable().optional(),
  category_id: z.guid().nullable().optional(),
});

const copyGoalsSchema = z.object({
  user_id: z.string().optional(), // ignored, see createGoalSchema
  from_period_key: z.string().regex(/^\d{4}-\d{2}$/),
  to_period_key: z.string().regex(/^\d{4}-\d{2}$/),
});

const START_VALUE_REQUIRED = 'start_value is required for measurement goals';

/** The 400 for a type or unit the caller may not use. */
function unknownTypeError(status: 'unknown_category' | 'unknown_unit'): string {
  return status === 'unknown_category' ? 'Unknown category' : 'Unknown unit for this goal type';
}

// GET /api/goals?user_id=&period_key= — user_id defaults to me; anyone in my group is readable.
// Goals waiting for approval (or refused) are private to their owner.
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { period_key } = req.query;
    if (!period_key || typeof period_key !== 'string') {
      res.status(400).json({ error: 'period_key query parameter is required' });
      return;
    }
    const me = memberOf(req);
    const userId = await resolveReadableUserId(me, req.query.user_id);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const result = await pool.query(
      `SELECT g.*, c.name AS category_name, c.icon AS category_icon
       FROM goals g
       LEFT JOIN categories c ON g.category_id = c.id
       WHERE g.user_id = $1 AND g.period_key = $2${userId === me.id ? '' : " AND g.status = 'active'"}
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

      // Only active goals whose type and unit are still approved carry over: a waiting or refused
      // goal has nothing to continue, and a type or unit that was rejected since cannot be used
      const source = await pool.query(
        `SELECT g.* FROM goals g
         JOIN categories c ON c.id = g.category_id AND c.status = 'approved'
         WHERE g.user_id = $1 AND g.period_key = $2 AND g.is_archived = FALSE AND g.status = 'active'
           AND EXISTS (SELECT 1 FROM category_units cu
                       WHERE cu.category_id = g.category_id AND lower(cu.name) = lower(g.unit)
                         AND cu.status = 'approved')
         ORDER BY g.created_at ASC`,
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

// POST /api/goals — the unit must belong to the goal type, which also decides goal_type. A goal on
// my own pending type or unit is created 'pending': it shows for me, but cannot be logged yet.
router.post(
  '/',
  validate(createGoalSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { category_id, period_key, title, target_value, unit, frequency_type, start_value } =
        req.body as z.infer<typeof createGoalSchema>;
      const me = memberOf(req);

      const resolved = await resolveGoalType(me, category_id, unit, { allowOwnPending: true });
      if (resolved.status !== 'ok') {
        res.status(400).json({ error: unknownTypeError(resolved.status) });
        return;
      }
      if (resolved.category.goal_type === 'measurement' && start_value === undefined) {
        res.status(400).json({ error: START_VALUE_REQUIRED });
        return;
      }

      const result = await pool.query(
        `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          me.id,
          resolved.category.id,
          period_key,
          title,
          target_value,
          resolved.unit,
          frequency_type,
          resolved.category.goal_type,
          start_value ?? null,
          resolved.goalStatus,
        ],
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

// PUT /api/goals/:id — only my own goals. Changing the type or unit moves the goal: the new pair
// must be approved, the goal takes the new type's goal_type and becomes active (this is how a
// refused goal is "moved to a type").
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
      const set = (column: string, value: unknown) => {
        setClauses.push(`${column} = $${paramIdx++}`);
        values.push(value);
      };

      // Does this update move the goal to another type or unit?
      let move: { categoryId: string; unit: string; goalType: string } | null = null;
      let plainUnit = fields.unit; // the unit to store when there is no type to check it against
      let startValue = fields.start_value;
      if (fields.category_id !== undefined || fields.unit !== undefined) {
        const { rows } = await pool.query(
          'SELECT category_id, unit, start_value FROM goals WHERE id = $1 AND user_id = $2',
          [id, me.id],
        );
        if (rows.length === 0) {
          res.status(404).json({ error: 'Goal not found' });
          return;
        }
        const current = rows[0];
        const categoryId = fields.category_id !== undefined ? fields.category_id : current.category_id;
        const unit: string = fields.unit ?? current.unit;

        if (categoryId === null) {
          if (current.category_id !== null) {
            res.status(400).json({ error: 'A goal needs a goal type' });
            return;
          }
          // A legacy goal without a type: nothing to check the unit against
        } else if (
          categoryId !== current.category_id ||
          unit.toLowerCase() !== String(current.unit).toLowerCase()
        ) {
          const resolved = await resolveGoalType(me, categoryId, unit, { allowOwnPending: false });
          if (resolved.status !== 'ok') {
            res.status(400).json({ error: unknownTypeError(resolved.status) });
            return;
          }
          startValue = startValue !== undefined ? startValue : (current.start_value ?? null);
          if (resolved.category.goal_type === 'measurement' && startValue === null) {
            res.status(400).json({ error: START_VALUE_REQUIRED });
            return;
          }
          move = { categoryId: resolved.category.id, unit: resolved.unit, goalType: resolved.category.goal_type };
        } else {
          plainUnit = undefined; // same type and unit: leave the goal (and its status) alone
        }
      }

      if (fields.title !== undefined) set('title', fields.title);
      if (fields.target_value !== undefined) set('target_value', fields.target_value);
      if (fields.frequency_type !== undefined) set('frequency_type', fields.frequency_type);
      if (fields.start_value !== undefined) set('start_value', fields.start_value);
      if (move) {
        set('category_id', move.categoryId);
        set('unit', move.unit);
        set('goal_type', move.goalType);
        setClauses.push(`status = 'active'`);
      } else if (plainUnit !== undefined) {
        set('unit', plainUnit);
      }

      if (setClauses.length === 0) {
        // Only possible when the body held nothing but an unchanged type and unit
        const unchanged = fields.category_id !== undefined || fields.unit !== undefined;
        const current = unchanged
          ? await pool.query('SELECT * FROM goals WHERE id = $1 AND user_id = $2', [id, me.id])
          : null;
        if (current && current.rows.length > 0) {
          res.json(current.rows[0]);
          return;
        }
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
