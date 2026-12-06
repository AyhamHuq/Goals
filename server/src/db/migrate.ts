import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { pool } from './pool';
import { logger } from '../logger';

const log = logger.child({ module: 'migrate' });

export async function runMigrations(): Promise<void> {
  const client = await pool.connect();
  try {
    // Ensure tracking table exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const migrationsDir = path.join(__dirname, 'migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const { rows } = await client.query(
        'SELECT filename FROM schema_migrations WHERE filename = $1',
        [file]
      );

      if (rows.length > 0) {
        log.debug({ file }, 'skipping already-applied migration');
        continue;
      }

      log.info({ file }, 'applying migration');
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (filename) VALUES ($1)',
          [file]
        );
        await client.query('COMMIT');
        log.info({ file }, 'applied migration');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }

    log.info('all migrations complete');
  } finally {
    client.release();
  }
}

// Allow running directly: `tsx src/db/migrate.ts`
if (require.main === module) {
  runMigrations()
    .then(() => pool.end())
    .catch((err) => {
      log.error({ err }, 'migration failed');
      process.exit(1);
    });
}
