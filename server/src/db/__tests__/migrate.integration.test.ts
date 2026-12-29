/*
 * Runs the migrations against real Postgres. db/pool is swapped for the guarded test pool (as in
 * the other integration tests) so runMigrations() and the assertions hit the same *_test database,
 * never DATABASE_URL.
 */
jest.mock('../pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});

import { pool } from '../pool';
import { runMigrations } from '../migrate';
import { createClaimToken, redeemClaimToken } from '../../services/claimService';
import { teardownTestDb } from '../../test/db';
import fs from 'fs';
import path from 'path';
import { PoolClient } from 'pg';

beforeAll(async () => {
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

  describe('migration 013 (goal types and category units)', () => {
    const MIGRATION_013 = fs.readFileSync(
      path.join(__dirname, '..', 'migrations', '013_goal_types.sql'),
      'utf-8',
    );

    interface UnitRow {
      name: string;
      to_base: string | null;
      is_main: boolean;
      sort_order: number;
    }

    async function unitsOf(client: PoolClient, groupId: string, categoryName: string): Promise<UnitRow[]> {
      const { rows } = await client.query<UnitRow>(
        `SELECT cu.name, cu.to_base::text AS to_base, cu.is_main, cu.sort_order
         FROM category_units cu JOIN categories c ON c.id = cu.category_id
         WHERE c.group_id = $1 AND c.name = $2 ORDER BY cu.sort_order`,
        [groupId, categoryName],
      );
      return rows;
    }

    it('creates category_units and categories.goal_type', async () => {
      const { rows } = await pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE (table_name = 'category_units'
                AND column_name IN ('id', 'category_id', 'name', 'to_base', 'is_main', 'sort_order', 'created_at'))
            OR (table_name = 'categories' AND column_name = 'goal_type')`,
      );
      expect(rows.filter((r) => r.table_name === 'category_units')).toHaveLength(7);
      expect(rows.filter((r) => r.table_name === 'categories')).toHaveLength(1);
    });

    it('backfills units, main units, icon keys and goal types from existing data', async () => {
      // Put the schema back to its pre-013 shape inside a transaction, load old-style data, run
      // the real migration file against it and look at the result. Everything is rolled back.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DROP TABLE category_units');
        await client.query('ALTER TABLE categories DROP COLUMN goal_type');

        const { rows: groups } = await client.query<{ id: string }>(
          "INSERT INTO groups (name) VALUES ('Migration 013 backfill') RETURNING id",
        );
        const groupId = groups[0].id;
        const { rows: users } = await client.query<{ id: string }>(
          "INSERT INTO users (group_id, display_name) VALUES ($1, 'Backfill') RETURNING id",
          [groupId],
        );
        const userId = users[0].id;

        const categoryIds: Record<string, string> = {};
        const addCategory = async (name: string, icon: string | null) => {
          const { rows } = await client.query<{ id: string }>(
            'INSERT INTO categories (group_id, name, icon) VALUES ($1, $2, $3) RETURNING id',
            [groupId, name, icon],
          );
          categoryIds[name] = rows[0].id;
        };
        let goalNo = 0;
        const addGoals = async (
          name: string,
          unit: string,
          count: number,
          goalType = 'accumulation',
          archived = false,
        ) => {
          for (let i = 0; i < count; i++) {
            await client.query(
              `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit,
                                  frequency_type, goal_type, is_archived)
               VALUES ($1, $2, '2026-11', $3, 10, $4, 'total', $5, $6)`,
              [userId, categoryIds[name], `Goal ${goalNo++}`, unit, goalType, archived],
            );
          }
        };

        await addCategory('Weight Loss', '⚖️'); // with the emoji variation selector
        await addGoals('Weight Loss', 'kg', 3, 'measurement'); // more used than lbs...
        await addGoals('Weight Loss', 'lbs', 1, 'measurement'); // ...but lbs is the default

        await addCategory('Quran', '🕌');
        await addGoals('Quran', 'juz', 4);
        await addGoals('Quran', 'pages', 2);
        await addGoals('Quran', 'Pages', 1); // same unit, other spelling

        await addCategory('Swimming', '🏊'); // not in the icon map
        await addGoals('Swimming', 'laps', 3);
        await addGoals('Swimming', 'meters', 1);

        await addCategory('Waist', null); // no icon at all
        await addGoals('Waist', 'cm', 1, 'measurement');

        await addCategory('Reading', '📚');
        await addGoals('Reading', 'chapters', 1, 'accumulation', true); // archived goals count

        await addCategory('Fitness', '🏋'); // icon without the variation selector; no goals
        await addCategory('Health', '❤️'); // no goals
        await addCategory('Gardening', '🌱'); // no goals, no default unit

        const otherIcons: Array<[string, string, string]> = [
          ['Icon Arabic', '📖', 'speech'],
          ['Icon Learning', '🎓', 'cap'],
          ['Icon Mindfulness', '🧘', 'leaf'],
          ['Icon Professional', '💼', 'case'],
        ];
        for (const [name, icon] of otherIcons) await addCategory(name, icon);

        await client.query(MIGRATION_013);

        const { rows: cats } = await client.query<{ name: string; icon: string; goal_type: string }>(
          'SELECT name, icon, goal_type FROM categories WHERE group_id = $1',
          [groupId],
        );
        const cat = Object.fromEntries(cats.map((c) => [c.name, c]));

        // goal_type: measurement if its goals are, or it is Weight Loss
        expect(cat['Weight Loss'].goal_type).toBe('measurement');
        expect(cat['Waist'].goal_type).toBe('measurement');
        expect(cat['Quran'].goal_type).toBe('accumulation');
        expect(cat['Gardening'].goal_type).toBe('accumulation');

        // emoji -> icon key (anything unknown, including NULL, is a star)
        expect(cat['Weight Loss'].icon).toBe('scale');
        expect(cat['Fitness'].icon).toBe('pulse');
        expect(cat['Quran'].icon).toBe('book');
        expect(cat['Reading'].icon).toBe('bookmark');
        expect(cat['Health'].icon).toBe('heart');
        for (const [name, , key] of otherIcons) expect(cat[name].icon).toBe(key);
        expect(cat['Swimming'].icon).toBe('star');
        expect(cat['Waist'].icon).toBe('star');
        expect(cat['Gardening'].icon).toBe('star');

        // The default unit is the main unit even though it is not the most used; the old
        // conversion rates are gone, so every other unit has no rate
        expect(await unitsOf(client, groupId, 'Weight Loss')).toEqual([
          { name: 'lbs', to_base: '1', is_main: true, sort_order: 0 },
          { name: 'kg', to_base: null, is_main: false, sort_order: 1 },
        ]);
        // Units are merged case-insensitively, keeping the most common spelling
        expect(await unitsOf(client, groupId, 'Quran')).toEqual([
          { name: 'pages', to_base: '1', is_main: true, sort_order: 0 },
          { name: 'juz', to_base: null, is_main: false, sort_order: 1 },
        ]);
        // No default unit among them: the most-used one is the main unit
        expect(await unitsOf(client, groupId, 'Swimming')).toEqual([
          { name: 'laps', to_base: '1', is_main: true, sort_order: 0 },
          { name: 'meters', to_base: null, is_main: false, sort_order: 1 },
        ]);
        expect(await unitsOf(client, groupId, 'Waist')).toEqual([
          { name: 'cm', to_base: '1', is_main: true, sort_order: 0 },
        ]);
        // The default unit is not used by any goal: it is not invented next to the real one
        expect(await unitsOf(client, groupId, 'Reading')).toEqual([
          { name: 'chapters', to_base: '1', is_main: true, sort_order: 0 },
        ]);
        // Categories without goals get just their default main unit, if they have one
        expect(await unitsOf(client, groupId, 'Fitness')).toEqual([
          { name: 'minutes', to_base: '1', is_main: true, sort_order: 0 },
        ]);
        expect(await unitsOf(client, groupId, 'Health')).toEqual([
          { name: 'days', to_base: '1', is_main: true, sort_order: 0 },
        ]);
        expect(await unitsOf(client, groupId, 'Gardening')).toEqual([]);
        expect(await unitsOf(client, groupId, 'Icon Learning')).toEqual([]);

        // Every existing goal's unit is a unit of its category (nothing orphaned)
        const { rows: orphans } = await client.query(
          `SELECT g.id FROM goals g
           WHERE g.user_id = $1
             AND NOT EXISTS (SELECT 1 FROM category_units cu
                             WHERE cu.category_id = g.category_id AND lower(cu.name) = lower(g.unit))`,
          [userId],
        );
        expect(orphans).toHaveLength(0);
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    });

    describe('category_units constraints', () => {
      let groupId: string;
      let categoryId: string;

      beforeEach(async () => {
        const { rows: groups } = await pool.query<{ id: string }>(
          "INSERT INTO groups (name) VALUES ('Units test') RETURNING id",
        );
        groupId = groups[0].id;
        const { rows: cats } = await pool.query<{ id: string }>(
          "INSERT INTO categories (group_id, name, icon) VALUES ($1, 'Swimming', 'star') RETURNING id",
          [groupId],
        );
        categoryId = cats[0].id;
      });

      afterEach(async () => {
        await pool.query('DELETE FROM category_units WHERE category_id = $1', [categoryId]);
        await pool.query('DELETE FROM categories WHERE group_id = $1', [groupId]);
        await pool.query('DELETE FROM groups WHERE id = $1', [groupId]);
      });

      const addUnit = (name: string, toBase: number | null, isMain = false) =>
        pool.query(
          'INSERT INTO category_units (category_id, name, to_base, is_main) VALUES ($1, $2, $3, $4)',
          [categoryId, name, toBase, isMain],
        );

      it('defaults a category to accumulation and restricts goal_type', async () => {
        const { rows } = await pool.query<{ goal_type: string }>(
          'SELECT goal_type FROM categories WHERE id = $1',
          [categoryId],
        );
        expect(rows[0].goal_type).toBe('accumulation');
        await expect(
          pool.query("UPDATE categories SET goal_type = 'sideways' WHERE id = $1", [categoryId]),
        ).rejects.toThrow(/check constraint/);
      });

      it('rejects a unit name that differs only by case', async () => {
        await addUnit('laps', 1, true);
        await expect(addUnit('Laps', null)).rejects.toThrow(/category_units_name_idx/);
      });

      it('allows only one main unit per category', async () => {
        await addUnit('laps', 1, true);
        await expect(addUnit('meters', 1, true)).rejects.toThrow(/category_units_one_main_idx/);
      });

      it('requires the main unit to be 1 and every rate to be positive', async () => {
        await expect(addUnit('laps', 2, true)).rejects.toThrow(/check constraint/);
        await expect(addUnit('meters', 0)).rejects.toThrow(/check constraint/);
        await expect(addUnit('feet', -1)).rejects.toThrow(/check constraint/);
      });

      it('stores approximate rates and null rates, and removes units with their category', async () => {
        await addUnit('laps', 1, true);
        await addUnit('meters', 0.04);
        await addUnit('lengths', null);
        const { rows } = await pool.query<{ name: string; to_base: string | null }>(
          'SELECT name, to_base::text AS to_base FROM category_units WHERE category_id = $1 ORDER BY name',
          [categoryId],
        );
        expect(rows).toEqual([
          { name: 'laps', to_base: '1' },
          { name: 'lengths', to_base: null },
          { name: 'meters', to_base: '0.04' },
        ]);

        await pool.query('DELETE FROM categories WHERE id = $1', [categoryId]);
        const { rows: left } = await pool.query('SELECT 1 FROM category_units WHERE category_id = $1', [
          categoryId,
        ]);
        expect(left).toHaveLength(0);
      });
    });
  });

  describe('migration 014 (goal type approval)', () => {
    const MIGRATION_014 = fs.readFileSync(
      path.join(__dirname, '..', 'migrations', '014_goal_type_approval.sql'),
      'utf-8',
    );

    it('keeps every existing type, unit and goal usable (approved / active)', async () => {
      // Put the schema back to its pre-014 shape inside a transaction, load old-style data, run
      // the real migration file against it and look at the result. Everything is rolled back.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // The reporting views (016) read goals.status, so they go while the column does
        await client.query('DROP SCHEMA reporting CASCADE');
        await client.query('DROP INDEX goals_not_active_idx');
        await client.query('ALTER TABLE goals DROP COLUMN status');
        await client.query('DROP INDEX category_units_pending_idx');
        await client.query('DROP INDEX category_units_name_idx');
        await client.query(
          `ALTER TABLE category_units DROP COLUMN status, DROP COLUMN proposed_by,
             DROP COLUMN decided_by, DROP COLUMN decided_at, DROP COLUMN decision_note`,
        );
        await client.query('CREATE UNIQUE INDEX category_units_name_idx ON category_units (category_id, lower(name))');
        await client.query('DROP INDEX categories_pending_idx');
        await client.query('DROP INDEX categories_group_name_idx');
        await client.query(
          `ALTER TABLE categories DROP COLUMN status, DROP COLUMN proposed_by,
             DROP COLUMN decided_by, DROP COLUMN decided_at, DROP COLUMN decision_note`,
        );
        await client.query('ALTER TABLE categories ADD CONSTRAINT categories_group_id_name_key UNIQUE (group_id, name)');

        const { rows: groups } = await client.query<{ id: string }>(
          "INSERT INTO groups (name) VALUES ('Migration 014 backfill') RETURNING id",
        );
        const groupId = groups[0].id;
        const { rows: users } = await client.query<{ id: string }>(
          "INSERT INTO users (group_id, display_name) VALUES ($1, 'Old timer') RETURNING id",
          [groupId],
        );
        const { rows: cats } = await client.query<{ id: string }>(
          "INSERT INTO categories (group_id, name, icon) VALUES ($1, 'Quran', 'book') RETURNING id",
          [groupId],
        );
        await client.query(
          "INSERT INTO category_units (category_id, name, to_base, is_main) VALUES ($1, 'pages', 1, TRUE)",
          [cats[0].id],
        );
        await client.query(
          `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type)
           VALUES ($1, $2, '2026-11', 'Read', 10, 'pages', 'total')`,
          [users[0].id, cats[0].id],
        );

        await client.query(MIGRATION_014);

        const { rows: catRows } = await client.query(
          'SELECT status, proposed_by, decided_by, decided_at, decision_note FROM categories WHERE group_id = $1',
          [groupId],
        );
        expect(catRows).toEqual([
          { status: 'approved', proposed_by: null, decided_by: null, decided_at: null, decision_note: null },
        ]);
        const { rows: unitRows } = await client.query(
          'SELECT status, proposed_by FROM category_units WHERE category_id = $1',
          [cats[0].id],
        );
        expect(unitRows).toEqual([{ status: 'approved', proposed_by: null }]);
        const { rows: goalRows } = await client.query('SELECT status FROM goals WHERE user_id = $1', [
          users[0].id,
        ]);
        expect(goalRows).toEqual([{ status: 'active' }]);

        // The old, case-sensitive unique constraint is gone: type names are case-insensitive now
        await expect(
          client.query("INSERT INTO categories (group_id, name) VALUES ($1, 'quran')", [groupId]),
        ).rejects.toThrow(/categories_group_name_idx/);
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    });

    describe('constraints', () => {
      let groupId: string;
      let userId: string;

      beforeEach(async () => {
        const { rows: groups } = await pool.query<{ id: string }>(
          "INSERT INTO groups (name) VALUES ('Approval test') RETURNING id",
        );
        groupId = groups[0].id;
        const { rows: users } = await pool.query<{ id: string }>(
          "INSERT INTO users (group_id, display_name) VALUES ($1, 'Proposer') RETURNING id",
          [groupId],
        );
        userId = users[0].id;
      });

      afterEach(async () => {
        await pool.query('DELETE FROM goals WHERE user_id IN (SELECT id FROM users WHERE group_id = $1)', [groupId]);
        await pool.query('DELETE FROM categories WHERE group_id = $1', [groupId]); // units cascade
        await pool.query('DELETE FROM users WHERE group_id = $1', [groupId]);
        await pool.query('DELETE FROM groups WHERE id = $1', [groupId]);
      });

      const addType = async (name: string, status = 'approved') => {
        const { rows } = await pool.query<{ id: string }>(
          'INSERT INTO categories (group_id, name, status, proposed_by) VALUES ($1, $2, $3, $4) RETURNING id',
          [groupId, name, status, userId],
        );
        return rows[0].id;
      };
      const addUnit = (categoryId: string, name: string, status = 'approved') =>
        pool.query(
          'INSERT INTO category_units (category_id, name, to_base, status, proposed_by) VALUES ($1, $2, 2, $3, $4)',
          [categoryId, name, status, userId],
        );

      it('defaults new rows to approved / active and restricts the status values', async () => {
        const { rows } = await pool.query<{ status: string }>(
          "INSERT INTO categories (group_id, name) VALUES ($1, 'Default') RETURNING status",
          [groupId],
        );
        expect(rows[0].status).toBe('approved');
        await expect(addType('Odd', 'maybe')).rejects.toThrow(/categories_status_check/);

        const typeId = await addType('Units');
        const { rows: units } = await pool.query<{ status: string }>(
          "INSERT INTO category_units (category_id, name) VALUES ($1, 'x') RETURNING status",
          [typeId],
        );
        expect(units[0].status).toBe('approved');
        await expect(addUnit(typeId, 'y', 'maybe')).rejects.toThrow(/category_units_status_check/);

        await pool.query(
          `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type)
           VALUES ($1, $2, '2026-11', 'G', 1, 'x', 'total')`,
          [userId, typeId],
        );
        const { rows: goals } = await pool.query<{ status: string }>('SELECT status FROM goals WHERE user_id = $1', [
          userId,
        ]);
        expect(goals[0].status).toBe('active');
        await expect(
          pool.query("UPDATE goals SET status = 'maybe' WHERE user_id = $1", [userId]),
        ).rejects.toThrow(/goals_status_check/);
        for (const status of ['pending', 'rejected', 'active']) {
          await pool.query('UPDATE goals SET status = $2 WHERE user_id = $1', [userId, status]);
        }
      });

      it('blocks a duplicate type name (any case) unless the earlier one was rejected', async () => {
        await addType('Swimming', 'pending');
        await expect(addType('swimming', 'pending')).rejects.toThrow(/categories_group_name_idx/);
        await expect(addType('SWIMMING')).rejects.toThrow(/categories_group_name_idx/);

        await pool.query("UPDATE categories SET status = 'rejected' WHERE group_id = $1", [groupId]);
        await addType('Swimming', 'pending'); // proposing it again is fine
        await addType('Swimming', 'rejected'); // rejected rows never collide
        await expect(addType('Swimming', 'pending')).rejects.toThrow(/categories_group_name_idx/);
      });

      it('allows the same type name in different groups', async () => {
        const { rows: other } = await pool.query<{ id: string }>(
          "INSERT INTO groups (name) VALUES ('Approval test 2') RETURNING id",
        );
        try {
          await addType('Swimming');
          await pool.query("INSERT INTO categories (group_id, name) VALUES ($1, 'Swimming')", [other[0].id]);
        } finally {
          await pool.query('DELETE FROM categories WHERE group_id = $1', [other[0].id]);
          await pool.query('DELETE FROM groups WHERE id = $1', [other[0].id]);
        }
      });

      it('blocks a duplicate unit name in a type unless the earlier one was rejected', async () => {
        const typeId = await addType('Reading');
        await addUnit(typeId, 'books', 'pending');
        await expect(addUnit(typeId, 'Books', 'pending')).rejects.toThrow(/category_units_name_idx/);

        await pool.query("UPDATE category_units SET status = 'rejected' WHERE category_id = $1", [typeId]);
        await addUnit(typeId, 'books', 'pending');
        await addUnit(typeId, 'books', 'rejected');
        await expect(addUnit(typeId, 'BOOKS', 'approved')).rejects.toThrow(/category_units_name_idx/);
      });

      it('keeps the type and unit when the proposer leaves (SET NULL)', async () => {
        const typeId = await addType('Swimming', 'pending');
        await addUnit(typeId, 'laps', 'pending');
        await pool.query('UPDATE categories SET decided_by = $2 WHERE id = $1', [typeId, userId]);
        await pool.query('DELETE FROM users WHERE id = $1', [userId]);
        const { rows } = await pool.query<{ proposed_by: string | null; decided_by: string | null }>(
          'SELECT proposed_by, decided_by FROM categories WHERE id = $1',
          [typeId],
        );
        expect(rows).toEqual([{ proposed_by: null, decided_by: null }]);
        const { rows: units } = await pool.query<{ proposed_by: string | null }>(
          'SELECT proposed_by FROM category_units WHERE category_id = $1',
          [typeId],
        );
        expect(units).toEqual([{ proposed_by: null }]);
      });

      it('limits decision notes to 300 characters', async () => {
        const typeId = await addType('Swimming', 'pending');
        await expect(
          pool.query('UPDATE categories SET decision_note = $2 WHERE id = $1', [typeId, 'x'.repeat(301)]),
        ).rejects.toThrow(/too long/);
        await pool.query('UPDATE categories SET decision_note = $2 WHERE id = $1', [typeId, 'x'.repeat(300)]);
      });
    });
  });

  describe('migration 015 (manage group)', () => {
    async function addGroup(name: string) {
      const { rows } = await pool.query<{ id: string }>('INSERT INTO groups (name) VALUES ($1) RETURNING id', [name]);
      return rows[0].id;
    }
    async function addUser(groupId: string, name: string) {
      const { rows } = await pool.query<{ id: string }>(
        'INSERT INTO users (group_id, display_name) VALUES ($1, $2) RETURNING id',
        [groupId, name],
      );
      return rows[0].id;
    }

    it('gives groups reminder defaults: on, 8 PM, and the close-out nudge off', async () => {
      const id = await addGroup('Defaults');
      const { rows } = await pool.query(
        'SELECT reminder_default_enabled, reminder_default_hour, closeout_reminder_enabled FROM groups WHERE id = $1',
        [id],
      );
      expect(rows[0]).toEqual({ reminder_default_enabled: true, reminder_default_hour: 20, closeout_reminder_enabled: false });
    });

    it('keeps reminder hours between 0 and 23', async () => {
      const groupId = await addGroup('Hours');
      const userId = await addUser(groupId, 'Sam');
      await expect(pool.query('UPDATE groups SET reminder_default_hour = 24 WHERE id = $1', [groupId])).rejects.toThrow(/groups_reminder_default_hour_check/);
      await expect(pool.query('UPDATE users SET reminder_hour = -1 WHERE id = $1', [userId])).rejects.toThrow(/users_reminder_hour_check/);
      await pool.query('UPDATE users SET reminder_hour = 0 WHERE id = $1', [userId]);
    });

    it('records who set a challenge leader, with a change log that goes with the challenge', async () => {
      const groupId = await addGroup('Challenges');
      const adminId = await addUser(groupId, 'Omar');
      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO gift_card_challenges (group_id, start_date, end_date, created_by, leader_set_by, leader_set_at)
         VALUES ($1, '2026-12-01', '2026-12-14', $2, $2, NOW()) RETURNING id`,
        [groupId, adminId],
      );
      await pool.query('INSERT INTO challenge_leader_changes (challenge_id, leader_id, leader_name, set_by) VALUES ($1, $2, $3, $2)', [rows[0].id, adminId, 'Omar']);
      await pool.query('DELETE FROM gift_card_challenges WHERE id = $1', [rows[0].id]);
      const left = await pool.query('SELECT 1 FROM challenge_leader_changes WHERE challenge_id = $1', [rows[0].id]);
      expect(left.rows).toHaveLength(0);
    });

    it('lets an admin nudge a member once a day, and records who did', async () => {
      const groupId = await addGroup('Nudges');
      const adminId = await addUser(groupId, 'Omar');
      const memberId = await addUser(groupId, 'Maryam');
      const nudge = () =>
        pool.query(
          `INSERT INTO notification_log (user_id, notification_type, sent_for, sent_by, dedupe_key)
           VALUES ($1, 'nudge', '2026-12-01', $2, 'nudge:2026-12-01') ON CONFLICT (user_id, dedupe_key) DO NOTHING RETURNING id`,
          [memberId, adminId],
        );
      expect((await nudge()).rows).toHaveLength(1);
      expect((await nudge()).rows).toHaveLength(0);
    });

    it('fits the reminder notification types in the log column', async () => {
      const groupId = await addGroup('Types');
      const userId = await addUser(groupId, 'Sam');
      for (const type of ['reminder_daily', 'reminder_closeout', 'nudge']) {
        await pool.query("INSERT INTO notification_log (user_id, notification_type, sent_for, dedupe_key) VALUES ($1, $2, '2026-12-02', $3)", [userId, type, `${type}:2026-12-02`]);
      }
    });

    describe('group_exports', () => {
      it('keeps up to four known files and an ordered date range', async () => {
        const groupId = await addGroup('Exports');
        const insert = (files: string[], from: string | null, to: string) =>
          pool.query('INSERT INTO group_exports (group_id, files, range_label, from_date, to_date) VALUES ($1, $2, $3, $4, $5)', [groupId, files, 'October', from, to]);
        await insert(['activity', 'goals', 'weekly', 'challenges'], '2026-10-01', '2026-10-31');
        await insert(['activity'], null, '2026-12-01'); // from the beginning
        await expect(insert([], null, '2026-12-01')).rejects.toThrow(/group_exports_files_check/);
        await expect(insert(['passwords'], null, '2026-12-01')).rejects.toThrow(/group_exports_files_check/);
        await expect(insert(['goals'], '2026-12-02', '2026-12-01')).rejects.toThrow(/group_exports_range_check/);
      });
    });
  });

  describe('migration 017 (personalized notifications)', () => {
    async function addGroup(name: string) {
      const { rows } = await pool.query<{ id: string }>('INSERT INTO groups (name) VALUES ($1) RETURNING id', [name]);
      return rows[0].id;
    }
    async function addUser(groupId: string, name: string) {
      const { rows } = await pool.query<{ id: string }>(
        'INSERT INTO users (group_id, display_name) VALUES ($1, $2) RETURNING id',
        [groupId, name],
      );
      return rows[0].id;
    }
    const log = (userId: string, type: string, key: string, extra = '') =>
      pool.query(
        `INSERT INTO notification_log (user_id, notification_type, sent_for, dedupe_key${extra ? ', status' : ''})
         VALUES ($1, $2, '2026-12-06', $3${extra ? ', $4' : ''}) ON CONFLICT (user_id, dedupe_key) DO NOTHING RETURNING id`,
        extra ? [userId, type, key, extra] : [userId, type, key],
      );

    it('gives members notification defaults: their own clock unset, smart timing, 10 PM to 7 AM, two a day', async () => {
      const userId = await addUser(await addGroup('Member defaults'), 'Omar');
      const { rows } = await pool.query(
        `SELECT timezone, smart_timing, usual_log_hour, quiet_start, quiet_end, daily_cap,
                notification_channels, reminders_paused_at FROM users WHERE id = $1`,
        [userId],
      );
      expect(rows[0]).toEqual({
        timezone: null,
        smart_timing: true,
        usual_log_hour: null,
        quiet_start: 22,
        quiet_end: 7,
        daily_cap: 2,
        notification_channels: {},
        reminders_paused_at: null,
      });
    });

    it('rejects out-of-range member settings', async () => {
      const userId = await addUser(await addGroup('Member checks'), 'Sam');
      const set = (sql: string) => pool.query(`UPDATE users SET ${sql} WHERE id = $1`, [userId]);
      await expect(set('daily_cap = 4')).rejects.toThrow(/users_daily_cap_check/);
      await expect(set('daily_cap = 0')).rejects.toThrow(/users_daily_cap_check/);
      await expect(set('quiet_start = 24')).rejects.toThrow(/users_quiet_start_check/);
      await expect(set('usual_log_hour = -1')).rejects.toThrow(/users_usual_log_hour_check/);
      await expect(set(`notification_channels = '[]'`)).rejects.toThrow(/users_notification_channels_check/);
    });

    it('gives groups the new defaults and switches', async () => {
      const id = await addGroup('Group defaults');
      const { rows } = await pool.query(
        `SELECT default_smart_timing, default_quiet_start, default_quiet_end, share_finishes_enabled,
                weekly_recap_enabled, closeout_hour FROM groups WHERE id = $1`,
        [id],
      );
      expect(rows[0]).toEqual({
        default_smart_timing: true,
        default_quiet_start: 22,
        default_quiet_end: 7,
        share_finishes_enabled: true,
        weekly_recap_enabled: true,
        closeout_hour: 21,
      });
      await expect(pool.query('UPDATE groups SET closeout_hour = 24 WHERE id = $1', [id])).rejects.toThrow(
        /groups_closeout_hour_check/,
      );
    });

    it('dedupes on (user, dedupe_key), so one type can go out more than once a day', async () => {
      const userId = await addUser(await addGroup('Dedupe'), 'Layla');
      expect((await log(userId, 'milestone', 'milestone:goal-a:50')).rows).toHaveLength(1);
      expect((await log(userId, 'milestone', 'milestone:goal-b:50')).rows).toHaveLength(1);
      expect((await log(userId, 'milestone', 'milestone:goal-a:50')).rows).toHaveLength(0);
    });

    it('defaults a row to a sent push and only allows the known statuses and channels', async () => {
      const userId = await addUser(await addGroup('Statuses'), 'Adam');
      const { rows } = await log(userId, 'pace_checkin', 'pace_checkin:2026-12-06');
      const { rows: row } = await pool.query('SELECT status, channel FROM notification_log WHERE id = $1', [rows[0].id]);
      expect(row[0]).toEqual({ status: 'sent', channel: 'push' });
      expect((await log(userId, 'pace_checkin', 'pace_checkin:queued', 'queued')).rows).toHaveLength(1);
      await expect(log(userId, 'pace_checkin', 'pace_checkin:bad', 'maybe')).rejects.toThrow(/notification_log_status_check/);
      await expect(
        pool.query(
          "INSERT INTO notification_log (user_id, notification_type, sent_for, dedupe_key, channel) VALUES ($1, 'x', '2026-12-06', 'x', 'sms')",
          [userId],
        ),
      ).rejects.toThrow(/notification_log_channel_check/);
    });

    it('fits the longest planned notification type and requires a dedupe key', async () => {
      const userId = await addUser(await addGroup('Types 017'), 'Zaid');
      expect((await log(userId, 'planning_month_end_reminder_xx', 'k1')).rows).toHaveLength(1); // 30 chars
      await expect(
        pool.query("INSERT INTO notification_log (user_id, notification_type, sent_for) VALUES ($1, 'x', '2026-12-06')", [userId]),
      ).rejects.toThrow(/dedupe_key/);
    });
  });

  describe('migration 019 (goal dates and seasons)', () => {
    const MIGRATION_019 = fs.readFileSync(path.join(__dirname, '..', 'migrations', '019_goal_dates.sql'), 'utf-8');

    /** Runs `fn` in a transaction that is always rolled back, with one member to hang goals on. */
    async function inScratch(fn: (client: PoolClient, userId: string, groupId: string) => Promise<void>) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: g } = await client.query("INSERT INTO groups (name) VALUES ('Migration 019') RETURNING id");
        const { rows: u } = await client.query(
          "INSERT INTO users (group_id, display_name) VALUES ($1, 'Maryam') RETURNING id",
          [g[0].id],
        );
        await fn(client, u[0].id, g[0].id);
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    }

    const addGoal = (client: PoolClient, userId: string, periodKey: string, extra: Record<string, unknown> = {}) => {
      const cols = { user_id: userId, period_key: periodKey, title: 'T', target_value: 1, unit: 'pages', frequency_type: 'total', ...extra };
      const keys = Object.keys(cols);
      return client.query(
        `INSERT INTO goals (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})
         RETURNING id, period_key, start_date::text, end_date::text, season_id`,
        Object.values(cols),
      );
    };

    it('gives every existing goal the dates of its month, even an impossible month', async () => {
      await inScratch(async (client, userId) => {
        await client.query(
          `DROP TABLE seasons CASCADE;
           DROP TRIGGER goals_fill_dates ON goals;
           DROP FUNCTION goals_fill_dates();
           ALTER TABLE goals DROP COLUMN start_date, DROP COLUMN end_date, DROP COLUMN schedule, DROP COLUMN season_id`,
        );
        for (const key of ['2026-01', '2026-02', '2028-02', '2026-04', '2026-13', '0000-01']) {
          await client.query(
            `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, created_at)
             VALUES ($1, $2, $3, 1, 'pages', 'total', '2026-06-15T12:00:00Z')`,
            [userId, key, key],
          );
        }
        await client.query(MIGRATION_019);
        const { rows } = await client.query(
          'SELECT title, period_key, start_date::text, end_date::text FROM goals WHERE user_id = $1 ORDER BY title',
          [userId],
        );
        expect(rows.map((r) => [r.title, r.period_key, r.start_date, r.end_date])).toEqual([
          ['0000-01', '2026-06', '2026-06-01', '2026-06-30'],
          ['2026-01', '2026-01', '2026-01-01', '2026-01-31'],
          ['2026-02', '2026-02', '2026-02-01', '2026-02-28'],
          ['2026-04', '2026-04', '2026-04-01', '2026-04-30'],
          ['2026-13', '2026-06', '2026-06-01', '2026-06-30'],
          ['2028-02', '2028-02', '2028-02-01', '2028-02-29'],
        ]);
      });
    });

    it('fills in dates for an insert that only knows period_key, and keeps dates that are given', async () => {
      await inScratch(async (client, userId) => {
        expect((await addGoal(client, userId, '2027-02')).rows[0]).toMatchObject({
          start_date: '2027-02-01',
          end_date: '2027-02-28',
        });
        const { rows } = await addGoal(client, userId, '2027-01', { start_date: '2027-02-08', end_date: '2027-03-08' });
        expect(rows[0]).toMatchObject({ period_key: '2027-02', start_date: '2027-02-08', end_date: '2027-03-08' });
      });
    });

    it('moves period_key with the start date', async () => {
      await inScratch(async (client, userId) => {
        const { rows } = await addGoal(client, userId, '2027-02');
        const moved = await client.query(
          "UPDATE goals SET start_date = '2027-01-31', end_date = '2027-03-01' WHERE id = $1 RETURNING period_key",
          [rows[0].id],
        );
        expect(moved.rows[0].period_key).toBe('2027-01');
      });
    });

    it('refuses an end before the start', async () => {
      await inScratch(async (client, userId) => {
        await expect(
          addGoal(client, userId, '2027-02', { start_date: '2027-02-08', end_date: '2027-02-07' }),
        ).rejects.toThrow(/goals_dates_in_order/);
      });
    });

    it('leaves a goal its dates when its season is deleted', async () => {
      await inScratch(async (client, userId, groupId) => {
        const { rows: s } = await client.query(
          "INSERT INTO seasons (group_id, name, start_date, end_date) VALUES ($1, 'Ramadan 2027', '2027-02-08', '2027-03-08') RETURNING id",
          [groupId],
        );
        const { rows } = await addGoal(client, userId, '2027-02', {
          start_date: '2027-02-08', end_date: '2027-03-08', season_id: s[0].id,
        });
        await client.query('DELETE FROM seasons WHERE id = $1', [s[0].id]);
        const { rows: after } = await client.query(
          'SELECT season_id, start_date::text, end_date::text FROM goals WHERE id = $1',
          [rows[0].id],
        );
        expect(after[0]).toEqual({ season_id: null, start_date: '2027-02-08', end_date: '2027-03-08' });
      });
    });
  });

  describe('migration 020 (big goals)', () => {
    async function inScratch(fn: (client: PoolClient, userId: string) => Promise<void>) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: g } = await client.query("INSERT INTO groups (name) VALUES ('Migration 020') RETURNING id");
        const { rows: u } = await client.query(
          "INSERT INTO users (group_id, display_name) VALUES ($1, 'Maryam') RETURNING id",
          [g[0].id],
        );
        await fn(client, u[0].id);
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    }

    const addBig = (client: PoolClient, userId: string, title = 'Run a sub-20 5K', note: string | null = null) =>
      client.query('INSERT INTO big_goals (user_id, title, note) VALUES ($1, $2, $3) RETURNING id', [userId, title, note]);

    const addGoal = async (client: PoolClient, userId: string, bigId: string) =>
      (
        await client.query(
          `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, big_goal_id)
           VALUES ($1, '2027-02', 'T', 1, 'pages', 'total', $2) RETURNING id`,
          [userId, bigId],
        )
      ).rows[0].id;

    it.each([
      ['a blank title', ['   ', null], /big_goals_title/],
      ['a title over 120', ['x'.repeat(121), null], /too long/],
      ['a note over 300', ['T', 'x'.repeat(301)], /too long/],
    ] as const)('refuses %s', async (_name, [title, note], error) => {
      await inScratch(async (client, userId) => {
        await expect(addBig(client, userId, title, note)).rejects.toThrow(error);
      });
    });

    it('takes a goal off a deleted big goal and keeps the goal', async () => {
      await inScratch(async (client, userId) => {
        const bigId = (await addBig(client, userId)).rows[0].id;
        const goalId = await addGoal(client, userId, bigId);
        await client.query('DELETE FROM big_goals WHERE id = $1', [bigId]);
        const { rows } = await client.query('SELECT big_goal_id FROM goals WHERE id = $1', [goalId]);
        expect(rows).toEqual([{ big_goal_id: null }]);
      });
    });

    it('goes with its owner', async () => {
      await inScratch(async (client, userId) => {
        await addBig(client, userId);
        await client.query('DELETE FROM users WHERE id = $1', [userId]);
        const { rows } = await client.query('SELECT 1 FROM big_goals WHERE user_id = $1', [userId]);
        expect(rows).toEqual([]);
      });
    });
  });

  it('goals table has goal_type column from migration 002', async () => {
    const { rows } = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'goals' AND column_name = 'goal_type'`,
    );
    expect(rows).toHaveLength(1);
  });

  it('goals table has start_value column from migration 002', async () => {
    const { rows } = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'goals' AND column_name = 'start_value'`,
    );
    expect(rows).toHaveLength(1);
  });
});
