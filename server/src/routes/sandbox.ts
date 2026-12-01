import { Router } from 'express';
import { pool } from '../db/pool';
import { seedDatabase } from '../services/seedService';
import { config } from '../config';

const router = Router();

// Every table that holds data. The schema itself (and schema_migrations) is left alone: re-running
// migrations against existing tables can't work, since not every migration is idempotent.
export const SANDBOX_DATA_TABLES = [
  'likes',
  'progress_entries',
  'daily_completions',
  'notification_log',
  'push_subscriptions',
  'challenge_leader_changes',
  'gift_card_challenges',
  'group_exports',
  'goals',
  'category_units',
  'categories',
  'profile_claims',
  'group_join_requests',
  'users',
  'groups',
  'auth_session',
  'auth_account',
  'auth_verification',
  'auth_user',
];

router.post('/reset', async (_req, res, next) => {
  if (!config.sandbox) {
    return res.status(403).json({ error: 'Only available in sandbox mode' });
  }

  try {
    await pool.query(`TRUNCATE ${SANDBOX_DATA_TABLES.join(', ')} CASCADE`);
    await seedDatabase(); // also recreates the "Try as..." demo logins
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
