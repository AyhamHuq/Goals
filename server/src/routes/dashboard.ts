import { Router, Request, Response, NextFunction } from 'express';
import { getPersonalDashboard, getGroupDashboard } from '../services/dashboardService';
import { memberOf } from '../middleware/requireAuth';
import { resolveReadableUserId } from '../services/accessService';

const router = Router();

// GET /api/dashboard/personal?user_id=&period_key= — user_id defaults to me; must be in my group
router.get('/personal', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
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
    const refDate = typeof req.query.reference_date === 'string'
      ? new Date(req.query.reference_date + 'T00:00:00Z')
      : undefined;
    // Goals waiting for (or refused) approval are private to their owner
    const data = await getPersonalDashboard(userId, period_key, refDate, { activeOnly: userId !== me.id });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/dashboard/group?period_key= — always my own group (a group_id param is ignored)
router.get('/group', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { period_key } = req.query;
    if (!period_key || typeof period_key !== 'string') {
      res.status(400).json({ error: 'period_key query parameter is required' });
      return;
    }
    const refDate = typeof req.query.reference_date === 'string'
      ? new Date(req.query.reference_date + 'T00:00:00Z')
      : undefined;
    const data = await getGroupDashboard(memberOf(req).group_id, period_key, refDate);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
