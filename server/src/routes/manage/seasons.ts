import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate';
import { memberOf } from '../../middleware/requireAuth';
import { manageLimiter } from '../../middleware/rateLimit';
import { daysBetween } from '../../services/appClock';
import { isIsoDay } from '../../services/goalDates';
import {
  createSeason,
  deleteSeason,
  updateSeason,
  MAX_SEASONS,
  MAX_SEASON_DAYS,
  type SeasonRefusal,
} from '../../services/seasonService';

const router = Router();

const day = z.string().refine(isIsoDay, 'Use a real date, YYYY-MM-DD');

const seasonSchema = z
  .object({ name: z.string().trim().min(1).max(60), start_date: day, end_date: day })
  .superRefine((season, ctx) => {
    if (!isIsoDay(season.start_date) || !isIsoDay(season.end_date)) return;
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (season.end_date < season.start_date) fail('The last day is before the first day');
    else if (daysBetween(season.start_date, season.end_date) >= MAX_SEASON_DAYS) {
      fail(`A season can run for at most ${MAX_SEASON_DAYS} days`);
    }
  });

function refuse(res: Response, { status }: SeasonRefusal, name: string): void {
  if (status === 'not_found') res.status(404).json({ error: 'Season not found' });
  else if (status === 'name_taken') res.status(409).json({ error: `There is already a season called ${name}` });
  else res.status(409).json({ error: `A group can have up to ${MAX_SEASONS} seasons. Remove one first.` });
}

// POST /api/manage/seasons — add a season to my group
router.post('/seasons', manageLimiter, validate(seasonSchema), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const me = memberOf(req);
    const body = req.body as z.infer<typeof seasonSchema>;
    const result = await createSeason(me.group_id, me.id, body);
    if (result.status !== 'ok') return refuse(res, result, body.name);
    res.status(201).json(result.season);
  } catch (err) {
    next(err);
  }
});

// PUT /api/manage/seasons/:id — rename or move a season; its goals move with it
router.put('/seasons/:id', manageLimiter, validate(seasonSchema), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = req.body as z.infer<typeof seasonSchema>;
    const result = await updateSeason(memberOf(req).group_id, req.params.id, body);
    if (result.status !== 'ok') return refuse(res, result, body.name);
    res.json({ season: result.season, moved: result.moved });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/manage/seasons/:id — its goals keep their dates
router.delete('/seasons/:id', manageLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!(await deleteSeason(memberOf(req).group_id, req.params.id))) {
      res.status(404).json({ error: 'Season not found' });
      return;
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
