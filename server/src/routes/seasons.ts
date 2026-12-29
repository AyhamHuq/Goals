import { Router, Request, Response, NextFunction } from 'express';
import { goalReadLimiter } from '../middleware/rateLimit';
import { memberOf } from '../middleware/requireAuth';
import { listSeasons } from '../services/seasonService';

const router = Router();

// GET /api/seasons — my group's seasons, soonest first. Writes are under /api/manage/seasons.
router.get('/', goalReadLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ seasons: await listSeasons(memberOf(req).group_id) });
  } catch (err) {
    next(err);
  }
});

export default router;
