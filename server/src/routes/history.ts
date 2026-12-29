import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../db/pool';
import { getPersonalDashboard } from '../services/dashboardService';
import { memberOf } from '../middleware/requireAuth';
import { resolveReadableUserId } from '../services/accessService';
import { appToday } from '../services/appClock';
import { PERIOD_KEY } from '../services/goalDates';

const router = Router();

// GET /api/history?user_id= — the months (YYYY-MM) my goals ran in, newest first: every month from
// a goal's first to its last, up to the current one, plus the month a goal planned ahead starts in.
// user_id defaults to me; anyone in my group is readable.
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = await resolveReadableUserId(memberOf(req), req.query.user_id);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const result = await pool.query(
      `SELECT DISTINCT to_char(month, 'YYYY-MM') AS period_key
       FROM goals g,
            generate_series(
              date_trunc('month', g.start_date::timestamp),
              GREATEST(date_trunc('month', g.start_date::timestamp),
                       LEAST(date_trunc('month', g.end_date::timestamp), date_trunc('month', $2::timestamp))),
              INTERVAL '1 month') AS month
       WHERE g.user_id = $1 AND g.status = 'active'
       ORDER BY period_key DESC`,
      [userId, appToday()],
    );
    res.json(result.rows.map((r: { period_key: string }) => r.period_key));
  } catch (err) {
    next(err);
  }
});

// GET /api/history/:period_key?user_id= — personal dashboard for that month (read-only): every goal
// that ran in it, as it stood when the month ended
router.get('/:period_key', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { period_key } = req.params;
    if (!PERIOD_KEY.test(period_key)) {
      res.status(400).json({ error: 'period_key must be YYYY-MM' });
      return;
    }
    const userId = await resolveReadableUserId(memberOf(req), req.query.user_id);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    // History only holds goals that were really tracked, not ones waiting for or refused approval
    const data = await getPersonalDashboard(userId, period_key, undefined, { activeOnly: true, history: true });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
