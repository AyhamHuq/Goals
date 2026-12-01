import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { validate } from '../../middleware/validate';
import { memberOf } from '../../middleware/requireAuth';
import { CLOSEOUT_HOUR } from '../../services/reminderService';

const router = Router();

const COLUMNS = 'reminder_default_enabled, reminder_default_hour, closeout_reminder_enabled';

const settingsSchema = z
  .object({
    reminder_default_enabled: z.boolean().optional(),
    reminder_default_hour: z.number().int().min(0).max(23).optional(),
    closeout_reminder_enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one setting must be provided' });

// GET /api/manage/settings — the group's reminder defaults
router.get('/settings', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { rows } = await pool.query(`SELECT ${COLUMNS} FROM groups WHERE id = $1`, [memberOf(req).group_id]);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Group not found' });
      return;
    }
    res.json({ ...rows[0], closeout_hour: CLOSEOUT_HOUR });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/manage/settings — only affects members who join afterwards (and the 9 PM nudge)
router.patch(
  '/settings',
  validate(settingsSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const fields = req.body as z.infer<typeof settingsSchema>;
      const sets: string[] = [];
      const values: unknown[] = [];
      for (const key of ['reminder_default_enabled', 'reminder_default_hour', 'closeout_reminder_enabled'] as const) {
        if (fields[key] !== undefined) {
          values.push(fields[key]);
          sets.push(`${key} = $${values.length}`);
        }
      }
      values.push(memberOf(req).group_id);
      const { rows } = await pool.query(
        `UPDATE groups SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING ${COLUMNS}`,
        values,
      );
      if (rows.length === 0) {
        res.status(404).json({ error: 'Group not found' });
        return;
      }
      res.json({ ...rows[0], closeout_hour: CLOSEOUT_HOUR });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
