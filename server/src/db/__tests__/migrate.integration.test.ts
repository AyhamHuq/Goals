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

  it('redeeming a claim link closes the login pending join request (real SQL)', async () => {
    const { createClaimToken, redeemClaimToken } = await import('../../services/claimService');
    const { rows: groups } = await pool.query<{ id: string }>(
      "INSERT INTO groups (name) VALUES ('Claim cancel test') RETURNING id",
    );
    const groupId = groups[0].id;
    await pool.query(
      "INSERT INTO auth_user (id, name, email) VALUES ('claim-test-1', 'C', 'claim-test@example.com')",
    );
    try {
      const { rows: users } = await pool.query<{ id: string }>(
        "INSERT INTO users (group_id, display_name) VALUES ($1, 'Old profile') RETURNING id",
        [groupId],
      );
      await pool.query(
        `INSERT INTO group_join_requests (group_id, auth_user_id, display_name)
         VALUES ($1, 'claim-test-1', 'Claimer')`,
        [groupId],
      );
      const token = await createClaimToken(users[0].id);

      const result = await redeemClaimToken(token, 'claim-test-1');
      expect(result.status).toBe('ok');

      const { rows } = await pool.query<{ status: string; decided_at: Date | null }>(
        "SELECT status, decided_at FROM group_join_requests WHERE auth_user_id = 'claim-test-1'",
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].status).toBe('cancelled');
      expect(rows[0].decided_at).not.toBeNull();
    } finally {
      await pool.query('DELETE FROM group_join_requests WHERE group_id = $1', [groupId]);
      await pool.query('DELETE FROM profile_claims WHERE user_id IN (SELECT id FROM users WHERE group_id = $1)', [groupId]);
      await pool.query('DELETE FROM users WHERE group_id = $1', [groupId]);
      await pool.query('DELETE FROM groups WHERE id = $1', [groupId]);
      await pool.query("DELETE FROM auth_user WHERE id = 'claim-test-1'");
    }
  });

  describe('migration 012 (groups, invite codes, join requests)', () => {
    const CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

    it('gives groups a unique, non-null invite code and a created_by reference', async () => {
      const { rows } = await pool.query<{ column_name: string; is_nullable: string }>(
        `SELECT column_name, is_nullable FROM information_schema.columns
         WHERE table_name = 'groups' AND column_name IN ('invite_code', 'created_by')`,
      );
      const byName = Object.fromEntries(rows.map((r) => [r.column_name, r.is_nullable]));
      expect(byName).toEqual({ invite_code: 'NO', created_by: 'YES' });
    });

    it('generates an invite code for groups inserted without one (the seeds do)', async () => {
      const { rows } = await pool.query<{ invite_code: string }>(
        "INSERT INTO groups (name) VALUES ('Default code') RETURNING invite_code",
      );
      try {
        expect(rows[0].invite_code).toMatch(CODE_PATTERN);
      } finally {
        await pool.query("DELETE FROM groups WHERE name = 'Default code'");
      }
    });

    it('generates different codes for different rows', async () => {
      const { rows } = await pool.query<{ code: string }>(
        'SELECT generate_invite_code() AS code FROM generate_series(1, 50)',
      );
      expect(new Set(rows.map((r) => r.code)).size).toBe(50);
    });

    it('rejects a duplicate invite code', async () => {
      await pool.query("INSERT INTO groups (name, invite_code) VALUES ('Dup A', 'DUPCODE2')");
      try {
        await expect(
          pool.query("INSERT INTO groups (name, invite_code) VALUES ('Dup B', 'DUPCODE2')"),
        ).rejects.toThrow(/groups_invite_code_key/);
      } finally {
        await pool.query("DELETE FROM groups WHERE name IN ('Dup A', 'Dup B')");
      }
    });

    it('restricts join request status and allows one pending request per login', async () => {
      const { rows: groups } = await pool.query<{ id: string }>(
        "INSERT INTO groups (name) VALUES ('Join test') RETURNING id",
      );
      const groupId = groups[0].id;
      await pool.query(
        "INSERT INTO auth_user (id, name, email) VALUES ('join-test-1', 'J', 'join-test@example.com')",
      );
      const insert = (status: string) =>
        pool.query(
          `INSERT INTO group_join_requests (group_id, auth_user_id, display_name, status)
           VALUES ($1, 'join-test-1', 'Joiner', $2)`,
          [groupId, status],
        );
      try {
        await expect(insert('maybe')).rejects.toThrow(/check constraint/);

        await insert('pending');
        await expect(insert('pending')).rejects.toThrow(/duplicate key/);

        // once decided or withdrawn, the same login may ask again
        await pool.query("UPDATE group_join_requests SET status = 'cancelled' WHERE auth_user_id = 'join-test-1'");
        await insert('pending');
        await insert('rejected');
      } finally {
        await pool.query('DELETE FROM group_join_requests WHERE group_id = $1', [groupId]);
        await pool.query('DELETE FROM groups WHERE id = $1', [groupId]);
        await pool.query("DELETE FROM auth_user WHERE id = 'join-test-1'");
      }
    });

    it('removes a login join requests with the login', async () => {
      const { rows: groups } = await pool.query<{ id: string }>(
        "INSERT INTO groups (name) VALUES ('Cascade test') RETURNING id",
      );
      const groupId = groups[0].id;
      await pool.query(
        "INSERT INTO auth_user (id, name, email) VALUES ('join-test-2', 'J', 'join-test2@example.com')",
      );
      try {
        await pool.query(
          "INSERT INTO group_join_requests (group_id, auth_user_id, display_name) VALUES ($1, 'join-test-2', 'J')",
          [groupId],
        );
        await pool.query("DELETE FROM auth_user WHERE id = 'join-test-2'");
        const { rows } = await pool.query('SELECT 1 FROM group_join_requests WHERE group_id = $1', [groupId]);
        expect(rows).toHaveLength(0);
      } finally {
        await pool.query('DELETE FROM groups WHERE id = $1', [groupId]);
        await pool.query("DELETE FROM auth_user WHERE id = 'join-test-2'");
      }
    });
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
