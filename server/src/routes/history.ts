import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../db/pool';
import { getPersonalDashboard } from '../services/dashboardService';
import { memberOf } from '../middleware/requireAuth';
import { resolveReadableUserId } from '../services/accessService';

const router = Router();

// GET /api/history?user_id= — returns distinct period_keys sorted desc.
// user_id defaults to me; anyone in my group is readable.
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = await resolveReadableUserId(memberOf(req), req.query.user_id);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const result = await pool.query(
      `SELECT DISTINCT period_key FROM goals WHERE user_id = $1 AND status = 'active' ORDER BY period_key DESC`,
      [userId],
    );
    res.json(result.rows.map((r: { period_key: string }) => r.period_key));
  } catch (err) {
    next(err);
  }
});

// GET /api/history/:period_key?user_id= — personal dashboard for that period (read-only)
router.get('/:period_key', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { period_key } = req.params;
    const userId = await resolveReadableUserId(memberOf(req), req.query.user_id);
    if (!userId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    // History only holds goals that were really tracked, not ones waiting for or refused approval
    const data = await getPersonalDashboard(userId, period_key, undefined, { activeOnly: true });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
