import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { validate } from '../../middleware/validate';
import { memberOf } from '../../middleware/requireAuth';
import { manageLimiter } from '../../middleware/rateLimit';

const router = Router();

const COLUMNS = [
  'reminder_default_enabled',
  'reminder_default_hour',
  'closeout_reminder_enabled',
  'default_smart_timing',
  'default_quiet_start',
  'default_quiet_end',
  'share_finishes_enabled',
  'weekly_recap_enabled',
  'closeout_hour',
] as const;

const hour = z.number().int().min(0).max(23);

// closeout_hour is read-only here: the planner owns when the close-out nudge goes out
const settingsSchema = z
  .object({
    reminder_default_enabled: z.boolean().optional(),
    reminder_default_hour: hour.optional(),
    closeout_reminder_enabled: z.boolean().optional(),
    default_smart_timing: z.boolean().optional(),
    default_quiet_start: hour.optional(),
    default_quiet_end: hour.optional(),
    share_finishes_enabled: z.boolean().optional(),
    weekly_recap_enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one setting must be provided' });

const WRITABLE = [
  'reminder_default_enabled',
  'reminder_default_hour',
  'closeout_reminder_enabled',
  'default_smart_timing',
  'default_quiet_start',
  'default_quiet_end',
  'share_finishes_enabled',
  'weekly_recap_enabled',
] as const;

// GET /api/manage/settings — the group's reminder and notification defaults
router.get('/settings', manageLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { rows } = await pool.query(`SELECT ${COLUMNS.join(', ')} FROM groups WHERE id = $1`, [memberOf(req).group_id]);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Group not found' });
      return;
    }
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/manage/settings — the defaults only affect members who join afterwards; the group switches apply at once
router.patch(
  '/settings',
  manageLimiter,
  validate(settingsSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const fields = req.body as z.infer<typeof settingsSchema>;
      const sets: string[] = [];
      const values: unknown[] = [];
      for (const key of WRITABLE) {
        if (fields[key] !== undefined) {
          values.push(fields[key]);
          sets.push(`${key} = $${values.length}`);
        }
      }
      values.push(memberOf(req).group_id);
      const { rows } = await pool.query(
        `UPDATE groups SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING ${COLUMNS.join(', ')}`,
        values,
      );
      if (rows.length === 0) {
        res.status(404).json({ error: 'Group not found' });
        return;
      }
      res.json(rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
