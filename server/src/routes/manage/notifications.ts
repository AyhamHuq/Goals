import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../../db/pool';
import { memberOf } from '../../middleware/requireAuth';
import { manageLimiter } from '../../middleware/rateLimit';

const router = Router();

// GET /api/manage/notifications/stats: how the group's "on pace" check-ins did over the last 7 days.
// "Led to a log" means the member logged progress on any of their goals within 2 hours of the push.
router.get('/notifications/stats', manageLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT COUNT(*) AS sent,
              COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM progress_entries pe
                JOIN goals g ON g.id = pe.goal_id
                WHERE g.user_id = nl.user_id
                  AND pe.created_at >= nl.sent_at
                  AND pe.created_at < nl.sent_at + INTERVAL '2 hours'
              )) AS led
         FROM notification_log nl
         JOIN users u ON u.id = nl.user_id
        WHERE u.group_id = $1
          AND nl.category = 'pace'
          AND nl.status = 'sent'
          AND nl.sent_at >= NOW() - INTERVAL '7 days'`,
      [memberOf(req).group_id],
    );
    const sent = Number(rows[0]?.sent ?? 0);
    const led = Number(rows[0]?.led ?? 0);
    res.json({ checkins_sent_7d: sent, led_to_log_2h_pct: sent === 0 ? null : Math.round((led / sent) * 100) });
  } catch (err) {
    next(err);
  }
});

export default router;
