import { randomUUID } from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { requireMember, memberOf } from '../middleware/requireAuth';
import { createRateLimiter, notificationsLimiter } from '../middleware/rateLimit';
import { isUuid } from '../services/accessService';
import { appToday, isValidTimeZone, nextLocalHour } from '../services/appClock';
import { deliver, zoneOf } from '../services/notifications/dispatcher';
import { USER_CATEGORIES, effectiveChannels, parseChannelOverrides } from '../services/notifications/categories';
import type { Category, ChannelOverrides } from '../services/notifications/types';

const router = Router();

// Everything here is about my own notifications, so it needs a signed-in member.
router.use(requireMember);

/** A body that may be left out altogether (the service worker's snooze request sends none). */
const optionalBody = <T extends z.ZodType>(schema: T) => z.preprocess((body) => body ?? {}, schema);

const hour = z.number().int().min(0).max(23);
const channelSwitch = z.strictObject({ push: z.boolean().optional(), email: z.boolean().optional() });

const preferencesSchema = z
  .strictObject({
    push_reminders_enabled: z.boolean().optional(),
    reminder_hour: hour.optional(),
    smart_timing: z.boolean().optional(),
    timezone: z
      .string()
      .refine((tz) => isValidTimeZone(tz), { message: 'Unknown time zone' })
      .optional(),
    quiet_start: hour.optional(),
    quiet_end: hour.optional(),
    daily_cap: z.number().int().min(1).max(3).optional(),
    // Group events can't be turned off, so only the categories of My notifications are accepted
    channels: z
      .strictObject(Object.fromEntries(USER_CATEGORIES.map((c) => [c, channelSwitch.optional()])) as Record<
        Category,
        z.ZodOptional<typeof channelSwitch>
      >)
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one preference field must be provided',
  });

type PreferencesBody = z.infer<typeof preferencesSchema>;

// The plain columns a PATCH can set, in the order they are written
const COLUMNS = [
  'push_reminders_enabled',
  'reminder_hour',
  'smart_timing',
  'timezone',
  'quiet_start',
  'quiet_end',
  'daily_cap',
] as const;

async function readPreferences(userId: string) {
  const { rows } = await pool.query(
    `SELECT push_reminders_enabled, reminder_hour, smart_timing, usual_log_hour, timezone,
            quiet_start, quiet_end, daily_cap, notification_channels
     FROM users WHERE id = $1`,
    [userId],
  );
  const row = rows[0];
  if (!row) return null;
  const { notification_channels, timezone, ...rest } = row;
  return {
    ...rest,
    timezone: zoneOf({ timezone }),
    channels: effectiveChannels(parseChannelOverrides(notification_channels)),
  };
}

// GET /api/notifications/preferences — my switches, times and per-category channels
router.get('/preferences', notificationsLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const preferences = await readPreferences(memberOf(req).id);
    if (!preferences) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json(preferences);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/preferences — change any of them; `channels` merges into my overrides
router.patch(
  '/preferences',
  notificationsLimiter,
  validate(preferencesSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const me = memberOf(req);
      const body = req.body as PreferencesBody;

      const setClauses: string[] = [];
      const values: unknown[] = [];
      for (const column of COLUMNS) {
        if (body[column] === undefined) continue;
        values.push(body[column]);
        setClauses.push(`${column} = $${values.length}`);
      }

      if (body.channels) {
        const current = await pool.query<{ notification_channels: unknown }>(
          'SELECT notification_channels FROM users WHERE id = $1',
          [me.id],
        );
        const merged: ChannelOverrides = parseChannelOverrides(current.rows[0]?.notification_channels);
        for (const category of USER_CATEGORIES) {
          const change = body.channels[category];
          if (change) merged[category] = { ...merged[category], ...change };
        }
        values.push(JSON.stringify(merged));
        setClauses.push(`notification_channels = $${values.length}::jsonb`);
      }

      values.push(me.id);
      const result = await pool.query(`UPDATE users SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING id`, values);
      if (result.rows.length === 0) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      res.json(await readPreferences(me.id));
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/notifications/:nid/opened — a tap on a notification of mine; the first one counts
router.post('/:nid/opened', notificationsLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { nid } = req.params;
    if (!isUuid(nid)) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    const result = await pool.query(
      `UPDATE notification_log SET opened_at = COALESCE(opened_at, NOW())
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [nid, memberOf(req).id],
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

const snoozeSchema = optionalBody(z.object({ hour: hour.optional() }));

// POST /api/notifications/:nid/snooze — send me a copy of this push later: at `hour` o'clock on my
// clock, or in an hour. Snoozing again before it goes out moves it.
router.post(
  '/:nid/snooze',
  notificationsLimiter,
  validate(snoozeSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { nid } = req.params;
      const { hour: wanted } = req.body as z.infer<typeof snoozeSchema>;
      if (!isUuid(nid)) {
        res.status(404).json({ error: 'Notification not found' });
        return;
      }
      const me = memberOf(req);

      const found = await pool.query(
        `SELECT n.notification_type, n.category, n.goal_id, n.sent_for, n.dedupe_key, n.payload, n.channel, u.timezone
         FROM notification_log n JOIN users u ON u.id = n.user_id
         WHERE n.id = $1 AND n.user_id = $2`,
        [nid, me.id],
      );
      const original = found.rows[0];
      if (!original) {
        res.status(404).json({ error: 'Notification not found' });
        return;
      }
      if (original.channel !== 'push' || !original.payload) {
        res.status(409).json({ error: 'This notification cannot be snoozed' });
        return;
      }

      const now = new Date();
      const deliverAfter =
        wanted === undefined
          ? new Date(now.getTime() + 60 * 60 * 1000)
          : nextLocalHour(now, zoneOf(original), wanted);

      const queued = await pool.query(
        `INSERT INTO notification_log
           (user_id, notification_type, category, channel, goal_id, sent_for, dedupe_key, status, deliver_after, payload)
         VALUES ($1, $2, $3, 'push', $4, $5, $6, 'queued', $7, $8)
         ON CONFLICT (user_id, dedupe_key) DO UPDATE SET deliver_after = EXCLUDED.deliver_after
           WHERE notification_log.status = 'queued'
         RETURNING id`,
        [
          me.id,
          original.notification_type,
          original.category,
          original.goal_id,
          original.sent_for,
          `${original.dedupe_key}:snooze`,
          deliverAfter,
          JSON.stringify(original.payload),
        ],
      );
      if (queued.rows.length === 0) {
        // The earlier snooze already went out
        res.status(409).json({ error: 'This notification was already snoozed' });
        return;
      }
      res.status(202).json({ deliver_after: deliverAfter.toISOString() });
    } catch (err) {
      next(err);
    }
  },
);

/** A few a quarter hour is plenty: each one buzzes my phones. */
const testLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });

// POST /api/notifications/test — a test push to my own devices; answers what deliver() did with it
router.post('/test', testLimiter, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const me = memberOf(req);
    const { rows } = await pool.query<{ timezone: string | null }>('SELECT timezone FROM users WHERE id = $1', [me.id]);
    const today = appToday(new Date(), zoneOf({ timezone: rows[0]?.timezone ?? null }));
    const result = await deliver(me.id, {
      kind: 'test',
      channel: 'push',
      dedupeKey: `test:${randomUUID()}`, // every press is its own message
      sentFor: today,
      title: 'Goals',
      body: 'Notifications are working on this device.',
      url: '/',
    });
    res.json({ outcome: result.outcome });
  } catch (err) {
    next(err);
  }
});

export default router;
