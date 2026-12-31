import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import { pool } from '../db/pool';
import { goalReadLimiter, goalWriteLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { isUuid, resolveReadableUserId, seasonInMyGroup } from '../services/accessService';
import {
  GOAL_DATE_COLUMNS,
  PERIOD_KEY,
  isIsoDay,
  monthBounds,
  oneMonthGoalSql,
  overlapsSql,
  planGoalOf,
} from '../services/goalDates';
import type { PlanRow } from '../services/goalDates';
import { carriedSchedule } from '../services/goalSchedule';
import { acceptSchedule, refitSchedule, scheduleSchema } from '../services/scheduleRules';
import { resolveGoalType } from '../services/goalTypeService';
import { appToday } from '../services/appClock';
import { ownsBigGoal } from '../services/bigGoalService';
import { getRecentPace } from '../services/recentPaceService';
import { inTransaction } from '../db/transaction';
import { rebuildReadings } from '../services/readingChain';

const router = Router();

const periodKey = z.string().regex(PERIOD_KEY, 'Must be a month written YYYY-MM');
export const goalDay = z
  .string()
  .refine(isIsoDay, 'Must be a date written YYYY-MM-DD')
  .refine((d) => d >= '2000-01-01' && d <= '2100-12-31', 'Must be between 2000 and 2100');

/** Why `start` to `end` cannot be a goal's dates, or null when they can. */
function datesError(start: string, end: string): string | null {
  if (end < start) return 'The end date is before the start date';
  // Text comparison of YYYY-MM-DD: the same day five years on is already too far
  const fiveYearsOn = `${Number(start.slice(0, 4)) + 5}${start.slice(4)}`;
  return end >= fiveYearsOn ? 'A goal can run for at most 5 years' : null;
}

// user_id is accepted (old clients still send it) but ignored: goals are always created for
// the signed-in member. goal_type is accepted too and ignored: the goal type decides it.
// The goal's dates come from exactly one of: period_key (that month), start_date and end_date, or
// season_id (the season's dates).
export const createGoalSchema = z
  .object({
    user_id: z.string().optional(),
    category_id: z.guid(),
    period_key: periodKey.optional(),
    start_date: goalDay.optional(),
    end_date: goalDay.optional(),
    season_id: z.guid().optional(),
    title: z.string().max(255).default(''),
    target_value: z.number().positive(),
    unit: z.string().min(1).max(50),
    frequency_type: z.enum(['total', 'daily', 'weekly']),
    start_value: z.number().positive().optional(),
    schedule: scheduleSchema.optional(),
    big_goal_id: z.guid().optional(),
  })
  .superRefine((goal, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    const ownDates = goal.start_date !== undefined || goal.end_date !== undefined;
    const ways = [goal.period_key !== undefined, ownDates, goal.season_id !== undefined].filter(Boolean).length;
    if (ways !== 1) return fail('Give one of period_key, start_date and end_date, or season_id');
    if (!ownDates) return;
    if (!goal.start_date || !goal.end_date) return fail('Give both start_date and end_date');
    const error = datesError(goal.start_date, goal.end_date);
    if (error) fail(error);
  });

const updateGoalSchema = z.object({
  title: z.string().max(255).optional(),
  target_value: z.number().positive().optional(),
  unit: z.string().min(1).max(50).optional(),
  frequency_type: z.enum(['total', 'daily', 'weekly']).optional(),
  start_value: z.number().positive().nullable().optional(),
  category_id: z.guid().nullable().optional(),
  start_date: goalDay.optional(),
  end_date: goalDay.optional(),
  /** A season sets the dates; null takes the goal off its season and keeps them */
  season_id: z.guid().nullable().optional(),
  /** How the work is spread over the dates; null = steady */
  schedule: scheduleSchema.optional(),
  /** null takes the goal off its big goal */
  big_goal_id: z.guid().nullable().optional(),
});

const copyGoalsSchema = z.object({
  user_id: z.string().optional(), // ignored, see createGoalSchema
  from_period_key: periodKey,
  to_period_key: periodKey,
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

/** A stored goal as PUT reads it. */
interface CurrentGoal extends PlanRow {
  /** Something was logged as a change, not a reading */
  has_changes: boolean;
  category_id: string | null;
  unit: string;
}

/** The columns a schedule has to fit. */
const PLAN_FIELDS = ['start_date', 'end_date', 'target_value', 'frequency_type', 'goal_type', 'start_value'] as const;

const START_VALUE_REQUIRED = 'start_value is required for measurement goals';
const UNKNOWN_BIG_GOAL = 'Unknown big goal';

/** SQL: the goal's big goal when that is not achieved, which a copy into a new month keeps. */
const OPEN_BIG_GOAL =
  '(SELECT b.id FROM big_goals b WHERE b.id = g.big_goal_id AND b.achieved_on IS NULL) AS open_big_goal_id';

/** The 400 for a type or unit the caller may not use. */
function unknownTypeError(status: 'unknown_category' | 'unknown_unit'): string {
  return status === 'unknown_category' ? 'Unknown category' : 'Unknown unit for this goal type';
}

// GET /api/goals?user_id=&period_key= — the goals that run in that month. user_id defaults to me;
// anyone in my group is readable. Goals waiting for approval (or refused) are private to their owner.
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { period_key } = req.query;
    if (typeof period_key !== 'string' || !PERIOD_KEY.test(period_key)) {
      res.status(400).json({ error: 'period_key query parameter must be YYYY-MM' });
      return;
    }
    const me = memberOf(req);
    const userId = await resolveReadableUserId(me, req.query.user_id);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const result = await pool.query(
      `SELECT g.*, ${GOAL_DATE_COLUMNS}, c.name AS category_name, c.icon AS category_icon
       FROM goals g
       LEFT JOIN categories c ON g.category_id = c.id
       WHERE g.user_id = $1 AND ${overlapsSql('$2', '$3')}${userId === me.id ? '' : " AND g.status = 'active'"}
       ORDER BY g.created_at ASC`,
      [userId, monthBounds(period_key).first, monthBounds(period_key).last],
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/goals/recent-pace?category_id= : my daily average in a goal type, for the goal workshop
router.get('/recent-pace', goalReadLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { category_id } = req.query;
    if (!isUuid(category_id)) {
      res.status(400).json({ error: 'category_id must be a goal type id' });
      return;
    }
    const pace = await getRecentPace(memberOf(req), category_id);
    if (!pace) {
      res.status(404).json({ error: 'Goal type not found' });
      return;
    }
    res.json(pace);
  } catch (err) {
    next(err);
  }
});

// POST /api/goals/copy-from-previous — must come BEFORE /:id routes
router.post(
  '/copy-from-previous',
  goalWriteLimiter,
  validate(copyGoalsSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { from_period_key, to_period_key } = req.body as z.infer<typeof copyGoalsSchema>;
      const me = memberOf(req);

      // Only one-month goals are copied; a longer one is still running or has its own dates.
      // Only active goals whose type and unit are still approved carry over: a waiting or refused
      // goal has nothing to continue, and a type or unit that was rejected since cannot be used
      const source = await pool.query(
        `SELECT g.*, ${OPEN_BIG_GOAL} FROM goals g
         JOIN categories c ON c.id = g.category_id AND c.status = 'approved'
         WHERE g.user_id = $1 AND ${oneMonthGoalSql('$2')} AND g.is_archived = FALSE AND g.status = 'active'
           AND EXISTS (SELECT 1 FROM category_units cu
                       WHERE cu.category_id = g.category_id AND lower(cu.name) = lower(g.unit)
                         AND cu.status = 'approved')
         ORDER BY g.created_at ASC`,
        [me.id, monthBounds(from_period_key).first],
      );

      const goals = source.rows;
      let copied = 0;

      for (const goal of goals) {
        await pool.query(
          `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value, schedule, big_goal_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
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
            carriedSchedule(goal.schedule),
            goal.open_big_goal_id ?? null,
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
// none; refused (409) when I already have a goal of that type for this month, which also makes a
// double tap harmless. Only one-month goals count on both sides: a longer goal is neither carried
// over nor in the way.
router.post(
  '/carry-over',
  goalWriteLimiter,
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
                  g.schedule, c.name AS category_name, c.goal_type AS type_goal_type, cu.name AS unit_name,
                  (g.status = 'active' AND g.is_archived = FALSE
                   AND c.status = 'approved' AND cu.id IS NOT NULL) AS carryable,
                  ${OPEN_BIG_GOAL}
           FROM goals g
           LEFT JOIN categories c ON c.id = g.category_id AND c.group_id = $3
           LEFT JOIN category_units cu ON cu.category_id = c.id AND lower(cu.name) = lower(g.unit)
                                      AND cu.status = 'approved'
           WHERE g.id = ANY($1::uuid[]) AND g.user_id = $2 AND ${oneMonthGoalSql('$4')}`,
          [picks.map((p) => p.from_goal_id), me.id, me.group_id, `${lastPeriod}-01`],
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
           WHERE g.user_id = $1 AND ${oneMonthGoalSql('$2')} AND g.category_id = ANY($3::uuid[])
           ORDER BY c.name`,
          [me.id, `${thisPeriod}-01`, categoryIds],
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
            `INSERT INTO goals AS g (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value, schedule, big_goal_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             RETURNING *, ${GOAL_DATE_COLUMNS}`,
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
              carriedSchedule(src.schedule),
              src.open_big_goal_id ?? null,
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

/** The first and last day a new goal asks for; null for a season that is not my group's. */
async function newGoalDates(
  me: ReturnType<typeof memberOf>,
  goal: z.infer<typeof createGoalSchema>,
): Promise<{ start: string; end: string; seasonId: string | null } | null> {
  if (goal.season_id) {
    const season = await seasonInMyGroup(me, goal.season_id);
    return season && { start: season.start_date, end: season.end_date, seasonId: season.id };
  }
  if (goal.period_key) {
    const { first, last } = monthBounds(goal.period_key);
    return { start: first, end: last, seasonId: null };
  }
  return { start: goal.start_date!, end: goal.end_date!, seasonId: null };
}

/**
 * Creates one goal for `me` from an already validated body, for POST /api/goals and for the
 * smaller goals made with a big goal. `db` is that request's transaction, when there is one.
 */
export async function createGoal(
  db: Pick<PoolClient, 'query'>,
  me: ReturnType<typeof memberOf>,
  body: z.infer<typeof createGoalSchema>,
): Promise<{ goal: Record<string, unknown> } | { error: string }> {
  const { category_id, title, target_value, unit, frequency_type, start_value, big_goal_id } = body;

  const resolved = await resolveGoalType(me, category_id, unit, { allowOwnPending: true });
  if (resolved.status !== 'ok') return { error: unknownTypeError(resolved.status) };
  if (resolved.category.goal_type === 'measurement' && start_value === undefined) {
    return { error: START_VALUE_REQUIRED };
  }

  const dates = await newGoalDates(me, body);
  if (!dates) return { error: 'Unknown season' };
  if (big_goal_id && !(await ownsBigGoal(db, me.id, big_goal_id))) return { error: UNKNOWN_BIG_GOAL };

  const accepted = acceptSchedule({
    start_date: dates.start,
    end_date: dates.end,
    frequency_type,
    goal_type: resolved.category.goal_type,
    target_value,
    start_value: start_value ?? null,
    schedule: body.schedule ?? null,
  });
  if ('error' in accepted) return { error: accepted.error };

  const result = await db.query(
    `INSERT INTO goals AS g (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value, status, start_date, end_date, season_id, schedule, big_goal_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
     RETURNING *, ${GOAL_DATE_COLUMNS}`,
    [
      me.id,
      resolved.category.id,
      dates.start.slice(0, 7),
      title,
      target_value,
      resolved.unit,
      frequency_type,
      resolved.category.goal_type,
      start_value ?? null,
      resolved.goalStatus,
      dates.start,
      dates.end,
      dates.seasonId,
      accepted.schedule,
      big_goal_id ?? null,
    ],
  );
  return { goal: result.rows[0] };
}

// POST /api/goals — the unit must belong to the goal type, which also decides goal_type. A goal on
// my own pending type or unit is created 'pending': it shows for me, but cannot be logged yet.
router.post(
  '/',
  goalWriteLimiter,
  validate(createGoalSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await createGoal(pool, memberOf(req), req.body as z.infer<typeof createGoalSchema>);
      if ('error' in created) {
        res.status(400).json({ error: created.error });
        return;
      }
      res.status(201).json(created.goal);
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
  goalWriteLimiter,
  validate(updateGoalSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const me = memberOf(req);
      const fields = req.body as z.infer<typeof updateGoalSchema>;
      const newDates = fields.start_date !== undefined || fields.end_date !== undefined;
      if (fields.season_id && newDates) {
        res.status(400).json({ error: 'Give a season or dates, not both' });
        return;
      }

      const setClauses: string[] = [];
      const values: unknown[] = [];
      let paramIdx = 1;
      // What the update changes, by column
      const changed: Record<string, unknown> = {};
      const set = (column: string, value: unknown) => {
        changed[column] = value;
        setClauses.push(`${column} = $${paramIdx++}`);
        values.push(value);
      };

      // The goal as it is now, read once and only when a check needs it
      let loaded: Promise<CurrentGoal | undefined> | undefined;
      const currentGoal = () =>
        (loaded ??= pool
          .query<CurrentGoal>(
            `SELECT g.category_id, g.unit, g.start_value, g.schedule, g.frequency_type, g.goal_type, g.target_value,
                    EXISTS (SELECT 1 FROM progress_entries pe WHERE pe.goal_id = g.id AND pe.is_change) AS has_changes,
                    ${GOAL_DATE_COLUMNS}
             FROM goals g WHERE g.id = $1 AND g.user_id = $2`,
            [id, me.id],
          )
          .then(({ rows }) => rows[0]));

      // Does this update move the goal to another type or unit?
      let move: { categoryId: string; unit: string; goalType: string } | null = null;
      let plainUnit = fields.unit; // the unit to store when there is no type to check it against
      let startValue = fields.start_value;
      if (fields.category_id !== undefined || fields.unit !== undefined) {
        const current = await currentGoal();
        if (!current) {
          res.status(404).json({ error: 'Goal not found' });
          return;
        }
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
          // Its readings are in its unit, and its changes convert with its type's rates
          if (current.has_changes) {
            res.status(400).json({ error: 'This goal has changes logged, so its type and unit stay' });
            return;
          }
          const resolved = await resolveGoalType(me, categoryId, unit, { allowOwnPending: false });
          if (resolved.status !== 'ok') {
            res.status(400).json({ error: unknownTypeError(resolved.status) });
            return;
          }
          startValue = startValue !== undefined ? startValue : (current.start_value != null ? Number(current.start_value) : null);
          if (resolved.category.goal_type === 'measurement' && startValue === null) {
            res.status(400).json({ error: START_VALUE_REQUIRED });
            return;
          }
          move = { categoryId: resolved.category.id, unit: resolved.unit, goalType: resolved.category.goal_type };
        } else {
          plainUnit = undefined; // same type and unit: leave the goal (and its status) alone
        }
      }

      // The goal's dates: a season's, or ones set by hand, which take it off its season
      if (fields.season_id) {
        const season = await seasonInMyGroup(me, fields.season_id);
        if (!season) {
          res.status(400).json({ error: 'Unknown season' });
          return;
        }
        set('season_id', season.id);
        set('start_date', season.start_date);
        set('end_date', season.end_date);
      } else {
        let detach = fields.season_id === null;
        if (newDates) {
          const current = await currentGoal();
          if (!current) {
            res.status(404).json({ error: 'Goal not found' });
            return;
          }
          const start = fields.start_date ?? current.start_date;
          const end = fields.end_date ?? current.end_date;
          // Sending the dates a goal already has changes nothing, its season included
          if (start !== current.start_date || end !== current.end_date) {
            const error = datesError(start, end);
            if (error) {
              res.status(400).json({ error });
              return;
            }
            set('start_date', start);
            set('end_date', end);
            detach = true;
          }
        }
        if (detach) set('season_id', null);
      }

      if (fields.big_goal_id !== undefined) {
        if (fields.big_goal_id && !(await ownsBigGoal(pool, me.id, fields.big_goal_id))) {
          res.status(400).json({ error: UNKNOWN_BIG_GOAL });
          return;
        }
        set('big_goal_id', fields.big_goal_id);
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

      // The schedule is checked against, or trimmed to, the goal as it will be
      const reshapes = PLAN_FIELDS.some((column) => column in changed);
      if (fields.schedule !== undefined || reshapes) {
        const current = await currentGoal();
        if (!current) {
          res.status(404).json({ error: 'Goal not found' });
          return;
        }
        const before = planGoalOf(current);
        const after = planGoalOf({
          ...current,
          ...Object.fromEntries(PLAN_FIELDS.filter((c) => c in changed).map((c) => [c, changed[c]])),
        });
        if (fields.schedule !== undefined) {
          const accepted = acceptSchedule({ ...after, schedule: fields.schedule });
          if ('error' in accepted) {
            res.status(400).json({ error: accepted.error });
            return;
          }
          set('schedule', accepted.schedule);
        } else if (before.schedule) {
          set('schedule', refitSchedule(before, after));
        }
      }

      if (setClauses.length === 0) {
        // Only possible when the body held nothing but an unchanged type, unit or dates
        const unchanged = fields.category_id !== undefined || fields.unit !== undefined || newDates;
        const current = unchanged
          ? await pool.query(
              `SELECT g.*, ${GOAL_DATE_COLUMNS} FROM goals g WHERE g.id = $1 AND g.user_id = $2`,
              [id, me.id],
            )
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

      const update = (db: Pick<PoolClient, 'query'>) =>
        db.query(
          `UPDATE goals g SET ${setClauses.join(', ')}
           WHERE g.id = $${paramIdx} AND g.user_id = $${paramIdx + 1} RETURNING *, ${GOAL_DATE_COLUMNS}`,
          values,
        );
      // Changes logged before the first reading count from the start value
      const result =
        'start_value' in changed
          ? await inTransaction(async (client) => {
              const updated = await update(client);
              if (updated.rows.length > 0) await rebuildReadings(client, id);
              return updated;
            })
          : await update(pool);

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
router.delete('/:id', goalWriteLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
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
