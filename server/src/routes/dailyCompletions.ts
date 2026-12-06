import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { resolveReadableUserId } from '../services/accessService';
import { metrics } from '../metrics';

const router = Router();

// user_id is accepted (old clients still send it) but ignored: completions are always mine.
const createSchema = z.object({
  user_id: z.string().optional(),
  completed_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

// POST /api/daily-completions — mark a day as done
router.post('/', validate(createSchema), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { completed_date } = req.body as z.infer<typeof createSchema>;

    // Reject future dates
    const today = new Date().toISOString().split('T')[0];
    if (completed_date > today) {
      res.status(400).json({ error: 'Cannot mark a future date as complete' });
      return;
    }

    // Upsert — DO UPDATE with no-op keeps the original row, RETURNING always gives back the row.
    // `xmax = 0` is true only for a row this statement inserted (not one the conflict updated),
    // which is how the metric below counts days newly closed out, not repeat taps.
    const result = await pool.query(
      `INSERT INTO daily_completions (user_id, completed_date)
       VALUES ($1, $2)
       ON CONFLICT (user_id, completed_date)
       DO UPDATE SET created_at = daily_completions.created_at
       RETURNING *, (xmax = 0) AS inserted`,
      [memberOf(req).id, completed_date],
    );

    const { inserted, ...row } = result.rows[0];
    if (inserted === true) metrics.dailyCompletions.inc();
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/daily-completions?completed_date= — unmark a day (only mine; user_id is ignored)
router.delete('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { completed_date } = req.query;
    if (!completed_date || typeof completed_date !== 'string') {
      res.status(400).json({ error: 'completed_date is required' });
      return;
    }

    await pool.query(
      `DELETE FROM daily_completions WHERE user_id = $1 AND completed_date = $2`,
      [memberOf(req).id, completed_date],
    );

    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// GET /api/daily-completions?user_id=&from=&to= — completions in a date range.
// user_id defaults to me; anyone in my group is readable.
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { from, to } = req.query;
    if (!from || typeof from !== 'string' || !to || typeof to !== 'string') {
      res.status(400).json({ error: 'from and to query params are required' });
      return;
    }
    const userId = await resolveReadableUserId(memberOf(req), req.query.user_id);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const result = await pool.query(
      `SELECT completed_date::text FROM daily_completions
       WHERE user_id = $1 AND completed_date >= $2 AND completed_date <= $3
       ORDER BY completed_date ASC`,
      [userId, from, to],
    );

    res.json({ completions: result.rows.map((r: { completed_date: string }) => r.completed_date) });
  } catch (err) {
    next(err);
  }
});

export default router;
