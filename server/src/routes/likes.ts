import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { goalInMyGroup } from '../services/accessService';
import { deliver, eventMessage } from '../services/notifications/dispatcher';
import { logger } from '../logger';

const router = Router();
const log = logger.child({ module: 'likes' });

// liker_user_id is accepted (old clients still send it) but ignored: the liker is the member.
const likeBodySchema = z.object({
  goal_id:       z.guid(),
  liker_user_id: z.string().optional(),
  date:          z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
});

async function currentLikers(goalId: string, date: string): Promise<string[]> {
  const result = await pool.query<{ liker_user_id: string }>(
    `SELECT liker_user_id FROM likes WHERE goal_id = $1 AND liked_for = $2`,
    [goalId, date],
  );
  return result.rows.map((r) => r.liker_user_id);
}

// GET /api/likes/goal/:goalId — get all likes for a goal in my group, grouped by date
router.get('/goal/:goalId', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { goalId } = req.params;
    if (!(await goalInMyGroup(memberOf(req), goalId))) {
      res.status(404).json({ error: 'Goal not found' });
      return;
    }
    const result = await pool.query<{ liked_for: string; liker_user_id: string }>(
      `SELECT liked_for, liker_user_id FROM likes WHERE goal_id = $1 ORDER BY liked_for`,
      [goalId],
    );
    const byDate: Record<string, string[]> = {};
    for (const row of result.rows) {
      const dateKey = typeof row.liked_for === 'string'
        ? row.liked_for
        : (row.liked_for as Date).toISOString().split('T')[0];
      if (!byDate[dateKey]) byDate[dateKey] = [];
      byDate[dateKey].push(row.liker_user_id);
    }
    res.json({ likes_by_date: byDate });
  } catch (err) {
    next(err);
  }
});

// POST /api/likes — like a goal's progress for a given day
router.post('/', validate(likeBodySchema), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { goal_id, date } = req.body as z.infer<typeof likeBodySchema>;
    const me = memberOf(req);

    // The goal must belong to someone in my group; both names ride along for the push
    const goalResult = await pool.query<{
      id: string;
      user_id: string;
      title: string;
      owner_name: string;
      liker_name: string;
    }>(
      `SELECT g.id, g.user_id, g.title, u.display_name AS owner_name,
              (SELECT display_name FROM users WHERE id = $3) AS liker_name
       FROM goals g JOIN users u ON u.id = g.user_id
       WHERE g.id = $1 AND u.group_id = $2`,
      [goal_id, me.group_id, me.id],
    );
    if (goalResult.rows.length === 0) {
      res.status(404).json({ error: 'Goal not found' });
      return;
    }
    const goal = goalResult.rows[0];

    if (me.id === goal.user_id) {
      res.status(400).json({ error: 'Cannot like your own goal' });
      return;
    }

    const insertResult = await pool.query(
      `INSERT INTO likes (goal_id, liked_for, liker_user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (goal_id, liked_for, liker_user_id) DO NOTHING
       RETURNING id`,
      [goal_id, date, me.id],
    );

    const isNew = (insertResult.rowCount ?? 0) > 0;

    // Fire-and-forget push notification on new like
    if (isNew) {
      deliver(
        goal.user_id,
        eventMessage(
          'like',
          `like:${goal_id}:${me.id}:${date}`,
          `❤️ ${goal.liker_name} liked your progress!`,
          `Keep it up, ${goal.owner_name}! Your ${goal.title} is inspiring.`,
          { goalId: goal_id },
        ),
      ).catch((err) => log.error({ err, userId: goal.user_id }, 'like notification failed'));
    }

    const liked_by = await currentLikers(goal_id, date);
    res.status(isNew ? 201 : 200).json({ like_count: liked_by.length, liked_by });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/likes — unlike a goal's progress for a given day (only my own like)
router.delete('/', validate(likeBodySchema), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { goal_id, date } = req.body as z.infer<typeof likeBodySchema>;
    const me = memberOf(req);

    if (!(await goalInMyGroup(me, goal_id))) {
      res.status(404).json({ error: 'Goal not found' });
      return;
    }

    await pool.query(
      `DELETE FROM likes WHERE goal_id = $1 AND liked_for = $2 AND liker_user_id = $3`,
      [goal_id, date, me.id],
    );

    const liked_by = await currentLikers(goal_id, date);
    res.json({ like_count: liked_by.length, liked_by });
  } catch (err) {
    next(err);
  }
});

export default router;
