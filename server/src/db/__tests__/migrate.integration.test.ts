import { runMigrations } from '../migrate';
import { createTestPool, teardownTestDb } from '../../test/db';
import { Pool } from 'pg';

let pool: Pool;

beforeAll(async () => {
  pool = createTestPool();
  // Run migrations once before assertions
  await runMigrations();
});

afterAll(async () => {
  await teardownTestDb(pool);
});

describe('runMigrations (integration)', () => {
  it('applies all migrations without throwing', async () => {
    // Already ran in beforeAll — if it got here, no error was thrown
    expect(true).toBe(true);
  });

  it('is idempotent — running a second time does not error', async () => {
    await expect(runMigrations()).resolves.not.toThrow();
  });

  it('creates schema_migrations tracking table with at least one entry', async () => {
    const { rows } = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM schema_migrations',
    );
    expect(Number(rows[0].count)).toBeGreaterThan(0);
  });

  it('creates all expected application tables', async () => {
    const { rows } = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    const names = rows.map((r) => r.table_name);
    expect(names).toContain('groups');
    expect(names).toContain('users');
    expect(names).toContain('categories');
    expect(names).toContain('goals');
    expect(names).toContain('progress_entries');
    expect(names).toContain('schema_migrations');
  });

  it('creates the Better Auth identity tables (renamed to avoid the reserved "user")', async () => {
    const { rows } = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name IN ('auth_user', 'auth_session', 'auth_account', 'auth_verification')`,
    );
    expect(rows.map((r) => r.table_name).sort()).toEqual([
      'auth_account',
      'auth_session',
      'auth_user',
      'auth_verification',
    ]);
  });

  it('links users to auth_user and defaults role to member', async () => {
    const { rows } = await pool.query<{ column_name: string; column_default: string | null }>(
      `SELECT column_name, column_default FROM information_schema.columns
       WHERE table_name = 'users' AND column_name IN ('auth_user_id', 'role')`,
    );
    const byName = Object.fromEntries(rows.map((r) => [r.column_name, r.column_default]));
    expect(Object.keys(byName).sort()).toEqual(['auth_user_id', 'role']);
    expect(byName.role).toContain('member');
  });

  it('creates profile_claims with a unique token_hash', async () => {
    const { rows } = await pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
       WHERE tablename = 'profile_claims' AND indexdef ILIKE '%UNIQUE%token_hash%'`,
    );
    expect(rows).toHaveLength(1);
  });

  it('enforces one profile per login and restricts role values', async () => {
    const { rows: groups } = await pool.query<{ id: string }>(
      "INSERT INTO groups (name) VALUES ('Auth test') RETURNING id",
    );
    const groupId = groups[0].id;
    try {
      await pool.query(
        "INSERT INTO auth_user (id, name, email) VALUES ('auth-test-1', 'T', 'auth-test@example.com')",
      );
      await pool.query(
        "INSERT INTO users (group_id, display_name, auth_user_id) VALUES ($1, 'One', 'auth-test-1')",
        [groupId],
      );
      await expect(
        pool.query(
          "INSERT INTO users (group_id, display_name, auth_user_id) VALUES ($1, 'Two', 'auth-test-1')",
          [groupId],
        ),
      ).rejects.toThrow(/duplicate key/);
      await expect(
        pool.query("INSERT INTO users (group_id, display_name, role) VALUES ($1, 'Three', 'owner')", [
          groupId,
        ]),
      ).rejects.toThrow(/check constraint/);
    } finally {
      await pool.query('DELETE FROM users WHERE group_id = $1', [groupId]);
      await pool.query('DELETE FROM groups WHERE id = $1', [groupId]);
      await pool.query("DELETE FROM auth_user WHERE id = 'auth-test-1'");
    }
  });

  it('goals table has goal_type column from migration 002', async () => {
    const { rows } = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'goals' AND column_name = 'goal_type'`,
    );
    expect(rows).toHaveLength(1);
  });

  it('goals table has start_value column from migration 002', async () => {
    const { rows } = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'goals' AND column_name = 'start_value'`,
    );
    expect(rows).toHaveLength(1);
  });
});
