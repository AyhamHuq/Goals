import { Router, Request, Response, NextFunction } from 'express';
import { getPersonalDashboard, getGroupDashboard } from '../services/dashboardService';
import { memberOf } from '../middleware/requireAuth';
import { getGroupCompare } from '../services/compareService';
import { categoryInMyGroup, isUuid, resolveReadableUserId, seasonInMyGroup } from '../services/accessService';
import { PERIOD_KEY, isIsoDay } from '../services/goalDates';
import type { Season } from '../types';

const router = Router();

// GET /api/dashboard/personal?user_id=&period_key= — user_id defaults to me; must be in my group
router.get('/personal', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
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
    if (typeof period_key !== 'string' || !PERIOD_KEY.test(period_key)) {
      res.status(400).json({ error: 'period_key query parameter must be YYYY-MM' });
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

// GET /api/dashboard/group/compare?category_id=&period_key=|season_id=&reference_date=
// Everyone's progress in one goal type over a month or a season, in its main unit (the Family race
// view). Always my own group.
router.get('/group/compare', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { category_id, period_key, season_id, reference_date } = req.query;
    if (!isUuid(category_id)) {
      res.status(400).json({ error: 'category_id query parameter must be a uuid' });
      return;
    }
    if (season_id !== undefined && period_key !== undefined) {
      res.status(400).json({ error: 'Give one of period_key or season_id' });
      return;
    }
    if (season_id === undefined && (typeof period_key !== 'string' || !PERIOD_KEY.test(period_key))) {
      res.status(400).json({ error: 'period_key query parameter must be YYYY-MM' });
      return;
    }
    if (reference_date !== undefined && (typeof reference_date !== 'string' || !isIsoDay(reference_date))) {
      res.status(400).json({ error: 'reference_date query parameter must be YYYY-MM-DD' });
      return;
    }
    const me = memberOf(req);
    if (!(await categoryInMyGroup(me, category_id))) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }
    let over = period_key as string | Season;
    if (season_id !== undefined) {
      const season = await seasonInMyGroup(me, String(season_id));
      if (!season) {
        res.status(404).json({ error: 'Season not found' });
        return;
      }
      over = season;
    }
    const data = await getGroupCompare(me.group_id, category_id, over, reference_date);
    if ('error' in data) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
