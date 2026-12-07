/*
 * The `reporting` schema (migration 016) and the read-only `grafana_ro` login, against real
 * Postgres. Two things matter here: the views answer what the Product usage dashboard asks,
 * and nothing identifying or valuable can leak through them or around them.
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});

import { Client } from 'pg';
import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import { cleanTestDb, resolveTestDatabaseUrl, teardownTestDb } from '../../test/db';
import { ensureReportingRole, REPORTING_ROLE } from '../reportingRoleService';

/** Every column each view may ever expose. Adding one is a privacy decision: edit this list on purpose. */
const ALLOWED_COLUMNS: Record<string, string[]> = {
  members: ['id', 'group_id', 'role', 'created_at', 'last_active_at', 'claimed', 'push_reminders_enabled', 'has_push_subscription'],
  groups: ['id', 'created_at', 'member_count'],
  progress_events: ['created_at', 'user_id', 'group_id', 'goal_id'],
  daily_completions: ['completed_date', 'created_at', 'user_id', 'group_id'],
  likes: ['created_at', 'user_id', 'group_id'],
  goals: ['id', 'created_at', 'user_id', 'group_id', 'frequency_type', 'goal_type', 'status', 'is_archived'],
  signups: ['created_at', 'email_verified', 'sign_in_method', 'in_a_group'],
  notifications: ['created_at', 'day', 'user_id', 'group_id', 'notification_type', 'category', 'channel', 'status', 'opened'],
};

// Strings that exist only in the seeded base tables and must never come out of a view
const SECRETS = [
  'SecretAlice', 'SecretBob', 'SecretGroup', '#abcdef', 'SecretGoalTitle', 'SecretNote',
  'secret-unit', 'secret.person@example.com', 'Secret Login Name', 'secret-endpoint',
  'secret-p256dh', 'secret-auth-key', 'secret-session-token', 'secret-password-hash',
  'SecretPushTitle', 'SecretPushBody', '/secret-deep-link',
];

const AUTH_ID = 'reporting-test-auth-user';
const PASSWORD = 'test-password';

let groupId: string;
let aliceId: string;
let bobId: string;
let goalId: string;

function roClient(password = PASSWORD): Client {
  const url = new URL(resolveTestDatabaseUrl());
  url.username = REPORTING_ROLE;
  url.password = password;
  return new Client({ connectionString: url.toString() });
}

async function cleanAuth() {
  await pool.query('DELETE FROM auth_user WHERE "id" = $1', [AUTH_ID]);
}

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  await cleanAuth();

  await pool.query(
    `INSERT INTO auth_user ("id", "name", "email", "emailVerified") VALUES ($1, 'Secret Login Name', 'secret.person@example.com', TRUE)`,
    [AUTH_ID],
  );
  await pool.query(
    `INSERT INTO auth_account ("id", "accountId", "providerId", "userId", "password")
     VALUES ('reporting-test-account', 'secret.person@example.com', 'credential', $1, 'secret-password-hash')`,
    [AUTH_ID],
  );
  await pool.query(
    `INSERT INTO auth_session ("id", "expiresAt", "token", "userId")
     VALUES ('reporting-test-session', NOW() + INTERVAL '1 day', 'secret-session-token', $1)`,
    [AUTH_ID],
  );

  groupId = (await pool.query('INSERT INTO groups (name) VALUES ($1) RETURNING id', ['SecretGroup'])).rows[0].id;
  aliceId = (
    await pool.query(
      `INSERT INTO users (group_id, display_name, avatar_color, auth_user_id, role, push_reminders_enabled, last_active_at)
       VALUES ($1, 'SecretAlice', '#abcdef', $2, 'admin', TRUE, '2026-04-02T10:00:00Z') RETURNING id`,
      [groupId, AUTH_ID],
    )
  ).rows[0].id;
  bobId = (
    await pool.query(`INSERT INTO users (group_id, display_name) VALUES ($1, 'SecretBob') RETURNING id`, [groupId])
  ).rows[0].id;
  await pool.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, 'secret-endpoint', 'secret-p256dh', 'secret-auth-key')`,
    [aliceId],
  );
  goalId = (
    await pool.query(
      `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, created_at)
       VALUES ($1, '2026-04', 'SecretGoalTitle', 10, 'secret-unit', 'weekly', '2026-04-01T09:00:00Z') RETURNING id`,
      [aliceId],
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO progress_entries (goal_id, value, logged_for, note, created_at)
     VALUES ($1, 7.5, '2026-04-02', 'SecretNote', '2026-04-02T10:00:00Z'),
            ($1, 2.5, '2026-04-03', NULL, '2026-04-03T10:00:00Z')`,
    [goalId],
  );
  await pool.query(
    `INSERT INTO daily_completions (user_id, completed_date, created_at) VALUES ($1, '2026-04-02', '2026-04-02T21:00:00Z')`,
    [aliceId],
  );
  await pool.query(
    `INSERT INTO likes (goal_id, liked_for, liker_user_id, created_at) VALUES ($1, '2026-04-02', $2, '2026-04-02T12:00:00Z')`,
    [goalId, bobId],
  );

  // A sent, opened milestone push (its payload and the admin who triggered it are secret) and a
  // queued email; the view shows when, who, what kind and whether it was opened
  await pool.query(
    `INSERT INTO notification_log
       (user_id, notification_type, category, channel, goal_id, sent_by, sent_for, dedupe_key, status, opened_at, payload, sent_at)
     VALUES
       ($1, 'milestone', 'milestone', 'push', $3, $2, '2026-04-02', 'milestone:secret:50', 'sent',
        '2026-04-02T11:00:00Z',
        '{"title":"SecretPushTitle","body":"SecretPushBody","url":"/secret-deep-link"}', '2026-04-02T10:30:00Z'),
       ($1, 'weekly_recap', 'recap', 'email', NULL, NULL, '2026-04-05', 'weekly_recap:2026-04-05', 'queued',
        NULL, NULL, '2026-04-05T22:00:00Z')`,
    [aliceId, bobId, goalId],
  );

  await ensureReportingRole(PASSWORD);
});

afterAll(async () => {
  await cleanTestDb(pool);
  await cleanAuth();
  await teardownTestDb(pool);
});

describe('reporting views', () => {
  it('exist exactly as the allowlist says, with no other column', async () => {
    const { rows } = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'reporting' ORDER BY table_name, ordinal_position`,
    );
    const actual: Record<string, string[]> = {};
    for (const r of rows) (actual[r.table_name] ??= []).push(r.column_name);
    expect(Object.keys(actual).sort()).toEqual(Object.keys(ALLOWED_COLUMNS).sort());
    for (const [view, columns] of Object.entries(ALLOWED_COLUMNS)) {
      expect([...actual[view]].sort()).toEqual([...columns].sort());
    }
  });

  it('are views, not tables, so they hold no copy of the data', async () => {
    const { rows } = await pool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'reporting' AND table_type <> 'VIEW'`,
    );
    expect(rows).toEqual([]);
  });

  it('return the expected rows', async () => {
    const members = (await pool.query('SELECT * FROM reporting.members ORDER BY claimed DESC')).rows;
    expect(members).toHaveLength(2);
    expect(members[0]).toMatchObject({
      id: aliceId, group_id: groupId, role: 'admin', claimed: true,
      push_reminders_enabled: true, has_push_subscription: true,
    });
    expect(members[1]).toMatchObject({ id: bobId, claimed: false, has_push_subscription: false, last_active_at: null });

    expect((await pool.query('SELECT * FROM reporting.groups')).rows).toEqual([
      expect.objectContaining({ id: groupId, member_count: 2 }),
    ]);

    const events = (await pool.query('SELECT * FROM reporting.progress_events ORDER BY created_at')).rows;
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ user_id: aliceId, group_id: groupId, goal_id: goalId });

    expect((await pool.query('SELECT * FROM reporting.daily_completions')).rows).toEqual([
      expect.objectContaining({ user_id: aliceId, group_id: groupId }),
    ]);

    // The liker, not the goal's owner
    expect((await pool.query('SELECT * FROM reporting.likes')).rows).toEqual([
      expect.objectContaining({ user_id: bobId, group_id: groupId }),
    ]);

    expect((await pool.query('SELECT * FROM reporting.goals')).rows).toEqual([
      expect.objectContaining({
        id: goalId, user_id: aliceId, group_id: groupId,
        frequency_type: 'weekly', goal_type: 'accumulation', status: 'active', is_archived: false,
      }),
    ]);

    const notifications = (await pool.query('SELECT * FROM reporting.notifications ORDER BY created_at')).rows;
    expect(notifications).toHaveLength(2);
    expect(notifications[0]).toMatchObject({
      user_id: aliceId, group_id: groupId, notification_type: 'milestone', category: 'milestone',
      channel: 'push', status: 'sent', opened: true,
    });
    expect(notifications[0].created_at).toEqual(new Date('2026-04-02T10:30:00Z'));
    // day is the member's local date (sent_for), not the UTC date of sent_at
    expect((await pool.query('SELECT day::text FROM reporting.notifications ORDER BY created_at')).rows).toEqual([
      { day: '2026-04-02' },
      { day: '2026-04-05' },
    ]);
    expect(notifications[1]).toMatchObject({
      notification_type: 'weekly_recap', category: 'recap', channel: 'email', status: 'queued', opened: false,
    });

    const signups = (await pool.query('SELECT * FROM reporting.signups')).rows.filter((r) => r.in_a_group);
    expect(signups).toEqual([
      expect.objectContaining({ email_verified: true, sign_in_method: 'credential', in_a_group: true }),
    ]);
  });

  it('never contain anything from the seeded names, notes, values, emails or secrets', async () => {
    const dump: string[] = [];
    for (const view of Object.keys(ALLOWED_COLUMNS)) {
      const { rows } = await pool.query(`SELECT * FROM reporting.${view}`);
      dump.push(JSON.stringify(rows));
    }
    const all = dump.join('\n');
    for (const secret of SECRETS) expect(all).not.toContain(secret);
    expect(all).not.toContain('7.5');
  });
});

describe('the grafana_ro login', () => {
  it('is idempotent and follows a password change', async () => {
    await ensureReportingRole(PASSWORD);
    await ensureReportingRole('another-password');

    const stale = roClient(PASSWORD);
    await expect(stale.connect()).rejects.toThrow(/password authentication failed/);
    const fresh = roClient('another-password');
    await fresh.connect();
    await fresh.end();

    await ensureReportingRole(PASSWORD);
  });

  it('can read every reporting view', async () => {
    const client = roClient();
    await client.connect();
    try {
      for (const view of Object.keys(ALLOWED_COLUMNS)) {
        await expect(client.query(`SELECT * FROM reporting.${view}`)).resolves.toBeDefined();
      }
      const { rows } = await client.query('SELECT COUNT(*)::int AS n FROM reporting.progress_events');
      expect(rows[0].n).toBe(2);
    } finally {
      await client.end();
    }
  });

  it('has no access to the base tables', async () => {
    const client = roClient();
    await client.connect();
    try {
      for (const table of [
        'users', 'groups', 'goals', 'progress_entries', 'likes', 'daily_completions', 'push_subscriptions', 'notification_log',
        'auth_user', 'auth_session', 'auth_account', 'auth_verification', 'schema_migrations',
      ]) {
        await expect(client.query(`SELECT * FROM public.${table}`)).rejects.toThrow(/permission denied/);
      }
    } finally {
      await client.end();
    }
  });

  it('cannot write: not to a view, not to a table, not even in a read-write transaction', async () => {
    const client = roClient();
    await client.connect();
    try {
      await expect(
        client.query(`INSERT INTO reporting.members (id, group_id) VALUES (gen_random_uuid(), '${groupId}')`),
      ).rejects.toThrow(/permission denied|read-only/);
      await expect(client.query(`UPDATE reporting.members SET role = 'admin'`)).rejects.toThrow(/permission denied|read-only/);
      await expect(client.query(`DELETE FROM reporting.members`)).rejects.toThrow(/permission denied|read-only/);

      // Read-only by default, and still denied when the session asks for a read-write transaction
      await client.query('BEGIN READ WRITE');
      await expect(client.query(`UPDATE reporting.members SET role = 'admin'`)).rejects.toThrow(/permission denied/);
      await client.query('ROLLBACK');
      for (const sql of [
        `INSERT INTO public.groups (name) VALUES ('x')`,
        `UPDATE public.users SET role = 'admin'`,
        `DELETE FROM public.progress_entries`,
        `CREATE TABLE public.nope (id int)`,
        `CREATE TABLE reporting.nope (id int)`,
        `CREATE SCHEMA nope`,
      ]) {
        await client.query('BEGIN READ WRITE');
        await expect(client.query(sql)).rejects.toThrow(/permission denied/);
        await client.query('ROLLBACK');
      }
    } finally {
      await client.end();
    }
  });

  it('opens read-only transactions with a statement timeout and a connection limit', async () => {
    const client = roClient();
    await client.connect();
    try {
      expect((await client.query('SHOW default_transaction_read_only')).rows[0].default_transaction_read_only).toBe('on');
      expect((await client.query('SHOW statement_timeout')).rows[0].statement_timeout).toBe('10s');
    } finally {
      await client.end();
    }
    const { rows } = await pool.query('SELECT rolconnlimit FROM pg_roles WHERE rolname = $1', [REPORTING_ROLE]);
    expect(rows[0].rolconnlimit).toBe(5);
  });
});
