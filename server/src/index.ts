import 'dotenv/config';
import cron from 'node-cron';
import { app } from './app';
import { assertAuthConfig, config } from './config';
import { runMigrations } from './db/migrate';
import { pool } from './db/pool';
import { seedDatabase } from './services/seedService';
import { runHourly } from './services/reminderService';
import { syncAdminRole } from './services/claimService';
import { ensureDemoLogins } from './services/demoLoginService';

async function start() {
  assertAuthConfig(); // fail fast with a clear message rather than on the first sign-in
  await runMigrations();
  await syncAdminRole();

  const { rows } = await pool.query('SELECT 1 FROM users LIMIT 1');
  if (rows.length === 0) {
    console.log('No users found — seeding database...');
    if (process.env.DEMO_SEED === 'true') {
      const { seedDemoDatabase } = await import('./services/demoSeedService.js');
      await seedDemoDatabase();
      console.log('Demo database seeded.');
    } else {
      await seedDatabase();
      console.log('Database seeded.');
    }
  }

  // Profiles that predate quick sign-in (an existing demo, sandbox or dev database) get logins too
  await ensureDemoLogins();

  // Every hour at :00 on the group's clock: members' daily reminders, the 9 PM close-out nudge
  // and (at midnight) challenges that just ended
  cron.schedule(
    '0 * * * *',
    async () => {
      try {
        await runHourly(new Date());
      } catch (err) {
        console.error('[Cron] Hourly job failed:', err);
      }
    },
    { timezone: config.timezone },
  );

  app.listen(config.port, () => {
    console.log(`Server running on port ${config.port} [${config.nodeEnv}]`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
