import { Router, Request, Response, NextFunction } from 'express';
import { memberOf } from '../../middleware/requireAuth';
import { getInsights, INSIGHTS_RANGES, type InsightsRange } from '../../services/insightsService';

const router = Router();

// GET /api/manage/insights?range=week|month|quarter|all
router.get('/insights', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const range = (req.query.range ?? 'month') as string;
    if (!INSIGHTS_RANGES.includes(range as InsightsRange)) {
      res.status(400).json({ error: `range must be one of ${INSIGHTS_RANGES.join(', ')}` });
      return;
    }
    res.json(await getInsights(memberOf(req).group_id, range as InsightsRange));
  } catch (err) {
    next(err);
  }
});

export default router;
