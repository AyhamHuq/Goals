import { Pool } from 'pg';

export const DEFAULT_TEST_DATABASE_URL = 'postgres://goals:goals@localhost:5432/goals_test';

/**
 * Integration tests TRUNCATE tables, so they may only ever run against a database whose name
 * ends in `_test`. Pure so it can be unit-tested; the message never includes credentials.
 */
export function assertTestDatabaseUrl(url: string): void {
  let dbName = '';
  try {
    dbName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  } catch {
    // fall through: an unparseable URL has no database name
  }
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run integration tests against database "${dbName || '(unknown)'}": ` +
        'the name must end in "_test" because these tests truncate tables. ' +
        `Set TEST_DATABASE_URL to a dedicated test database (default: ${DEFAULT_TEST_DATABASE_URL}). ` +
        'DATABASE_URL is deliberately ignored.',
    );
  }
}

/** The test database URL: TEST_DATABASE_URL only (never DATABASE_URL), validated. */
export function resolveTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.TEST_DATABASE_URL || DEFAULT_TEST_DATABASE_URL;
  assertTestDatabaseUrl(url);
  return url;
}

export function createTestPool(): Pool {
  return new Pool({ connectionString: resolveTestDatabaseUrl() });
}

/** Truncate all data tables in FK-safe order, preserving schema. */
export async function cleanTestDb(pool: Pool): Promise<void> {
  // Guard again here: the pool may have been built elsewhere.
  assertTestDatabaseUrl(pool.options?.connectionString ?? '');
  await pool.query(
    'TRUNCATE TABLE progress_entries, goals, category_units, categories, users, groups RESTART IDENTITY CASCADE',
  );
}

export async function teardownTestDb(pool: Pool): Promise<void> {
  await pool.end();
}
