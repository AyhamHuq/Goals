import 'dotenv/config';
import cron from 'node-cron';
import { app } from './app';
import { assertAuthConfig, config } from './config';
import { runMigrations } from './db/migrate';
import { pool } from './db/pool';
import { logger } from './logger';
import { setAppInfo, startMetricsServer, trackCronRun } from './metrics';
import { seedDatabase } from './services/seedService';
import { runHourly } from './services/reminderService';
import { runPlanner } from './services/notifications/planner';
import { syncAdminRole } from './services/claimService';
import { ensureDemoLogins } from './services/demoLoginService';
import { ensureReportingRole } from './services/reportingRoleService';

const log = logger.child({ module: 'server' });
const cronLog = logger.child({ module: 'cron' });

// A process in an unknown state is worse than a restart: log what happened, then exit and let
// Docker (restart: unless-stopped) bring the container back. The logger writes to stdout
// synchronously, so the line is out before the exit.
const asError = (reason: unknown): Error =>
  reason instanceof Error ? reason : new Error(String(reason));
process.on('unhandledRejection', (reason) => {
  log.fatal({ err: asError(reason) }, 'unhandled promise rejection');
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  log.fatal({ err }, 'uncaught exception');
  process.exit(1);
});

/** The hourly job with a start line, a finish line (with duration) and a failure line. */
async function runHourlyJob(): Promise<void> {
  const startedAt = Date.now();
  cronLog.info('hourly job started');
  try {
    await trackCronRun('hourly', () => runHourly(new Date()));
    cronLog.info({ durationMs: Date.now() - startedAt }, 'hourly job finished');
  } catch (err) {
    cronLog.error({ err, durationMs: Date.now() - startedAt }, 'hourly job failed');
  }
}

/** The notifications planner, same start, finish and failure lines as the hourly job. */
async function runNotificationsJob(): Promise<void> {
  const startedAt = Date.now();
  cronLog.info('notifications job started');
  try {
    await trackCronRun('notifications', () => runPlanner(new Date()));
    cronLog.info({ durationMs: Date.now() - startedAt }, 'notifications job finished');
  } catch (err) {
    cronLog.error({ err, durationMs: Date.now() - startedAt }, 'notifications job failed');
  }
}

async function start() {
  assertAuthConfig(); // fail fast with a clear message rather than on the first sign-in
  await runMigrations();
  await syncAdminRole();
  await ensureReportingRole();

  const { rows } = await pool.query('SELECT 1 FROM users LIMIT 1');
  if (rows.length === 0) {
    log.info('no users found, seeding database');
    await seedDatabase();
    log.info('database seeded');
  }

  // Profiles that predate quick sign-in (an existing sandbox or dev database) get logins too
  await ensureDemoLogins();

  // Every hour at :00 on the group's clock: members' daily reminders, the 9 PM close-out nudge
  // and (at midnight) challenges that just ended
  cron.schedule('0 * * * *', runHourlyJob, { timezone: config.timezone });

  // Every 15 minutes: the notifications planner. Each member's own clock decides what is due, so
  // the schedule needs no zone; :30 and :45 offset zones are why it is not hourly.
  cron.schedule('*/15 * * * *', runNotificationsJob);

  app.listen(config.port, () => {
    // `env` is already on every line (the logger's base fields)
    log.info({ port: config.port }, `server listening on port ${config.port} [${config.nodeEnv}]`);
  });

  // Prometheus metrics, on their own port (never the app's). A metrics problem must not take the
  // app down, so a failure to bind is logged and the server carries on without them.
  setAppInfo(config.appVersion);
  if (config.metricsPort) {
    startMetricsServer(config.metricsPort)
      .then(() => log.info({ port: config.metricsPort }, 'metrics server listening'))
      .catch((err) => log.error({ err, port: config.metricsPort }, 'metrics server failed to start'));
  } else {
    log.info('metrics server disabled (METRICS_PORT is 0)');
  }
}

start().catch((err) => {
  log.fatal({ err }, 'failed to start server');
  process.exit(1);
});
