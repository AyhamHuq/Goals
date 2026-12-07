import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { isValidTimeZone } from '../services/appClock';

const router = Router();

// GET /api/users — the members of my group, ordered by sort_order
// (auth_user_id stays server-side: it is the link to a login, not something peers need)
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT id, group_id, display_name, avatar_color, sort_order, last_active_at, created_at,
              push_reminders_enabled, reminder_hour, role
       FROM users WHERE group_id = $1 ORDER BY sort_order ASC`,
      [memberOf(req).group_id],
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/users/:id/touch — update last_active_at and, when the body carries a valid IANA
// `timezone` that differs from the stored one, users.timezone (only for myself)
router.patch('/:id/touch', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const me = memberOf(req);
    if (req.params.id !== me.id) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    // The browser's zone drives this member's notification clock. A missing or unknown name is
    // ignored: it must never fail the touch.
    const reported: unknown = req.body?.timezone;
    const timezone = typeof reported === 'string' && isValidTimeZone(reported) ? reported : null;
    const result = await pool.query(
      `UPDATE users
       SET last_active_at = NOW(),
           timezone = CASE WHEN $2::varchar IS NOT NULL AND timezone IS DISTINCT FROM $2::varchar
                           THEN $2::varchar ELSE timezone END
       WHERE id = $1 RETURNING *`,
      [me.id, timezone],
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

const preferencesSchema = z
  .object({
    push_reminders_enabled: z.boolean().optional(),
    /** The hour (0-23, on the group's clock) the daily reminder goes out */
    reminder_hour: z.number().int().min(0).max(23).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one preference field must be provided',
  });

// PATCH /api/users/:id/preferences — update notification preferences (only for myself)
router.patch('/:id/preferences', validate(preferencesSchema), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const me = memberOf(req);
    if (req.params.id !== me.id) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const fields = req.body as z.infer<typeof preferencesSchema>;

    const setClauses: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (fields.push_reminders_enabled !== undefined) {
      setClauses.push(`push_reminders_enabled = $${idx++}`);
      values.push(fields.push_reminders_enabled);
    }
    if (fields.reminder_hour !== undefined) {
      setClauses.push(`reminder_hour = $${idx++}`);
      values.push(fields.reminder_hour);
    }

    values.push(me.id);
    const result = await pool.query(
      `UPDATE users SET ${setClauses.join(', ')} WHERE id = $${idx} RETURNING *`,
      values,
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

export default router;
