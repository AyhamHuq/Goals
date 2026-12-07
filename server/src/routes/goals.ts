import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { resolveReadableUserId } from '../services/accessService';
import { resolveGoalType } from '../services/goalTypeService';
import { appToday } from '../services/appClock';
import { inTransaction } from '../db/transaction';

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

const carryOverSchema = z.object({
  goals: z
    .array(z.object({ from_goal_id: z.guid(), target_value: z.number().positive() }))
    .min(1)
    .max(50)
    .refine((goals) => new Set(goals.map((g) => g.from_goal_id)).size === goals.length, {
      message: 'A goal can only be carried over once',
    }),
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

/** A refusal inside the carry-over transaction: throwing it rolls back, the route turns it into a response. */
class CarryOverRefusal extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

/** The month before the month `today` (YYYY-MM-DD) is in, as YYYY-MM. */
function previousPeriodKey(today: string): string {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
}

// POST /api/goals/carry-over — the "New month" screen: last month's goals become this month's, each
// with the target the member chose. Only my own goals from the month before the current one, and
// only those whose type and unit are still approved, so there is nothing to approve again. All or
// none; refused (409) when I already have a goal of that type this month, which also makes a
// double tap harmless.
router.post(
  '/carry-over',
  validate(carryOverSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { goals: picks } = req.body as z.infer<typeof carryOverSchema>;
      const me = memberOf(req);
      const thisPeriod = appToday().slice(0, 7);
      const lastPeriod = previousPeriodKey(appToday());

      const created = await inTransaction(async (client) => {
        // One carry-over at a time per member: the second of two quick taps waits here, then
        // finds the first one's goals and is refused below
        await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [me.id]);

        const { rows: sources } = await client.query(
          `SELECT g.id, g.category_id, g.title, g.unit, g.frequency_type, g.start_value, g.target_value,
                  c.name AS category_name, c.goal_type AS type_goal_type, cu.name AS unit_name,
                  (g.status = 'active' AND g.is_archived = FALSE
                   AND c.status = 'approved' AND cu.id IS NOT NULL) AS carryable
           FROM goals g
           LEFT JOIN categories c ON c.id = g.category_id AND c.group_id = $3
           LEFT JOIN category_units cu ON cu.category_id = c.id AND lower(cu.name) = lower(g.unit)
                                      AND cu.status = 'approved'
           WHERE g.id = ANY($1::uuid[]) AND g.user_id = $2 AND g.period_key = $4`,
          [picks.map((p) => p.from_goal_id), me.id, me.group_id, lastPeriod],
        );
        const byId = new Map(sources.map((s) => [s.id as string, s]));
        if (picks.some((p) => !byId.has(p.from_goal_id))) {
          throw new CarryOverRefusal(404, 'Goal not found');
        }
        if (sources.some((s) => !s.carryable)) {
          throw new CarryOverRefusal(400, "A goal's type or unit is no longer approved");
        }

        const categoryIds = [...new Set(sources.map((s) => s.category_id as string))];
        const { rows: existing } = await client.query(
          `SELECT DISTINCT c.name FROM goals g JOIN categories c ON c.id = g.category_id
           WHERE g.user_id = $1 AND g.period_key = $2 AND g.category_id = ANY($3::uuid[])
           ORDER BY c.name`,
          [me.id, thisPeriod, categoryIds],
        );
        if (existing.length > 0) {
          throw new CarryOverRefusal(409, `You already have a ${existing[0].name} goal this month`);
        }

        const goals = [];
        for (const pick of picks) {
          const src = byId.get(pick.from_goal_id)!;
          let startValue: number | null = null;
          if (src.type_goal_type === 'measurement') {
            // A measurement goal carries on from where last month's readings ended
            const { rows: latest } = await client.query(
              `SELECT value FROM progress_entries WHERE goal_id = $1
               ORDER BY logged_for DESC, created_at DESC LIMIT 1`,
              [src.id],
            );
            const from = latest[0]?.value ?? src.start_value;
            if (from == null) throw new CarryOverRefusal(400, START_VALUE_REQUIRED);
            startValue = parseFloat(from);
          }
          const { rows } = await client.query(
            `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING *`,
            [
              me.id,
              src.category_id,
              thisPeriod,
              src.title,
              pick.target_value,
              src.unit_name,
              src.frequency_type,
              src.type_goal_type,
              startValue,
            ],
          );
          goals.push(rows[0]);
        }
        return goals;
      });

      res.status(201).json(created);
    } catch (err) {
      if (err instanceof CarryOverRefusal) {
        res.status(err.status).json({ error: err.message });
        return;
      }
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
