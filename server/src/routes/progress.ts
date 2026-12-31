import { Router, Request, Response, NextFunction } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool } from '../db/pool';
import { inTransaction } from '../db/transaction';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { goalInMyGroup } from '../services/accessService';
import { canLogInUnit } from '../services/goalTypeService';
import { rebuildReadings } from '../services/readingChain';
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

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'logged_for must be YYYY-MM-DD');
/** A move up or down from the reading before, in logged_unit (or the goal's unit) */
const change = z.number().refine((n) => n !== 0, 'A change cannot be 0');

const createProgressSchema = z
  .object({
    goal_id: z.guid(),
    value: z.number().optional(),
    change: change.optional(),
    logged_for: day,
    note: z.string().max(500).optional(),
    logged_unit: z.string().max(50).optional(),
    logged_value: z.number().optional(),
  })
  .refine((b) => (b.value === undefined) !== (b.change === undefined), 'Give a value or a change')
  .refine((b) => b.change === undefined || b.logged_value === undefined, 'A change has no logged_value');

const updateProgressSchema = z
  .object({
    value: z.number().optional(),
    change: change.optional(),
    logged_for: day.optional(),
    note: z.string().max(500).nullable().optional(),
    logged_unit: z.string().max(50).nullable().optional(),
    logged_value: z.number().nullable().optional(),
  })
  .refine((b) => b.change === undefined || (b.value === undefined && b.logged_value === undefined), 'Give a value or a change');

const ENTRY_COLUMNS = `id, goal_id, value, TO_CHAR(logged_for, 'YYYY-MM-DD') AS logged_for,
              note, logged_unit, logged_value, is_change, created_at, updated_at`;

const BAD_UNIT = { error: 'Unit cannot be converted for this goal type' } as const;

/** What a request that is refused inside its transaction answers with. */
interface Refusal {
  status: number;
  body: object;
}

/** An entry of my goal and what a change to it is checked against, with the goal locked; undefined when not mine. */
async function lockEntry(client: PoolClient, id: string, userId: string) {
  const { rows } = await client.query(
    `SELECT g.id AS goal_id, g.unit, g.category_id, g.goal_type, ${GOAL_DATE_COLUMNS},
            p.logged_for::text AS logged_for, p.is_change
     FROM progress_entries p JOIN goals g ON g.id = p.goal_id
     WHERE p.id = $1 AND g.user_id = $2
     FOR NO KEY UPDATE OF g`,
    [id, userId],
  );
  return rows[0];
}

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
      `SELECT ${ENTRY_COLUMNS}
       FROM progress_entries WHERE goal_id = $1 ORDER BY logged_for DESC, created_at DESC`,
      [goal_id],
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/progress — only onto my own goals (the INSERT selects from the goal row, so it
// inserts nothing when the goal is not mine). A latest-reading goal takes a reading (`value`) or a
// `change` from the reading before it; the goal is locked while its readings are worked out.
router.post(
  '/',
  validate(createProgressSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body as z.infer<typeof createProgressSchema>;
      const { goal_id, logged_for, note } = body;
      const me = memberOf(req);

      const saved = await inTransaction(async (client): Promise<Refusal | { entry: Record<string, unknown> }> => {
        const { rows: goals } = await client.query(
          `SELECT g.status, g.unit, g.category_id, g.goal_type, g.start_value, ${GOAL_DATE_COLUMNS}
           FROM goals g WHERE g.id = $1 AND g.user_id = $2 FOR NO KEY UPDATE OF g`,
          [goal_id, me.id],
        );
        const goal = goals[0];
        if (!goal) return { status: 404, body: { error: 'Goal not found' } };
        // A goal waiting for approval (or refused) cannot be logged
        if (goal.status !== 'active') return { status: 409, body: { error: 'goal_not_active' } };
        if (outsideGoal(logged_for, goal)) return { status: 400, body: OUTSIDE_GOAL_DATES };
        const isChange = body.change !== undefined;
        if (isChange && (goal.goal_type !== 'measurement' || goal.start_value === null)) {
          return { status: 400, body: { error: 'Only a latest reading goal with a start value takes a change' } };
        }
        if (body.logged_unit && !(await canLogInUnit(goal.category_id, goal.unit, body.logged_unit, client))) {
          return { status: 400, body: BAD_UNIT };
        }

        const { rows } = await client.query(
          `INSERT INTO progress_entries (goal_id, value, logged_for, note, logged_unit, logged_value, is_change)
           SELECT g.id, $2::numeric, $3::date, $4::varchar, $5::varchar, $6::numeric, $8::boolean
           FROM goals g
           WHERE g.id = $1 AND g.user_id = $7 AND g.status = 'active'
           RETURNING ${ENTRY_COLUMNS}`,
          [
            goal_id,
            body.value ?? goal.start_value, // a change's reading is worked out below
            logged_for,
            note ?? null,
            body.logged_unit ?? (isChange ? goal.unit : null),
            body.change ?? body.logged_value ?? null,
            me.id,
            isChange,
          ],
        );
        // Gone or deactivated since the check above
        if (rows.length === 0) return { status: 409, body: { error: 'goal_not_active' } };
        return { entry: goal.goal_type === 'measurement' ? await settle(client, goal_id, rows[0]) : rows[0] };
      });
      if (!('entry' in saved)) {
        res.status(saved.status).json(saved.body);
        return;
      }

      const { entry } = saved;
      metrics.progressEntries.inc();
      // Milestones and the lapse pause: fire and forget, a failure never fails the log
      void (async () => {
        await onProgressLogged({ userId: me.id, goalId: goal_id, entryId: entry.id as string, value: Number(entry.value) });
      })().catch((err) => log.error({ err, userId: me.id, goalId: goal_id }, 'progress notification hook failed'));
      res.status(201).json(entry);
    } catch (err) {
      next(err);
    }
  },
);

/** Works the goal's readings out again and answers `entry` with the reading it ends up at. */
async function settle(client: PoolClient, goalId: string, entry: Record<string, unknown>) {
  await rebuildReadings(client, goalId);
  if (!entry.is_change) return entry;
  const { rows } = await client.query(`SELECT ${ENTRY_COLUMNS} FROM progress_entries WHERE id = $1`, [entry.id]);
  return rows[0];
}

// PUT /api/progress/:id — only entries of my own goals. An entry stays what it was logged as: a
// change is edited with `change`, anything else with `value`.
router.put(
  '/:id',
  progressEditLimiter,
  validate(updateProgressSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const fields = req.body as z.infer<typeof updateProgressSchema>;
      const me = memberOf(req);

      const setClauses: string[] = [];
      const values: unknown[] = [];
      const set = (column: string, value: unknown) => {
        values.push(value);
        setClauses.push(`${column} = $${values.length}`);
      };
      if (fields.value !== undefined) set('value', fields.value);
      if (fields.logged_for !== undefined) set('logged_for', fields.logged_for);
      if (fields.note !== undefined) set('note', fields.note);
      if (fields.logged_unit !== undefined) set('logged_unit', fields.logged_unit);
      if (fields.logged_value !== undefined) set('logged_value', fields.logged_value);
      if (fields.change !== undefined) set('logged_value', fields.change);
      if (setClauses.length === 0) {
        res.status(400).json({ error: 'No fields to update' });
        return;
      }

      const saved = await inTransaction(async (client): Promise<Refusal | { entry: Record<string, unknown> }> => {
        const goal = await lockEntry(client, id, me.id);
        if (!goal) return { status: 404, body: { error: 'Progress entry not found' } };
        if (!goal.is_change && fields.change !== undefined) {
          return { status: 400, body: { error: 'This entry is not a change' } };
        }
        if (goal.is_change && (fields.value !== undefined || fields.logged_value !== undefined || fields.logged_unit === null)) {
          return { status: 400, body: { error: 'This entry is a change: edit it with change and logged_unit' } };
        }
        // An entry already outside the goal (its dates moved) can still be corrected where it is
        const moved = fields.logged_for !== undefined && fields.logged_for !== goal.logged_for;
        if (moved && outsideGoal(fields.logged_for!, goal)) return { status: 400, body: OUTSIDE_GOAL_DATES };
        // A unit set on an entry must convert to its goal's unit, as when it is first logged
        if (fields.logged_unit && !(await canLogInUnit(goal.category_id, goal.unit, fields.logged_unit, client))) {
          return { status: 400, body: BAD_UNIT };
        }

        const { rows } = await client.query(
          `UPDATE progress_entries SET ${setClauses.join(', ')}, updated_at = NOW()
           WHERE id = $${values.length + 1}
             AND goal_id IN (SELECT id FROM goals WHERE user_id = $${values.length + 2})
           RETURNING ${ENTRY_COLUMNS}`,
          [...values, id, me.id],
        );
        // Deleted since it was looked up
        if (rows.length === 0) return { status: 404, body: { error: 'Progress entry not found' } };
        return { entry: goal.goal_type === 'measurement' ? await settle(client, goal.goal_id, rows[0]) : rows[0] };
      });
      if ('entry' in saved) res.json(saved.entry);
      else res.status(saved.status).json(saved.body);
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /api/progress/:id — only entries of my own goals
router.delete('/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params;
    const me = memberOf(req);
    const deleted = await inTransaction(async (client) => {
      const goal = await lockEntry(client, id, me.id);
      if (!goal) return false;
      const { rowCount } = await client.query(
        `DELETE FROM progress_entries
         WHERE id = $1 AND goal_id IN (SELECT id FROM goals WHERE user_id = $2)`,
        [id, me.id],
      );
      if (goal.goal_type === 'measurement') await rebuildReadings(client, goal.goal_id);
      return !!rowCount;
    });
    if (!deleted) {
      res.status(404).json({ error: 'Progress entry not found' });
      return;
    }
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
