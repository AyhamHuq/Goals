-- Reporting views: site-wide product usage for the monitoring stack's Grafana dashboard.
--
-- The `reporting` schema holds the ONLY data the read-only `grafana_ro` login (created at server
-- start when REPORTING_DB_PASSWORD is set, see reportingRoleService.ts) can read. The views are
-- owned by the migration's user and Postgres runs a view with its owner's rights, so that login
-- needs no access to any table in `public`.
--
-- Privacy rule: ids (UUIDs), timestamps, dates, flags and short categorical values only. NEVER
-- add a name, display name, email, avatar colour, phone, goal title, note, unit, progress
-- value or amount, push endpoint or key, token, or anything from auth_session, auth_account or
-- auth_verification (apart from the provider name below). A new column goes through that test.
--
-- Events are one row each (not pre-aggregated), so Grafana buckets them by its own time range
-- and timezone.
--
-- Adds a schema and views only; existing behaviour is unchanged.

CREATE SCHEMA IF NOT EXISTS reporting;

-- ── Members (profiles) ─────────────────────────────────────────────────────

CREATE VIEW reporting.members AS
SELECT
  u.id,
  u.group_id,
  u.role,
  u.created_at,
  u.last_active_at,
  (u.auth_user_id IS NOT NULL) AS claimed,
  u.push_reminders_enabled,
  EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id) AS has_push_subscription
FROM users u;

COMMENT ON VIEW reporting.members IS
  'One row per member profile. claimed = a login is linked. No names, colours or contact details.';

-- ── Groups ─────────────────────────────────────────────────────────────────

CREATE VIEW reporting.groups AS
SELECT
  g.id,
  g.created_at,
  (SELECT COUNT(*) FROM users u WHERE u.group_id = g.id)::int AS member_count
FROM groups g;

COMMENT ON VIEW reporting.groups IS
  'One row per group. No name and no invite code.';

-- ── Events ─────────────────────────────────────────────────────────────────

-- One row per progress entry: when, by whom, on which goal. Never the value, unit or note.
CREATE VIEW reporting.progress_events AS
SELECT
  pe.created_at,
  g.user_id,
  u.group_id,
  pe.goal_id
FROM progress_entries pe
JOIN goals g ON g.id = pe.goal_id
JOIN users u ON u.id = g.user_id;

COMMENT ON VIEW reporting.progress_events IS
  'One row per progress entry (the moment it was saved). No value, unit or note.';

-- One row per member per closed-out day
CREATE VIEW reporting.daily_completions AS
SELECT
  dc.completed_date,
  dc.created_at,
  dc.user_id,
  u.group_id
FROM daily_completions dc
JOIN users u ON u.id = dc.user_id;

COMMENT ON VIEW reporting.daily_completions IS
  'One row per member per closed-out day.';

-- One row per cheer; user_id is the member who gave it
CREATE VIEW reporting.likes AS
SELECT
  l.created_at,
  l.liker_user_id AS user_id,
  u.group_id
FROM likes l
JOIN users u ON u.id = l.liker_user_id;

COMMENT ON VIEW reporting.likes IS
  'One row per cheer. user_id is the member who gave it.';

-- ── Goals ──────────────────────────────────────────────────────────────────

CREATE VIEW reporting.goals AS
SELECT
  g.id,
  g.created_at,
  g.user_id,
  u.group_id,
  g.frequency_type,
  g.goal_type,
  g.status,
  g.is_archived
FROM goals g
JOIN users u ON u.id = g.user_id;

COMMENT ON VIEW reporting.goals IS
  'One row per goal: categorical fields only. No title, target, unit or category name.';

-- ── Sign-ups ───────────────────────────────────────────────────────────────

-- One row per login. No id, name or email: only when it was created and how it signs in.
-- sign_in_method is the provider of the login's oldest account row ('credential' = email and
-- password, 'google'); in_a_group = the login has a member profile.
CREATE VIEW reporting.signups AS
SELECT
  au."createdAt" AS created_at,
  au."emailVerified" AS email_verified,
  COALESCE(
    (SELECT a."providerId" FROM auth_account a
      WHERE a."userId" = au."id" ORDER BY a."createdAt" LIMIT 1),
    'unknown'
  ) AS sign_in_method,
  EXISTS (SELECT 1 FROM users u WHERE u.auth_user_id = au."id") AS in_a_group
FROM auth_user au;

COMMENT ON VIEW reporting.signups IS
  'One row per login: created_at, email_verified, sign_in_method, in_a_group. No id, name or email.';
