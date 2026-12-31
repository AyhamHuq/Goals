# Architecture Reference

Technical reference for Family Goal Tracker: the database schema, the HTTP API, authentication and groups, and the pacing math. For setup see [docs/development.md](docs/development.md), for environment variables [docs/configuration.md](docs/configuration.md), and for deployment [docs/self-hosting.md](docs/self-hosting.md).

The system is three containers: an nginx **client** that serves the React app and proxies `/api`, an Express **server**, and **PostgreSQL 16**. The server owns every rule (access, pacing, streaks); the client is presentational.

## Full Database Schema

```sql
CREATE TABLE IF NOT EXISTS groups (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        VARCHAR(100) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id              UUID NOT NULL REFERENCES groups(id),
    display_name          VARCHAR(100) NOT NULL,
    avatar_color          VARCHAR(7) NOT NULL DEFAULT '#1976d2',
    sort_order            SMALLINT NOT NULL DEFAULT 0,
    last_active_at        TIMESTAMPTZ,
    push_reminders_enabled BOOLEAN NOT NULL DEFAULT FALSE,   -- 004/006 (the daily reminder switch)
    reminder_hour         SMALLINT NOT NULL DEFAULT 20 CHECK (reminder_hour BETWEEN 0 AND 23),   -- 004, constrained in 015
    phone                 VARCHAR(20),                         -- 001, unused
    -- 017: personalized notifications (see "Personalized notifications")
    timezone              VARCHAR(64),                         -- IANA name from the browser; NULL = APP_TIMEZONE
    smart_timing          BOOLEAN NOT NULL DEFAULT TRUE,       -- check in at usual_log_hour instead of reminder_hour
    usual_log_hour        SMALLINT CHECK (usual_log_hour BETWEEN 0 AND 23),   -- learned nightly; NULL = not enough logs yet
    quiet_start           SMALLINT NOT NULL DEFAULT 22 CHECK (quiet_start BETWEEN 0 AND 23),
    quiet_end             SMALLINT NOT NULL DEFAULT 7 CHECK (quiet_end BETWEEN 0 AND 23),
    daily_cap             SMALLINT NOT NULL DEFAULT 2 CHECK (daily_cap BETWEEN 1 AND 3),   -- pushes a day
    notification_channels JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(notification_channels) = 'object'),  -- overrides of DEFAULT_CHANNELS
    reminders_paused_at   TIMESTAMPTZ,                         -- set by the lapse journey's last step, cleared by any log
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_group ON users(group_id);

CREATE TABLE IF NOT EXISTS categories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id    UUID NOT NULL REFERENCES groups(id),
    name        VARCHAR(100) NOT NULL,
    icon        VARCHAR(50),     -- icon key (scale, pulse, speech, book, case, bookmark, cap, heart, leaf, star), not an emoji
    sort_order  SMALLINT NOT NULL DEFAULT 0,
    goal_type   VARCHAR(15) NOT NULL DEFAULT 'accumulation' CHECK (goal_type IN ('accumulation','measurement')),  -- 013
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- 014: approval (see "Goal types & approval"); existing rows are 'approved'
    status        VARCHAR(10) NOT NULL DEFAULT 'approved' CHECK (status IN ('pending','approved','rejected')),
    proposed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    decided_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    decided_at    TIMESTAMPTZ,
    decision_note VARCHAR(300)
    -- 001's UNIQUE(group_id, name) was replaced in 014 by the partial index below
);
CREATE UNIQUE INDEX categories_group_name_idx ON categories (group_id, lower(name)) WHERE status <> 'rejected';  -- 014

-- 013: the units a goal type can be tracked in, with the exchange rates between them
CREATE TABLE category_units (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    name        VARCHAR(50) NOT NULL,
    to_base     NUMERIC CHECK (to_base IS NULL OR to_base > 0),   -- how many main units one of this unit is; NULL = no rate yet
    is_main     BOOLEAN NOT NULL DEFAULT FALSE,                   -- the main unit is always to_base = 1
    sort_order  SMALLINT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (NOT is_main OR COALESCE(to_base, 0) = 1),
    -- 014: approval, same columns as categories
    status        VARCHAR(10) NOT NULL DEFAULT 'approved' CHECK (status IN ('pending','approved','rejected')),
    proposed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    decided_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    decided_at    TIMESTAMPTZ,
    decision_note VARCHAR(300)
);
-- 014 made this partial: a rejected unit does not block proposing the same name again
CREATE UNIQUE INDEX category_units_name_idx ON category_units (category_id, lower(name)) WHERE status <> 'rejected';
CREATE UNIQUE INDEX category_units_one_main_idx ON category_units (category_id) WHERE is_main;

-- 019: a named stretch of days a group shares (Ramadan). Goals on it take its dates
CREATE TABLE seasons (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id    UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    name        VARCHAR(60) NOT NULL,
    start_date  DATE NOT NULL,
    end_date    DATE NOT NULL,        -- inclusive, not before start_date
    created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX seasons_name_idx ON seasons (group_id, lower(name));
CREATE INDEX seasons_group_dates_idx ON seasons (group_id, start_date);

-- 020: what a member works toward that is not logged itself; smaller goals point at it. Nothing about
-- pace, averages, streaks or reminders reads this table
CREATE TABLE big_goals (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       VARCHAR(120) NOT NULL,  -- not blank
    note        VARCHAR(300),
    target_date DATE,                   -- "by when"
    achieved_on DATE,                   -- set by the owner; NULL while open
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_big_goals_user ON big_goals (user_id, created_at);

CREATE TABLE IF NOT EXISTS goals (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id),
    category_id     UUID REFERENCES categories(id),
    period_key      CHAR(7) NOT NULL,   -- the month the goal starts in; kept in step with start_date
    start_date      DATE NOT NULL,      -- 019
    end_date        DATE NOT NULL,      -- 019: inclusive, not before start_date
    schedule        JSONB,              -- 019: how the work is spread (GoalSchedule); NULL = steady
    season_id       UUID REFERENCES seasons(id) ON DELETE SET NULL,  -- 019
    big_goal_id     UUID REFERENCES big_goals(id) ON DELETE SET NULL,  -- 020: always the same owner's (checked by the API)
    title           VARCHAR(255) NOT NULL,
    target_value    NUMERIC(10,2) NOT NULL,
    unit            VARCHAR(50) NOT NULL,
    frequency_type  VARCHAR(10) NOT NULL CHECK (frequency_type IN ('total','daily','weekly')),
    goal_type       VARCHAR(15) NOT NULL DEFAULT 'accumulation' CHECK (goal_type IN ('accumulation','measurement')),  -- 002
    start_value     NUMERIC(10,2),   -- 002: where a measurement goal starts (NULL after review switched a goal to a measurement type: no progress yet)
    status          VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','rejected')),  -- 014
    is_archived     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_goals_user_period ON goals(user_id, period_key);
CREATE INDEX IF NOT EXISTS idx_goals_category ON goals(category_id);
CREATE INDEX idx_goals_user_dates ON goals (user_id, end_date, start_date);                -- 019
CREATE INDEX idx_goals_season ON goals (season_id) WHERE season_id IS NOT NULL;            -- 019
CREATE INDEX idx_goals_big_goal ON goals (big_goal_id) WHERE big_goal_id IS NOT NULL;      -- 020
-- 019: trigger goals_fill_dates (BEFORE INSERT OR UPDATE OF start_date, end_date) fills missing dates
-- with the month in period_key and sets period_key from start_date, so code that only knows
-- period_key (the previous release after a rollback) keeps working

CREATE TABLE IF NOT EXISTS progress_entries (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    goal_id      UUID NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    value        NUMERIC(12,4) NOT NULL,  -- in the goal's unit: an amount, or the reading (021: four decimals)
    logged_for   DATE NOT NULL,
    note         VARCHAR(500),
    logged_unit  VARCHAR(50),    -- original unit entered by user (if different from goal unit)
    logged_value NUMERIC(10,2),  -- original value entered by user before conversion
    is_change    BOOLEAN NOT NULL DEFAULT FALSE,  -- 021: logged_value (signed) in logged_unit is a change from the
                                                  -- reading before; value is the reading it leads to
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT progress_entries_change_has_amount CHECK (NOT is_change OR (logged_value IS NOT NULL AND logged_unit IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_progress_goal ON progress_entries(goal_id);
CREATE INDEX IF NOT EXISTS idx_progress_logged_for ON progress_entries(goal_id, logged_for);

CREATE TABLE IF NOT EXISTS push_subscriptions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint    TEXT NOT NULL,
    p256dh      TEXT NOT NULL,
    auth        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(user_id, endpoint)
);
CREATE INDEX IF NOT EXISTS idx_push_sub_user ON push_subscriptions(user_id);

-- 005: one row per member per closed-out day; a closed-out day counts toward the streak
CREATE TABLE IF NOT EXISTS daily_completions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id),
    completed_date  DATE NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(user_id, completed_date)
);
CREATE INDEX IF NOT EXISTS idx_daily_completions_user ON daily_completions(user_id, completed_date);

-- 007: a cheer from one member on another's goal for one day
CREATE TABLE IF NOT EXISTS likes (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    goal_id       UUID NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    liked_for     DATE NOT NULL,
    liker_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(goal_id, liked_for, liker_user_id)
);
CREATE INDEX IF NOT EXISTS idx_likes_goal ON likes(goal_id);
CREATE INDEX IF NOT EXISTS idx_likes_user ON likes(liker_user_id);

-- 004 (+ sent_by in 015, reshaped in 017): every push and email a member is sent. notification_type is a
-- NotificationKind (notifications/types.ts). UNIQUE(user_id, dedupe_key) is what makes a claim atomic:
-- a key is sent at most once (see "Personalized notifications" for the key conventions).
CREATE TABLE IF NOT EXISTS notification_log (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           UUID NOT NULL REFERENCES users(id),
    notification_type VARCHAR(32) NOT NULL,                     -- 017: widened from 20
    sent_for          DATE NOT NULL,                            -- the member's local date it was for
    sent_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    twilio_sid        VARCHAR(50),                              -- unused since the move to Web Push
    sent_by           UUID REFERENCES users(id) ON DELETE SET NULL,   -- 015: the admin who sent a nudge
    category          VARCHAR(16),                              -- 017: a Category (pace, streak, family, ...)
    channel           VARCHAR(8) NOT NULL DEFAULT 'push' CHECK (channel IN ('push','email')),
    goal_id           UUID REFERENCES goals(id) ON DELETE SET NULL,
    status            VARCHAR(8) NOT NULL DEFAULT 'sent' CHECK (status IN ('queued','sent','skipped','failed')),
    deliver_after     TIMESTAMPTZ,                              -- queued sends (quiet hours, snooze) go out after this
    opened_at         TIMESTAMPTZ,                              -- set when the notification is tapped
    payload           JSONB,                                    -- title, body, url, ... for a queued send
    dedupe_key        VARCHAR(160) NOT NULL,                    -- 017: backfilled as type || ':' || sent_for
    CONSTRAINT notification_log_user_dedupe_key UNIQUE (user_id, dedupe_key)   -- 017: replaced UNIQUE(user_id, notification_type, sent_for)
);
CREATE INDEX IF NOT EXISTS idx_notification_log_user ON notification_log(user_id);
CREATE INDEX notification_log_day_idx ON notification_log (sent_for, notification_type);   -- 015
CREATE INDEX notification_log_user_sent_idx ON notification_log (user_id, sent_at);       -- 017: the daily cap
CREATE INDEX notification_log_queued_idx ON notification_log (deliver_after) WHERE status = 'queued';   -- 017
CREATE INDEX progress_entries_goal_created_idx ON progress_entries (goal_id, created_at);  -- 017: usual log hour

-- 008/009 (+ audit columns in 015): the group's gift card challenge
CREATE TABLE IF NOT EXISTS gift_card_challenges (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id         UUID NOT NULL REFERENCES groups(id),
    start_date       DATE NOT NULL,
    end_date         DATE NOT NULL,
    status           VARCHAR(20) NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active', 'judging', 'completed', 'cancelled')),
    winner_id        UUID REFERENCES users(id),
    awarded_at       TIMESTAMPTZ,
    gift_card_name   VARCHAR(200),                  -- 009
    gift_card_amount VARCHAR(50),                   -- 009
    leader_id        UUID REFERENCES users(id),     -- 009: the current leader, set by an admin
    leader_name      VARCHAR(100),                  -- 009
    created_by       UUID REFERENCES users(id) ON DELETE SET NULL,   -- 015
    leader_set_by    UUID REFERENCES users(id) ON DELETE SET NULL,   -- 015
    leader_set_at    TIMESTAMPTZ,                                    -- 015
    awarded_by       UUID REFERENCES users(id) ON DELETE SET NULL,   -- 015
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gcc_group_status ON gift_card_challenges(group_id, status);

-- 015: every leader change, so the export can show them
CREATE TABLE challenge_leader_changes (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    challenge_id UUID NOT NULL REFERENCES gift_card_challenges(id) ON DELETE CASCADE,
    leader_id    UUID REFERENCES users(id) ON DELETE SET NULL,
    leader_name  VARCHAR(100) NOT NULL,
    set_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    set_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX challenge_leader_changes_challenge_idx ON challenge_leader_changes(challenge_id, set_at);

-- 015: export history. Only the settings are stored; the files are rebuilt on download.
CREATE TABLE group_exports (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id    UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    files       TEXT[] NOT NULL,       -- 1-4 of 'activity', 'goals', 'weekly', 'challenges'
    range_label VARCHAR(40) NOT NULL,
    from_date   DATE,                  -- NULL = from the beginning
    to_date     DATE NOT NULL,         -- pinned, so a re-download covers the same days
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX group_exports_group_idx ON group_exports(group_id, created_at DESC);

-- Accounts (migrations 010 + 011). See "Authentication" below.
-- Better Auth identity tables (hand-written in 010_auth_tables.sql; column names are Better
-- Auth's own quoted camelCase). Renamed from user/session/account/verification via modelName.
--   auth_user          (id TEXT PK, name, email UNIQUE, "emailVerified", image, "createdAt", "updatedAt")
--   auth_session       (id TEXT PK, "expiresAt", token UNIQUE, "ipAddress", "userAgent", "userId" -> auth_user ON DELETE CASCADE, ...)
--   auth_account       (id TEXT PK, "accountId", "providerId", "userId" -> auth_user ON DELETE CASCADE, password, OAuth tokens, ...)
--   auth_verification  (id TEXT PK, identifier, value, "expiresAt", ...)

ALTER TABLE users
    ADD COLUMN auth_user_id TEXT UNIQUE REFERENCES auth_user(id) ON DELETE SET NULL,  -- NULL = profile not yet claimed
    ADD COLUMN role VARCHAR(10) NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member'));

CREATE TABLE profile_claims (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  TEXT NOT NULL UNIQUE,            -- sha256 hex of the token; the token itself is never stored
    expires_at  TIMESTAMPTZ NOT NULL,            -- 14 days after creation
    used_at     TIMESTAMPTZ,                     -- set when redeemed (single use)
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Groups, invite codes and join requests (migration 012). See "Groups, invites & join requests" below.
-- generate_invite_code() is a SQL function (8 chars from ABCDEFGHJKMNPQRSTUVWXYZ23456789); it
-- backfills existing groups and is the column default, so inserts that name no code (the seeds) get one.
ALTER TABLE groups
    ADD COLUMN invite_code VARCHAR(12) NOT NULL DEFAULT generate_invite_code(),
    ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD CONSTRAINT groups_invite_code_key UNIQUE (invite_code);

-- Manage group (migration 015): the group's reminder defaults. See "Manage group: the admin panel".
ALTER TABLE groups
    ADD COLUMN reminder_default_enabled  BOOLEAN  NOT NULL DEFAULT TRUE,
    ADD COLUMN reminder_default_hour     SMALLINT NOT NULL DEFAULT 20 CHECK (reminder_default_hour BETWEEN 0 AND 23),
    ADD COLUMN closeout_reminder_enabled BOOLEAN  NOT NULL DEFAULT FALSE;

-- Personalized notifications (migration 017): defaults copied onto new members, and group-wide switches
ALTER TABLE groups
    ADD COLUMN default_smart_timing   BOOLEAN  NOT NULL DEFAULT TRUE,
    ADD COLUMN default_quiet_start    SMALLINT NOT NULL DEFAULT 22 CHECK (default_quiet_start BETWEEN 0 AND 23),
    ADD COLUMN default_quiet_end      SMALLINT NOT NULL DEFAULT 7 CHECK (default_quiet_end BETWEEN 0 AND 23),
    ADD COLUMN share_finishes_enabled BOOLEAN  NOT NULL DEFAULT TRUE,   -- "Share finishes with the group"
    ADD COLUMN weekly_recap_enabled   BOOLEAN  NOT NULL DEFAULT TRUE,   -- the Sunday recap email
    ADD COLUMN closeout_hour          SMALLINT NOT NULL DEFAULT 21 CHECK (closeout_hour BETWEEN 0 AND 23);  -- replaces CLOSEOUT_HOUR

CREATE TABLE group_join_requests (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id        UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    auth_user_id    TEXT NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
    display_name    VARCHAR(100) NOT NULL,
    status          VARCHAR(10) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    linked_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,  -- the profile the requester got (new, or an existing one)
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at      TIMESTAMPTZ,
    decided_by      UUID REFERENCES users(id) ON DELETE SET NULL
);
-- one open request per login; after a decision or a cancel the same login may ask again
CREATE UNIQUE INDEX group_join_requests_one_pending_idx ON group_join_requests(auth_user_id) WHERE status = 'pending';

-- Internal migration tracking (managed by migrate.ts, not part of app schema)
CREATE TABLE IF NOT EXISTS schema_migrations (
    filename    VARCHAR(255) PRIMARY KEY,
    applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Reporting schema (`reporting`, migrations 016 and 018)

Read-only views for the monitoring stack's **Product usage** dashboard: site-wide usage across all groups, which the in-app Manage group > Insights (one group at a time) cannot show. They are views over the tables above, owned by the migration's user, so the login that reads them needs no access to any table.

| View | Columns |
|------|---------|
| `reporting.members` | `id`, `group_id`, `role`, `created_at`, `last_active_at`, `claimed` (a login is linked), `push_reminders_enabled`, `has_push_subscription` |
| `reporting.groups` | `id`, `created_at`, `member_count` |
| `reporting.progress_events` | `created_at`, `user_id`, `group_id`, `goal_id` (one row per progress entry) |
| `reporting.daily_completions` | `completed_date`, `created_at`, `user_id`, `group_id` |
| `reporting.likes` | `created_at`, `user_id` (who cheered), `group_id` |
| `reporting.goals` | `id`, `created_at`, `user_id`, `group_id`, `frequency_type`, `goal_type`, `status`, `is_archived` |
| `reporting.signups` | `created_at`, `email_verified`, `sign_in_method` (`credential` or `google`), `in_a_group` |
| `reporting.notifications` (018) | `created_at` (when it was sent or queued), `day` (the member's local date, `sent_for`), `user_id`, `group_id`, `notification_type`, `category`, `channel` (`push` or `email`), `status` (`queued`, `sent`, `skipped`, `failed`), `opened` (the member tapped it). One row per `notification_log` row; never its title, body, URL, payload, goal, email address or the admin who sent a nudge |

Events are one row each, not pre-aggregated, so Grafana buckets them by its own time range. "Active member" matches Insights (a progress entry or a closed-out day), counted by when it happened (`created_at`).

**Privacy rule.** Ids (UUIDs), timestamps, dates, flags and short categorical values only. Deliberately left out: names and display names (members, groups, goals, types), emails, avatar colours, phone numbers, invite codes, goal titles, notes, units, target and progress values, push endpoints and keys, and everything in `auth_session`, `auth_account` and `auth_verification` (the one thing taken from `auth_account` is the provider name, as `sign_in_method`). `signups` has no id, so a login cannot be tied to a member. A new column in these views is a privacy decision: the integration test (`reportingViews.integration.test.ts`) pins each view's exact column list and fails on any other. Because the views read `users`, `goals` and the other tables, a migration that drops or retypes a column they use must drop and recreate the view first.

**The `grafana_ro` role.** With `REPORTING_DB_PASSWORD` set, the server runs `ensureReportingRole()` (`server/src/services/reportingRoleService.ts`) after the migrations on every start: it creates the Postgres login `grafana_ro` (or changes its password if it exists), and grants it `CONNECT` on the database, `USAGE` on `reporting` and `SELECT` on the views, and nothing in `public`. It also sets `default_transaction_read_only = on`, `statement_timeout = 10s`, `idle_in_transaction_session_timeout = 30s` and `CONNECTION LIMIT 5`. The password travels as a bound parameter of `set_config` and is quoted by Postgres (`format('%L')`), so it is never in SQL text built by the server or in a log line. Unset, nothing is created, and an existing role is never dropped. A failure is logged and does not stop the server. Grafana's `goals-postgres` datasource connects as this role over the prod Docker network; it cannot read `users`, `auth_user`, `auth_session`, `progress_entries` or any other table, and cannot write.

## Migration System

Migrations live in `server/src/db/migrations/` as numbered SQL files (`001_initial.sql`, etc.).

`server/src/db/migrate.ts` exports `runMigrations()`:
- Called automatically on server startup (before `app.listen`)
- Idempotent: tracks applied files in `schema_migrations`, skips already-applied ones
- Each migration runs in a transaction — rolls back on error
- Can also be run standalone: `npm run migrate`

To add a migration: create the next numbered file (for example `016_add_something.sql`) in the migrations directory. It is picked up on next startup. Migrations 001-016 are in the repository; never edit one that has shipped.

## API Reference

### Access rules

**Every `/api/*` route needs a signed-in member** (`requireMember`): **401** `{ error: 'Unauthorized' }` without a session, **403** `{ error: 'no_profile' }` when the login has no `users` profile yet. The exceptions:

| Route | Auth |
|-------|------|
| `/health`, `GET /api/health`, `GET /api/push/vapid-public-key`, `/api/sandbox/*` (sandbox mode only) | none |
| `/api/auth/*` (Better Auth), `GET /api/me`, `GET /api/auth-config`, `POST /api/client-errors` | session optional |
| `POST /api/claims/:token` | session required, profile not required |
| `POST /api/groups`, `GET /api/groups/lookup/:code`, `POST/DELETE /api/groups/join` | session required, profile not required (`requireSession`) |
| `GET /api/groups/current` | member (`requireMember`) |
| `GET /api/groups/requests`, `POST /api/groups/requests/:id/approve\|reject`, `POST /api/groups/invite-code/regenerate`, `PATCH /api/groups/members/:id/role` | group admin (`requireGroupAdmin`) |
| `/api/users`, `/api/goals`, `/api/big-goals`, `/api/seasons`, `/api/progress`, `/api/dashboard`, `/api/history`, `/api/daily-completions`, `/api/likes`, the rest of `/api/push` | member (`requireMember`) |
| `POST /api/categories`, `POST /api/categories/:id/units` | member (`requireMember`); an admin's proposal is approved on the spot |
| `GET /api/categories/requests`, `POST /api/categories/:id/approve\|reject`, `POST /api/categories/units/:unitId/approve\|reject`, `PATCH /api/categories/:id` | group admin (`requireGroupAdmin`) |
| `/api/manage/*` | group admin (`requireGroupAdmin`); always the caller's own group, ids of other groups answer 404 |

Rules every other route follows:
- **The acting user and group come from the session** (`req.member` = `{ id, group_id, role }`), never from the request. `user_id`, `liker_user_id`, `userId` and `group_id` in a body or query string are optional and **ignored for writes**, so older clients do not get a 400.
- **Reads of another person's data are allowed only inside my group**; `user_id` defaults to me when omitted.
- **Ownership lives in the SQL** where possible (`UPDATE goals … WHERE id = $1 AND user_id = $2`), so a goal or entry that is not mine looks the same as one that does not exist.
- **Other groups' resources answer 404, not 403**, so ids cannot be probed.

Shared helpers: `server/src/middleware/requireAuth.ts` (`requireMember`, `requireGroupAdmin`, `requireSession`, `memberOf(req)`, `authUserOf(req)`) and `server/src/services/accessService.ts` (`userInMyGroup`, `goalInMyGroup`, `categoryInMyGroup`, `seasonInMyGroup`, `resolveReadableUserId`).

### Health

```
GET /health
→ { status: 'ok', sandbox: false, timestamp: '2026-04-04T...' }
```

Used by the Docker healthcheck. In the deployed stack the client container serves the React app for every path that is not `/api/*`, so `/health` on the public hostname is answered by the SPA unless your reverse proxy forwards it to the server.

```
GET /api/health          (open, no session)
→ 200 { status: 'ok' }
→ 503 { status: 'unavailable' }
```

For an outside uptime probe: it goes through the proxy like any API call and runs `SELECT 1`, so a 200 means the proxy, Express and the database all answer. It gives up on the query after 2 seconds (503, with a `health check failed` warning in the log) and returns no version, timestamp or error text. It is rate-limited to 30 requests a minute per client IP (`healthLimiter`), well above what an uptime probe needs, so an open route cannot be used to hammer the database; over the limit it answers 429. Metrics are not served here; see [Metrics](#metrics).

### Users

```
GET /api/users
→ User[]  (my group's members only, ordered by sort_order; auth_user_id is not included)

PATCH /api/users/:id/touch
→ 200 User  (updates last_active_at = NOW(); :id must be me, otherwise 404)
   Body (optional): { timezone?: string }  the browser's IANA zone. Saved to users.timezone only when it is valid and
   differs from the stored value; a missing or unknown zone is ignored and never fails the touch.
```

### Categories

Member routes (`requireMember`):

```
GET /api/categories
→ [{ id, name, icon, sort_order, goal_type, units: [{ id, name, to_base, is_main, sort_order }], goals_this_month }]
  (my group's APPROVED goal types, ordered by sort_order, each with its APPROVED units; a group_id param is ignored)
  units: main unit first; to_base is a number (main = 1) or null (no rate yet)
  goals_this_month: the group's non-archived ACTIVE goals in the type for the current month (UTC YYYY-MM)

POST /api/categories                                  propose a goal type
Body: { name (1-100), icon (1-50, an icon key), goal_type: 'accumulation'|'measurement',
        units: [{ name (1-50), to_base? }] (1-10) }
  units[0] is the main unit (its to_base is ignored and stored as 1); every other unit needs to_base > 0;
  unit names must be unique case-insensitively. group_id is ignored: always my group.
→ 201 { category: <the type as in GET, plus status>, status: 'approved' | 'pending' }
  (approved at once for an admin, pending for a member; every admin gets a push for a pending one)
→ 400 validation · 409 a non-rejected type with that name exists (any case)

POST /api/categories/:id/units                        propose a unit on an approved type
Body: { name (1-50), to_base: number > 0 }   (to_base may be left out only when the type has no unit yet: the unit then becomes its main unit)
→ 201 { unit: CategoryUnit, status: 'approved' | 'pending' }
→ 400 rate missing · 404 type not in my group or not approved · 409 unit name exists on the type
```

Admin routes (`requireGroupAdmin`: 403 for members; ids of other groups answer 404):

```
GET /api/categories/requests
→ { types: TypeRequest[], units: UnitRequest[] }   (pending, oldest first)
  TypeRequest: { id, name, icon, goal_type, units (the proposed ones, main first), proposed_by: {id, display_name}|null,
                 created_at, waiting_goals: [{ id, title, unit, target_value, owner: {id, display_name} }],
                 similar: [{ id, name, units: string[] }] }   (approved types sharing a unit name or a name word)
  UnitRequest: { id, name, to_base, category: { id, name, icon, units (its approved units) }, proposed_by, created_at, waiting_goals }

POST /api/categories/:id/approve
Body (optional): { name?, icon?, goal_type?, units?: [{ id, to_base > 0 }], add_units?: [{ name, to_base > 0 }] }
→ 200 { category }   · 404 · 409 not pending, or the edited name is taken · 400 edit of the main unit's rate or of a unit that is not the type's
POST /api/categories/:id/reject          Body (optional): { note?: string (≤300) }   → 204 · 404 · 409 not pending
POST /api/categories/units/:unitId/approve   Body (optional): { to_base? }   → 200 { unit } · 404 · 409 not pending
POST /api/categories/units/:unitId/reject    Body (optional): { note? }       → 204 · 404 · 409 not pending

PATCH /api/categories/:id                admin edit of an APPROVED type
Body: { name?, icon?, units?: [{ id, to_base > 0 }], add_units?: [{ name, to_base > 0 }] }   (a goal_type is ignored)
→ 200 { category } · 400 empty body, or the main unit's rate · 404 (also for a type that is not approved) · 409 name taken
```

The static routes (`/requests`, `/units/:unitId/...`) are registered before `/:id`. Unit names cannot be renamed or removed, and `PATCH` never touches goals (see below).

#### Goal types and units

A *goal type* is a category plus its units and the exchange rates between them (Swimming: laps, with 1 lap = 25 meters). It is data per group, not client constants.

- `goal_type` on the category (`accumulation` running total, `measurement` latest reading) decides how goals in it behave; the goal form takes it from the category.
- Each unit has `to_base`: how many main units one of it is. The main unit is `to_base = 1`; rates may be approximate. `NULL` means the unit has no rate yet, so values cannot be converted to or from it.
- Migration 013 retired the old hardcoded equivalencies (juz, kg, steps, lectures ↔ hours, ...). It backfilled each category's units from the units its goals use (case-insensitive, most common spelling). The main unit is the type's old default unit if a goal uses it (Weight Loss lbs, Fitness minutes, Arabic Learning lectures, Quran pages, Professional Learning hours, Health days, Reading pages, Learning minutes, Mindfulness minutes), otherwise the most-used unit; every other unit has `to_base NULL`. A category with no goals gets just its default main unit when it has one. Icons were mapped from emoji to keys and `goal_type` was set to `measurement` for Weight Loss and for categories with measurement goals.
- New groups get `DEFAULT_CATEGORIES` (Fitness minutes, Health days, Reading pages, Learning minutes, Professional Learning hours, Mindfulness minutes), each with its main unit and no rates.
- Migration 014 added approval: see [Goal types & approval](#goal-types--approval).
- Client helpers (`client/src/constants/unitConversions.ts`) work on a unit list: `convertUnit(value, from, to, units)`, `convertibleUnits(unit, units)` (the unit and every unit with a rate, when the unit itself has one) and `rateLabel(a, b)` ("1 juz = 20 pages").

### Goals

```
GET /api/goals?user_id=<uuid>&period_key=<YYYY-MM>
→ Goal[]  (every goal that runs in the month; with start_date and end_date as YYYY-MM-DD, schedule, season_id and category_name, category_icon joined; user_id defaults to me, must be in my group else 404;
           each Goal has status: 'active' | 'pending' | 'rejected'. Only the owner sees pending and rejected goals:
           reading someone else's goals returns the active ones only)

GET /api/goals/recent-pace?category_id=<uuid>
→ { days, per_day: number | null, unit }   (my daily average in the type over the last 28 days, across all my goals
  of it, in its main unit; the goal workshop's pace line)
  The window ends today (group's clock) once something is logged today, otherwise yesterday. `days` is 28, or the days
  since my first log in the type when fewer (at least 7). Entries in a unit without a rate are left out.
  per_day is null when nothing was logged in the window, and for a measurement type.
→ 400 bad category_id · 404 not a type of my group

POST /api/goals
Body: { category_id, title, target_value, unit, frequency_type, start_value?, schedule? } plus exactly one of
      period_key (YYYY-MM: that whole month) | start_date + end_date | season_id (the season's dates)
      big_goal_id? makes it a smaller goal of one of my big goals (400 { error: 'Unknown big goal' } otherwise)
      Dates: real days, end on or after start, at most 5 years long, from 2000 to 2100
      (user_id and goal_type are ignored: the goal is mine, and goal_type comes from the type;
       start_value is required when the type is a measurement type)
→ 201 Goal  (status 'pending' when it uses my own pending type or unit, otherwise 'active'; the unit is stored in the type's spelling)
→ 400 { error: 'Unknown category' } (not a type of my group, rejected, or someone else's pending one)
→ 400 { error: 'Unknown unit for this goal type' } · 400 start_value missing
→ 400 { error: 'Unknown season' } (not a season of my group) · 400 for dates that break the rules above
→ 400 for a schedule that does not fit the goal (see [Schedules](#schedules))

PUT /api/goals/:id
Body: { title?, target_value?, unit?, frequency_type?, start_value?, category_id?, start_date?, end_date?, season_id?, schedule?, big_goal_id? }
  big_goal_id: one of my big goals, or null to take the goal off it (the goal itself stays)
→ Goal  (404 unless it is my goal)
  Either date alone is checked against the stored other one. season_id puts the goal on a season and copies its
  dates; null takes it off and keeps them; changing a date by hand takes it off too. A season and dates → 400.
  Entries logged before a date change keep counting.
  schedule replaces the stored one (null = steady) and is checked against the goal as it will be (400 otherwise);
  without it, a change of dates, target, frequency or type trims the stored one (see [Schedules](#schedules)).
  Changing category_id or unit moves the goal: the new pair must be APPROVED (400 otherwise), the goal takes the
  type's goal_type and becomes 'active'. This is "Move to a type" for a refused goal: send { category_id, unit, target_value }
  (+ start_value when the new type is a measurement type and the goal has none). Sending the same type and unit changes nothing.
  A goal cannot lose its type (category_id: null → 400).

DELETE /api/goals/:id
→ 204  (404 unless it is my goal)

POST /api/goals/copy-from-previous
Body: { from_period_key, to_period_key }   (user_id ignored: copies my goals)
→ 201 { copied: number }   (only active, non-archived one-month goals whose type and unit are still approved)

POST /api/goals/carry-over          (the "New month" screen)
Body: { goals: [{ from_goal_id: uuid, target_value: number > 0 }] }   (1 to 50 goals, each from_goal_id once;
      the periods are not sent: the target month is the current one on the group's clock (`appToday`), the source the month before)
→ 201 Goal[]   (in the order sent)
→ 404 { error: 'Goal not found' }   a goal is not mine or not a one-month goal of last month
→ 400 { error: "A goal's type or unit is no longer approved" }   also for a goal that was not active, or archived
→ 409 { error: 'You already have a Reading goal this month' }   I already have a goal of that type this month
```
A **one-month goal** runs from the 1st to the last day of one month and is on no season; only these are carried over and copied, and the copies have no season. Their schedule keeps only the slider and the days of the week.

Carry-over is the bulk version of copy-from-previous with a target per goal. It runs in one transaction (all or none) and starts with `SELECT … FROM users WHERE id = me FOR UPDATE`, so two quick taps run one after the other and the second is refused with 409 instead of creating duplicates; the check is "any one-month goal of that type this month" (a longer goal does not block; the goals of one request may share a type, they are only checked against what existed before it). The new goals are created `active` with no approval round-trip: the type and unit must already be `approved` (the same test as copy-from-previous), the unit is stored in the type's spelling and `goal_type` comes from the type. A measurement goal starts at last month's latest reading (`start_value`; the old start value when nothing was logged).

A goal copied or carried over into a new month keeps its `big_goal_id` unless that big goal is achieved.

### Big goals

```
GET /api/big-goals?user_id=<uuid>
→ BigGoal[]  (oldest first; user_id defaults to me, must be in my group else 404)
  BigGoal: { id, user_id, title, note, target_date, achieved_on, goal_count, goals_end_on, created_at, updated_at }
  goal_count: its smaller goals; for someone else's, the active ones
  goals_end_on: the last day any of those runs, null without any

GET /api/big-goals/:id?day=<YYYY-MM-DD>          (day defaults to today on the group's clock)
→ BigGoal & { goals: GoalWithProgress[] }   every smaller goal (running, upcoming and ended) as of that day,
  in the dashboard's shape; only active ones for someone else's. 404 unless it is in my group.

POST /api/big-goals
Body: { title (1-120), note? (≤300), target_date?, goals?: [the body of POST /api/goals] (≤10) }
→ 201 BigGoal   The big goal and its smaller goals are saved together or not at all, each smaller goal
  checked and created exactly as by POST /api/goals.
→ 400 validation, or the smaller goal's own error · 409 I already have 20 big goals that are not achieved

PUT /api/big-goals/:id        { title?, note?, target_date?, achieved_on? }
  achieved_on: a day up to today on my own clock; null undoes it
→ 200 BigGoal · 400 · 404 unless mine · 409 undoing would pass the limit of 20

DELETE /api/big-goals/:id
→ 204  (404 unless mine; its smaller goals stay, with big_goal_id null)
```

Writes are limited to 60 a minute per member. Dashboard goals carry `big_goal: { id, title } | null`.

### Progress

```
GET /api/progress?goal_id=<uuid>
→ ProgressEntry[]  (404 unless the goal belongs to someone in my group)

POST /api/progress
Body: { goal_id, value, logged_for (YYYY-MM-DD), note?, logged_unit?, logged_value? }
   or { goal_id, change, logged_for, note?, logged_unit? }: a latest-reading goal with a start value, logged by how far
      it moved (`change: -500, logged_unit: 'calories'`; the goal's unit without one). See Changes below.
→ 400 for both or neither of value and change, a change of 0, or a change on any other goal
→ 201 ProgressEntry  (404 unless it is my goal)
→ 409 { error: 'goal_not_active' } when the goal is waiting for approval or was refused (it cannot be logged)
→ 400 { error: 'outside_goal_dates', message } when logged_for is before the goal's start_date or after its end_date
   (a day after today is fine: see Entries logged ahead)
→ After the entry is saved, and without delaying the response, the progress hook runs (see
  "Wins, family finishes and the weekly recap" under Personalized notifications): it clears the lapse pause and may send a
  milestone or "finished early" push. A hook failure is logged and never fails the request.
→ 400 when logged_unit is not the goal's unit and cannot be converted within the type (both units must be approved
  units of the goal's type with a rate)

PUT /api/progress/:id
Body for an entry logged as a change: { change?, logged_unit?, logged_for?, note? }  (400 for value or logged_value, and
      for change on any other entry)
Body: { value?, logged_for?, note?, logged_unit?, logged_value? }  (logged_unit and logged_value take null to go back to
      the goal's own unit; `value` is always in the goal's unit)
→ ProgressEntry  (404 unless the entry is on my goal)
→ 400 when logged_unit is set and cannot be converted within the goal's type, as for POST
→ 400 { error: 'outside_goal_dates', message } when logged_for CHANGES to a day outside the goal's dates (an entry
  already outside, because the dates moved, can still be corrected)

DELETE /api/progress/:id
→ 204  (404 unless the entry is on my goal)
```

**Changes** (`services/readingChain.ts`). A latest-reading goal's entry is a reading or, with `is_change`, a change from the reading before it, so a weight goal in pounds can be logged as "500 calories down". `value` holds the reading for both, and nothing that reads entries tells them apart. `rebuildReadings` walks the goal's entries by day and time logged, from `start_value`: a reading stays as it is, a change adds its amount (converted with the type's unit rates) to the one before. It runs in the same transaction, with the goal's row locked, after every create, edit, move and delete, and when `start_value` changes, so filling in a missed day moves the days after it, up to the next real reading. A goal with changes logged keeps its type and unit (400 from `PUT /api/goals/:id`).

### Seasons

A season is a named stretch of days the group shares (Ramadan, a school break). Goals on it take its dates.

```
GET    /api/seasons               → { seasons: [{ id, name, start_date, end_date, goal_count, people }] }
                                    (any member; soonest first, past ones included. goal_count and people, at most
                                    five { id, display_name, avatar_color }, count active goals only)
POST   /api/manage/seasons        body { name (1-60, trimmed), start_date, end_date } → 201 the season
PUT    /api/manage/seasons/:id    same body → { season, moved }
DELETE /api/manage/seasons/:id    → 204
   400  not a real date, end before start, or more than 366 days
   404  not a season of my group
   409  the name is taken (ignoring case), or the group already has 20 seasons
```

`PUT` gives every goal on the season the new dates in the same transaction. Their schedules stay (whatever falls outside the dates is ignored) and so do their entries. `moved` counts the active ones; goals waiting for approval move too. `DELETE` leaves goals with the dates they have. The "Add Ramadan" dates are worked out in the browser (`client/src/utils/seasons.ts`) from `Intl`'s Umm al-Qura calendar (`en-u-ca-islamic-umalqura`); the server only stores what the admin saves.

### Dashboard

```
GET /api/dashboard/personal?user_id=<uuid>&period_key=<YYYY-MM>
→ PersonalDashboardResponse  (user_id defaults to me, must be in my group else 404;
                                                    another member's dashboard holds their active goals only)

GET /api/dashboard/group?period_key=<YYYY-MM>&reference_date=<YYYY-MM-DD>
→ GroupDashboardResponse  (always my group; a group_id param is ignored; active goals only)

GET /api/dashboard/group/compare?category_id=<uuid>&period_key=<YYYY-MM>|season_id=<uuid>&reference_date=<YYYY-MM-DD>
→ GroupCompareResponse  (the Family "By goal type" race: everyone's progress in one goal type, in its main unit;
                         always my group; reference_date optional, default today on the group clock)
   400  missing or malformed category_id / period_key / reference_date, or both period_key and season_id
   404  the season is not my group's; the category is not in my group, or is not approved (a type under review is
        hidden from the Family view)
```

`period_key` must be a real month (400 otherwise), here and on every other endpoint that takes one.

**Which goals each read returns.** "Running" means `start_date <= day <= end_date`; "overlaps" means it runs on any day of the month. The shared SQL is in `services/goalDates.ts`.

| Read | Goals |
|---|---|
| Personal dashboard `goals`, group dashboard, `goalFacts`, `familyFinishes`, the progress hook | running on the viewed day (dashboards: clamped into the requested month) |
| Personal dashboard `upcoming` | starting after that day, soonest first |
| Personal dashboard `ended` | ending in the requested month before that day, latest first (rejected ones left out) |
| Personal dashboard `just_ended` | longer and season goals that ended before the requested month, in the 7 days up to that day (rejected ones left out) |
| Group dashboard `ended`, per member | the same, active ones only |
| History, `GET /api/goals`, `groupGoalProgress` (Insights, challenge standings), compare, `goals_this_month`, `countGoalsInPeriod`, goals.csv | overlapping the month (or the export range's months) |
| Carry-over, copy-from-previous, month-end notice, "last month's goals" | one-month goals only |

The window runs from the 1st of `period_key` to the viewed day: `reference_date` (or today) clamped into the month, so a past month covers all of it. A month that has not started has `days: 0`, empty `daily` arrays and `end_date` = `start_date` (the other dashboards pin such a month to day 1; a race over no days has nothing to draw). Every active, unarchived goal that overlaps the month counts, with the entries logged inside the month (goals waiting for approval are private to their owner).

With `season_id` the window is the season's dates (same clamp), and it counts **everything logged in that type between them, whichever goal it was logged to**, including goals whose dates have since moved off it. A person's readings are then one series across their goals, so two goals running side by side do not count the same change twice: it starts from the last reading before the season on a goal that runs into it, else from the first goal's start value. `progress_entries.value` is stored in each goal's own unit, so every goal converts with `value * to_base` of its unit (names match case-insensitively); the service (`services/compareService.ts`) reads goals and entries for the whole group in one query.

### History

```
GET /api/history?user_id=<uuid>
→ string[]  (months (YYYY-MM) that the user's active goals ran in, newest first: every month from a goal's first to its
             last, up to the current one, plus the month a goal planned ahead starts in;
             user_id defaults to me, must be in my group else 404)

GET /api/history/:period_key?user_id=<uuid>
→ PersonalDashboardResponse  (same shape as personal dashboard, active goals only, read-only intent; same user_id rules)
   goals = every goal that overlaps the month, paced on the month's last day (today for the current month) and
   counting entries up to that day, which is also selected_day; upcoming, ended and just_ended are empty
```

### Push Notifications

```
GET /api/push/vapid-public-key          # public, no session needed
→ { publicKey: string }

POST /api/push/subscribe
Body: { subscription: { endpoint, keys: { p256dh, auth } } }   (userId ignored: the subscription is mine)
→ 201 { ok: true }

DELETE /api/push/unsubscribe
Body: { endpoint: string }                                     (only deletes my own subscription for it)
→ 200 { ok: true }
```

A push carries a JSON `PushPayload` (`{ title, body, url, tag?, nid?, actions? }`, see [Personalized notifications](#personalized-notifications)). Every push is sent by `deliver()` in `services/notifications/dispatcher.ts`; `pushService.sendPushPayload` is the only code that talks to the push services. `sendPushNotification(userId, title, body)` remains as a thin wrapper (`url: '/'`) for `reminderService.ts`, until that is replaced.

### User Preferences

My notification settings live at `GET|PATCH /api/notifications/preferences` (see [Personalized notifications](#personalized-notifications)).

```
PATCH /api/users/:id/preferences        (deprecated: use PATCH /api/notifications/preferences)
Body: { push_reminders_enabled?: boolean, reminder_hour?: 0-23 }
→ 200 User  (:id must be me, otherwise 404)
```

### Daily completions

Closing out a day ("Close out Tuesday") keeps a streak alive, as does logging progress on that day. See [Streak Tracking](#streak-tracking).

```
POST /api/daily-completions
Body: { completed_date: YYYY-MM-DD }                 (user_id is ignored: the completion is mine)
→ 201 { id, user_id, completed_date, created_at }    (idempotent: closing a closed day returns the existing row)
→ 400 for a date in the future

DELETE /api/daily-completions?completed_date=YYYY-MM-DD
→ 204  (removes my completion; no-op when there is none)

GET /api/daily-completions?from=YYYY-MM-DD&to=YYYY-MM-DD&user_id=<uuid>
→ { completions: string[] }   (dates, ascending; user_id defaults to me, must be in my group else 404; from and to required)
```

### Likes (cheers)

A member can cheer another member's goal for one day. Cheering your own goal is refused.

```
GET /api/likes/goal/:goalId
→ { likes_by_date: { 'YYYY-MM-DD': [liker_user_id, ...] } }   (404 unless the goal is in my group)

POST /api/likes
Body: { goal_id, date: YYYY-MM-DD }                  (liker_user_id is ignored: the liker is me)
→ 201 { like_count, liked_by }   when new (the goal's owner gets a push) · 200 when I had already cheered it
→ 400 own goal · 404 goal not in my group

DELETE /api/likes
Body: { goal_id, date }                              (removes only my own like)
→ 200 { like_count, liked_by } · 404 goal not in my group
```

### Sandbox

```
POST /api/sandbox/reset                               # no session; sandbox mode only
→ 200 { ok: true }   (truncates every data table, logins included, then re-seeds and recreates the "Try as…" logins)
→ 403 unless SANDBOX=true
```

### Accounts & Authentication

```
ALL /api/auth/*                       # owned by Better Auth (sign-up/email, sign-in/email,
                                      # sign-in/social, sign-out, get-session, callback/google, ...)
GET /api/me
→ { authUser: { id, email, name } | null, member: User | null,
    pendingRequest: { id, group_name, created_at } | null }   # 200 with nulls when signed out
# pendingRequest is only ever set for a signed-in login without a profile that has a join request waiting
GET /api/auth-config
→ { google: boolean, quickLogin: boolean }   # whether to show "Continue with Google" / the "Try as…" row
→ with quickLogin on, also { demoAccounts: [{ display_name, email, avatar_color }], demoPassword }
→ also { passwordReset: boolean }            # true when email is configured: the client offers "Forgot password?" by email
POST /api/claims/:token               # requires a session
→ 200 { member: User }                # login now linked to that profile
→ 401 signed out · 404 unknown token · 410 expired or already used · 409 login already linked to another profile
POST /api/manage/members/:id/claim-link   # group admin, see "Manage group"
POST /api/client-errors               # session optional: a crash report from the browser (see Observability)
{ kind: 'render'|'error'|'unhandledrejection'|'api', message ≤1000, path ≤500, stack? ≤8000,
  componentStack? ≤4000, requestId?, status? (0-599), appVersion? ≤64 }   # no other fields
→ 204 · 400 invalid or unknown field · 413 body over 16 kb · 429 more than 30 per 15 min per person (per IP when signed out)
```
### Groups

```
POST /api/groups                      # session, no profile yet (else 409)
  body { name, display_name }         # both 1-100 chars
→ 201 { group: { id, name, invite_code }, member: User }   # I am its admin; default categories are seeded
GET /api/groups/lookup/:code          # session; code is case-insensitive
→ 200 { name, member_count } · 404 unknown code
POST /api/groups/join                 # session, no profile, no pending request
  body { code, display_name }
→ 201 { request, group_name } · 404 unknown code · 409 already in a group or already waiting
  # every admin of the group gets a fire-and-forget push: "<name> wants to join <group>"
DELETE /api/groups/join               # cancel my pending request
→ 204 · 404 nothing pending
GET /api/groups/current               # member
→ { id, name, members: [{ id, display_name, avatar_color, role, claimed }], invite_code? }   # invite_code for admins only
GET /api/groups/requests              # group admin
→ { requests: [{ id, display_name, email, created_at }], unclaimed_profiles: [{ id, display_name, avatar_color }] }
POST /api/groups/requests/:id/approve # group admin; request must be in my group
  body { link_user_id? }              # an unclaimed profile of my group to attach the login to
→ 200 { member: User } · 400 link target is not an unclaimed profile of my group · 404 not in my group
  · 409 request no longer pending, or the requester already has a profile
POST /api/groups/requests/:id/reject  # group admin
→ 204 · 404 not in my group · 409 no longer pending
POST /api/groups/invite-code/regenerate   # group admin
→ { invite_code }                     # the old code and link stop working
PATCH /api/groups/members/:id/role    # group admin
  body { role: 'admin' | 'member' }
→ 200 { member } · 404 not in my group · 409 would leave the group without an admin
```

### Manage group: the admin panel

The admin panel lives inside the app. Group admins open **Manage group** (`/members`) for **Insights**, **Members**, **Goal types**, **Challenges**, **Reminders** and **Export**. Everything is scoped to the admin's own group by their session (`app.use('/api/manage', requireGroupAdmin, manageRouter)`): a body or query `group_id` is ignored, an id that is not a uuid or belongs to another group answers 404 (checked in the SQL), and a member id in a body from another group answers 400. `services/adminAnalyticsService.ts` and its tests are currently unused; they are kept for a possible site-wide admin across groups.

```
GET  /api/manage/summary                     → { challenge: { id, status, needs_you, reason: 'judging' | 'no_leader' | null } | null }
GET  /api/manage/members                     → { members: [{ id, display_name, avatar_color, role, claimed, sign_in: ('email'|'google')[],
                                                  reminders_on, reminder_hour, devices, last_logged_on, days_since_log, inactive, nudged_today }],
                                                  inactive_after_days: 3 }
POST /api/manage/members/:id/claim-link      → 201 { url, expires_at } · 404 · 409 already_claimed
POST /api/manage/members/:id/nudge           → 200 { devices } · 400 yourself · 404 · 409 already_nudged | no_devices | not_now
GET  /api/manage/insights?range=week|month|quarter|all   → see below · 400 for another range
GET  /api/manage/challenges/current          → { challenge | null, standings: [{ user_id, display_name, days_closed, days_so_far, goals[], progress, is_leader }] }
GET  /api/manage/challenges/history          → { challenges: [{ id, start_date, end_date, status, gift_card_*, players, winner_name }] }
POST /api/manage/challenges                  body { gift_card_name, gift_card_amount?: "25", duration_days: 1-365 } → 201 · 409 one is already active or judging
POST /api/manage/challenges/:id/leader       body { user_id } → 200 · 404 · 400 not in my group · 409 not active
POST /api/manage/challenges/:id/winner       body { user_id } → 200 · 404 · 400 · 409 not judging
POST /api/manage/challenges/:id/cancel       → 200 · 404 · 409 already completed or cancelled
GET|PATCH /api/manage/settings               { reminder_default_enabled, reminder_default_hour (0-23), closeout_reminder_enabled, default_smart_timing, default_quiet_start (0-23), default_quiet_end (0-23), share_finishes_enabled, weekly_recap_enabled } (+ closeout_hour on reads, from the column; not writable here)
GET  /api/manage/notifications/stats         → { checkins_sent_7d, led_to_log_2h_pct }  (see "Personalized notifications")
GET  /api/manage/exports                     → { exports: last 10 } ; POST body { files: ('activity'|'goals'|'weekly'|'challenges')[], range: 'month'|'year'|'all'|'custom', from?, to? } → 201 { export }
GET  /api/manage/exports/:id/download        → text/csv for one file, application/zip for several (rebuilt from the saved settings; 404 outside the group)
```

- **Sign-in method** comes from `auth_account."providerId"` (`credential` is shown as `email`) and is only ever returned here, never with auth ids or emails.
- **Claim links** are for profiles nobody has claimed: redeeming a claim *replaces* the profile's login, which an admin must not be able to do to someone else. Creating a link expires that profile's older unused links.
- **Nudge** goes through `deliver()` as kind `nudge` (category `family`, `sent_by` = the admin) with the key `nudge:<date on the group clock>` (the date `nudged_today` uses, so the admin's flag and the once-a-day rule agree for a member in another zone). `deliver()` claims the key with `ON CONFLICT DO NOTHING` before sending, so it is once per member per day even when two admins click at once (`duplicate` → 409 `already_nudged`). A member with no device answers 409 `no_devices`, and one who turned the family category off or is at their daily limit answers 409 `not_now`; one in quiet hours is queued and counts as sent.
- **Time.** "Today" and the hour are the group clock `config.timezone` (`APP_TIMEZONE`, else `TZ`, else America/New_York), via `services/appClock.ts`; logged dates are the member's own date, so nothing may fall back to UTC or Postgres' session zone. SQL that needs local time uses `AT TIME ZONE $tz`.
- **Progress.** `services/progressSnapshot.ts` paces every active goal of a group that overlaps a month as of a date, the way the dashboards do (a longer goal counts its share of the month, and is left out when nothing was planned in it), so Insights, challenge standings and the exports agree with Today and Family.

**Insights** (`services/insightsService.ts`). Ranges: week (last 7 days vs the 7 before), month (1st..today vs last month up to the same day), quarter (1st of two months back..today vs as many days before), all (no comparison). KPIs: active members (any entry or close-out in the range), average progress (each member's average, averaged; this month so far vs last month at the same day), entries (`logged_for`), days closed out (close-outs over member-days, each member counting from the day they joined), cheers (likes by `created_at` on the group clock). The series is per day up to 92 days, per week beyond. "When people log" is entries by *when they were typed in* (`progress_entries.created_at`, group clock): Morning 5-9, Midday 9-17, Evening 17-21, Late 21-5, by weekday; "busiest" is the top bucket plus the second when it is within 75%. A member is *inactive* after 3 days without a log or close-out (counted from the day they joined if they never logged).

**Challenges** (`services/challengeService.ts`, every function takes the group). The leader is the admin's call, weighing consistency, goal difficulty and progress; the standings only help. `setLeader` writes `leader_id`/`leader_name`/`leader_set_by`/`leader_set_at` and a `challenge_leader_changes` row in one statement, and members' `active_challenge` carries `leader_set_by_name` and `leader_set_at` ("Layla is leading, picked by Omar for consistency, goal difficulty and progress."). A challenge *needs the admin* when it is judging, or active with no leader 3+ days after it started (`needsAdmin()`); that is the badge's challenge count. Pushes go to the group's admins (`services/groupAdmins.ts`): "Challenge Ended!" when it moves to judging, and who picked the winner (to the *other* admins). `transitionExpiredChallenges` runs at midnight on the group clock.

**Reminders** (`services/reminderService.ts`, `services/notifications/triggers/`). The reminders are planner triggers on each member's own clock, see [Daily check-in triggers](#daily-check-in-triggers): the daily reminder is the pace check-in (members with `push_reminders_enabled`, at their check-in hour, who have not logged today) and the close-out nudge is streak at risk (groups with `closeout_reminder_enabled`, at `closeout_hour`, streak of 3 or more). Both go through `deliver()`, which claims the `notification_log` row first so overlapping runs never send twice. `runHourly` only moves ended challenges to judging at 00:00. New profiles (`createGroup`, approving a join request) copy `groups.reminder_default_enabled` and `reminder_default_hour`; linking an existing profile leaves its settings alone. Members set their own hour with `PATCH /api/users/:id/preferences { reminder_hour }`.
**Export** (`services/exportService.ts`). Four CSVs: activity log, goals, weekly summary (per member per Monday-week: entries, days logged, days closed out) and challenges (with leader changes). CSVs start with a UTF-8 BOM and prefix text a spreadsheet would run as a formula (`= + - @`, tab, CR) with an apostrophe. `group_exports` stores only the settings (files, label, pinned dates), so a re-download covers the same days; several files come back as one zip (`fflate`). "Month" is the last full month.

**Client** (`components/manage/`). `sections.ts` is the one list of sections that drives the desktop tab row (`ManageTabs`, amber count chips), the phone hub (`ManageHub`: "Needs you", "<Month> at a glance", the section list) and the routes: `/members` (phone admin: the hub; desktop admin: redirects to `/members/insights`; anyone else: `MembersReadOnly`), `/members/:section` (`insights`, `people`, `types`, `seasons`, `challenges`, `reminders`, `export`; non-admins and unknown sections go back to `/members`; the old `?tab=types` redirects) and `/members/types/:kind/:id` (the phone goal type review, unchanged). `hooks/useManage.ts` + `api/manage.ts`: every query key starts with `['manage', …]` and `useInvalidateGroup` refreshes it; `useManageCounts` (join requests + goal types and units + a challenge needing the admin) feeds the side nav badge, the profile sheet's **Manage group** card, the tab chips and the hub. **View** on a member opens `MemberGoalsSheet` (their goals this month, read-only). `NotificationSettings` is **My notifications** (opened from the "My reminders" entry in the side nav and profile sheet): smart timing, quiet hours, the daily limit, what to send and where, and **This phone**. See "Personalized notifications" for its parts. A **Reminders** switch pauses check-ins without touching **This phone**, so turning reminders off does not unsubscribe the device from nudges, challenges and join requests. **Manage group → Reminders** (`reminders/RemindersSection.tsx`) shows the last 7 days of check-ins, the defaults for new members and the group switches next to the member list.

## API Response Shapes

### PersonalDashboardResponse
```json
{
  "period_key": "2026-04",
  "days_in_month": 30,
  "days_elapsed": 4,
  "weeks_elapsed": 0.57,
  "last_logged_on": "2026-04-02",
  "upcoming": [],
  "ended": [],
  "just_ended": [],
  "goals": [
    {
      "id": "uuid",
      "title": "Read books",
      "period_key": "2026-04",
      "start_date": "2026-04-01",
      "end_date": "2026-04-30",
      "schedule": null,
      "season": null,
      "big_goal": null,
      "month": null,
      "category": {
        "id": "uuid", "name": "Reading",
        "units": [{ "id": "uuid", "name": "pages", "to_base": 1, "is_main": true, "sort_order": 0 }]
      },
      "target_value": 4,
      "unit": "books",
      "frequency_type": "total",
      "current_value": 1,
      "expected_value": null,
      "percentage": 25,
      "on_track": null,
      "recent_entries": [
        { "id": "uuid", "value": 1, "logged_for": "2026-04-02", "note": null, "logged_unit": null, "logged_value": null }
      ],
      "status": "active",
      "status_reason": null,
      "status_note": null,
      "status_decided_by": null,
      "status_decided_at": null
    }
  ]
}
```

`last_logged_on` is the last day the member logged progress or closed out a day, in any month (`GREATEST(MAX(progress_entries.logged_for), MAX(daily_completions.completed_date))`, the same rule as Manage group's `days_since_log`), or `null` if never. Entries [logged ahead](#entries-logged-ahead) do not count until their day. It does not depend on `period_key` or `reference_date`; the client's Welcome back screen reads it (see [Welcome back and New month screens](#welcome-back-and-new-month-screens-client)).

`upcoming`, `ended` and `just_ended` hold goals in the same shape as `goals`. `just_ended` is what ended with last month: Today keeps it for a week, but it has no part in this month's average. `created_at` is when the goal was made. `percentage`, `expected_value` and `on_track` are about the whole goal. `season` is `{ id, name }` or `null`. `month` is the goal's share of the requested month, `{ planned, done, percentage }`, and `null` for a goal that is exactly one calendar month (see [Goal dates and pace](#goal-dates-and-pace)).

Approval fields of a goal (see [Goal types & approval](#goal-types--approval)):
- `status`: `active`, `pending` (waiting for an admin; shows on Today, cannot be logged) or `rejected` ("Not approved").
- `status_reason`: `null` when active; otherwise `new_type` (the goal's type is the pending or rejected thing) or `new_unit` (the type is approved but the goal's unit is not).
- `status_note`, `status_decided_by` (admin display name) and `status_decided_at` (ISO): the decision, only when `rejected` (`null` otherwise, and `status_note` is `null` when the admin gave none).
- `category.units` of a goal on a pending or rejected type lists that type's own units (pending ones included); on an approved type it lists approved units only.
- A measurement goal with `start_value: null` (its type was switched to a measurement type during review) reports `percentage: 0`, `expected_value: null` and `on_track: null` until the owner sets a start value.

### GroupDashboardResponse
Every member of my group with their goals for the period, each active goal running on the viewed day in the same shape as `PersonalDashboardResponse.goals` (pending and rejected goals are left out; including `expected_value`, `on_track`, `day_entry_count` for the reference day). `ended` holds the ones that ended earlier in the month: they count in the member's average, so it matches Today and Insights, and the People view shows them as "Ended" with a bar of their own. The Family screen's "People" view computes averages, "logged today" and pace colours from these. Its "By goal type" view is a race and reads `GET /api/dashboard/group/compare` instead (next section): the member picks a goal type (only types with at least two people this month) and a display unit (rated units only), and sees each person's progress from day 1 to the viewed day in that unit, a headline rank ("You are 2nd, 36 pages behind Layla") and a per-day pace over the last 7 days. It compares amounts, never each person's percentage of their own target. Members whose goal unit has no rate to the main unit are listed as not ranked.
```json
{
  "users": [
    {
      "user": { "id": "uuid", "display_name": "Alice", "avatar_color": "#5C6BC0" },
      "goals": [ { "id": "uuid", "title": "Read 300 pages", "percentage": 61, "expected_value": 170, "on_track": true, "day_entry_count": 1 } ],
      "ended": []
    }
  ]
}
```

### GroupCompareResponse
`season` is `{ id, name }` over a season (then `period_key` is `null`), else `null`.

One goal type, everyone's progress in its main unit, for the Family race view. `members` holds only people with at least one goal whose unit converts (even when they logged nothing yet), ordered by `total` descending, then profile `sort_order`. `daily[i]` is the main-unit progress on day `i + 1` of the month. `daily.length === days`, and amounts are rounded to two decimal places. `unconverted` has one entry per goal left out because its unit has no rate to the main unit (or is not one of the type's approved units); those goals add nothing to anyone's total.

For running-total goals, each day contributes the sum of its entries. For latest-reading goals, each person's line starts at zero at their goal's starting reading, or for a goal that began before the month at its last reading before the month. Each day with a log uses the latest reading that day and contributes the signed change from the previous reading. Change in the direction the goal was headed that day (its phase) is positive, so a cut followed by a bulk counts both. A day without a reading, or a goal without a starting reading or with a target equal to its starting reading, contributes zero. The race ranks the net change and uses the same daily changes for the last-seven-days pace.
```json
{
  "category": {
    "id": "uuid", "name": "Reading",
    "units": [ { "id": "uuid", "name": "pages", "to_base": 1, "is_main": true, "sort_order": 0 },
               { "id": "uuid", "name": "books", "to_base": null, "is_main": false, "sort_order": 1 } ]
  },
  "period_key": "2026-12",
  "season": null,
  "start_date": "2026-12-01",
  "end_date": "2026-12-10",
  "days": 10,
  "members": [
    { "user": { "id": "uuid", "display_name": "Layla", "avatar_color": "#5C6BC0" },
      "goal_count": 1, "daily": [40, 0, 0, 0, 0, 0, 0, 0, 0, 10], "total": 50 }
  ],
  "unconverted": [ { "user": { "id": "uuid", "display_name": "Adam", "avatar_color": "#26A69A" }, "unit": "books" } ]
}
```

## Authentication

Accounts are built on [Better Auth](https://www.better-auth.com). Every API route needs a signed-in member and there is no anonymous mode. People attach a login to a profile through a one-time claim link, or create or join a group (next section).

**Identity vs profile.** [Better Auth](https://www.better-auth.com) (free, self-hosted, MIT) owns *identity*: `auth_user`, `auth_session`, `auth_account`, `auth_verification`, stored in the app's Postgres. Our `users` table remains the *profile and membership* record (display name, avatar, group, role) and is linked by `users.auth_user_id`. A login may have no profile and a profile may have no login (not yet claimed).

**Sign-in methods.** Email + password always works (including in the iOS home-screen PWA). "Continue with Google" appears only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set. Sessions last ~60 days. The session cookie is first-party because nginx serves the SPA and proxies `/api` from the same origin.

**Claim flow** (moves an existing profile and its history onto a login):
1. An admin opens **Manage group → Members** and chooses **Send claim link** on an unclaimed profile (`POST /api/manage/members/:id/claim-link`). A token (32 random bytes, base64url) is created; only its sha256 hash is stored, with a 14-day expiry.
2. The person opens `/claim/<token>`, signs in or creates an account, and the client calls `POST /api/claims/<token>`.
3. The server checks the token (unknown 404, expired or used 410), refuses if this login is already linked to a *different* profile (409, token not consumed), then consumes the token and sets `users.auth_user_id` in a single SQL statement.
4. The client re-reads `/api/me` (which now returns that profile) and goes to `/dashboard`.

Re-claiming a profile deliberately replaces its `auth_user_id`; it doubles as the "forgot password" fallback (issue a new link, attach a new login). Issuing a link retires the profile's older unused links in the same statement, so a link shared or leaked earlier stops working once a fresh one exists.

**Server wiring.**
- `server/src/auth/auth.ts`: `getAuth()` lazily builds the `betterAuth({...})` instance (pg pool, `modelName` renames, 60-day sessions, `trustedOrigins` from `BETTER_AUTH_URL` + `TRUSTED_ORIGINS`, Google only when configured, client IP taken from `X-Forwarded-For` skipping the private reverse-proxy and nginx hops).
- `app.ts` mounts `app.all('/api/auth/*', …)` **before** `express.json()` (Better Auth parses its own bodies).
- `server/src/auth/currentMember.ts`: `getCurrentMember(req)` → `{ authUser, member }` (session via `auth.api.getSession`, then `users` by `auth_user_id`). This is the single seam route tests mock (`jest.mock('../../auth/currentMember')`).
- `server/src/services/claimService.ts`: claim token create/redeem, and `syncAdminRole()`, an idempotent startup step that sets `role='admin'` for `ADMIN_USER_ID`.
- `config.assertAuthConfig()` runs at startup: `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` are required whenever `NODE_ENV` is not `development`/`test` (so staging and production fail fast with a clear message; without the URL, Better Auth would build reset links from the request's `Host` header). An unset `NODE_ENV` means `production`: development behaviour (quick sign-in, relaxed checks, localhost CORS) must be asked for explicitly, which `./dev.sh` and `.env.example` do.

**Enforcement.** `app.ts` mounts `requireMember` in front of the users, categories, goals, progress, dashboard, history, daily-completions and likes routers; `push.ts` applies it itself after the public `vapid-public-key` route. `requireMember` is built on `getCurrentMember(req)`, sets `req.member = { id, group_id, role }` (typed through declaration merging in `server/src/types/express.d.ts`; read it with `memberOf(req)`) and answers 401 / 403 `no_profile`. `requireGroupAdmin` additionally requires `role = 'admin'` (403 otherwise); the admin routes of `/api/groups` use it. `requireSession` only needs a login, for the routes a person without a profile uses to create or join a group; it sets `req.authUser` (read with `authUserOf(req)`) and also `req.member` when a profile exists. The per-route rules are in [Access rules](#access-rules).

**CORS.** `app.ts` does not reflect arbitrary origins. Cross-origin requests are allowed (with credentials) only from `getAllowedOrigins()` in `config.ts`: `BETTER_AUTH_URL` + `TRUSTED_ORIGINS`, plus `http://localhost:5173` in development. Requests without an `Origin` header (same-origin, curl, health checks) are unaffected; the same list is Better Auth's `trustedOrigins`.

**Rate limits.** Better Auth's built-in limiter covers `/api/auth/*` (sign-in, sign-up, password reset) and is on in every environment except development and test. Other routes that could be abused use `middleware/rateLimit.ts` (`express-rate-limit`, in-memory store, so it assumes a single server instance), keyed by the signed-in member or login rather than by IP, because behind the proxies many people can share an address:

| Route | Limit |
|-------|-------|
| `POST /api/push/subscribe` | 20 per 15 minutes |
| `POST /api/claims/:token` | 10 per 15 minutes (slows guessing of claim links) |
| `GET /api/groups/lookup/:code`, `POST /api/groups/join` | 20 per 15 minutes, shared (slows guessing of invite codes) |
| `GET /api/health` | 30 per minute (open, so keyed by client IP; the uptime probe uses about 4) |
| `GET`/`PATCH /api/manage/settings`, `GET /api/manage/notifications/stats` | 60 per minute, shared (admin panel) |
| `GET`/`PATCH /api/notifications/preferences`, `POST /api/notifications/:nid/opened`, `POST /api/notifications/:nid/snooze` | 60 per minute, shared |
| `POST /api/notifications/test` | 10 per 15 minutes (each one buzzes my phones) |
| `POST`/`PUT`/`DELETE /api/manage/seasons` | 60 per minute, shared with the other limited admin routes |
| `PUT /api/progress/:id` | 60 per minute (editing a logged entry) |
| `POST`/`PUT`/`DELETE /api/goals`, copy and carry-over | 60 per minute, shared |
| `POST`/`PUT`/`DELETE /api/big-goals` | 60 per minute, shared |
| `GET /api/goals/recent-pace`, `GET /api/seasons`, `GET /api/big-goals` | 300 per minute, shared |

Over the limit the API answers `429 { error }` with draft-7 `RateLimit` headers. The limiters are skipped under `NODE_ENV=test` except in their own tests.

**Errors.** `middleware/errorHandler.ts` logs every error with its stack. Outside development, a 5xx response only says `{ error: 'Internal server error' }`, so database or library messages never reach clients; 4xx messages are passed through. `app.ts` also turns off `X-Powered-By`.

**Sandbox and local dev ("quick login").** These environments seed fake profiles, and signing in as one is still real authentication, with one tap:
- `config.quickLogin` is `true` only when `SANDBOX=true` or `NODE_ENV=development`. Production and staging never have it on otherwise (covered by `config.test.ts`).
- When on, the seed services and a startup step (`services/demoLoginService.ts`, `ensureDemoLogins()`) give every profile without a login a Better Auth email/password login `<name>@demo.local` (password `DEMO_PASSWORD`, default `demo-password`) through `auth.api.signUpEmail` and link it via `users.auth_user_id`. It is idempotent (profiles that already have a login are skipped; an existing demo login is reused, e.g. after a sandbox reset). The first seeded profile is made `admin`.
- `GET /api/auth-config` then returns `quickLogin: true`, the `@demo.local` accounts and the shared password, and `AuthScreen` shows a **Try as…** avatar row that calls the normal `signIn.email`. There is still exactly one authorization path.

**Email (optional).** Forgot-password and email verification through [Resend](https://resend.com), off unless both `RESEND_API_KEY` and `EMAIL_FROM` are set (`config.emailEnabled`).
- `services/emailService.ts`: `sendEmail({ to, subject, html, text, listUnsubscribeUrl? })` posts to `https://api.resend.com/emails` with Node's global `fetch` (no SDK). When email is not configured it only logs the recipient and subject (and the text body when `NODE_ENV=development`, so reset links can be clicked from the console). It never throws: API errors and network failures are logged so a failed email cannot fail a request. `services/emailTemplates.ts` holds the branded "Reset your password" and "Verify your email" templates (HTML + text, colors from `client/src/theme/tokens.ts`).
- `auth/auth.ts` wires Better Auth: `emailAndPassword.sendResetPassword` (token lifetime `resetPasswordTokenExpiresIn` = 1 hour), `emailVerification.sendVerificationEmail` with `sendOnSignUp: config.emailEnabled`, and `requireEmailVerification: false` so nobody is ever locked out. Both callbacks call `void sendEmail(...)` without awaiting it: Better Auth only runs the reset callback when the account exists, so waiting on the Resend round trip would make "account exists" measurably slower and leak it.
- **Reset flow.** `AuthScreen` → **Forgot password?** → `ForgotPasswordScreen`. With `passwordReset: true` it calls `authClient.requestPasswordReset({ email, redirectTo: '/reset-password' })` (Better Auth `POST /api/auth/request-password-reset`) and always answers "If an account exists, we've emailed a link", whether or not the address is known (it also treats server errors other than rate limiting as success). With `passwordReset: false` it says to ask the group admin for a new claim link (the previous fallback). The emailed link is `<BETTER_AUTH_URL>/api/auth/reset-password/<token>?callbackURL=%2Freset-password`, which Better Auth validates and redirects to `/reset-password?token=…` (or `?error=INVALID_TOKEN`). `ResetPasswordPage` (`/reset-password`, lazy, works signed out) asks for a new password twice (min 8 characters), calls `authClient.resetPassword({ newPassword, token })`, then returns to `/` with a "Password updated" notice (passed as router state to `AuthScreen`). Invalid or expired links show an explanation and a way back to sign-in.
- Google-only users never need a reset. Without email configured, re-issuing a claim link remains the way to recover a login.

**ESM-only dependency in a CommonJS server.** `better-auth` ships ESM only. `server/tsconfig.json` uses `module`/`moduleResolution` `node16` (output stays CommonJS because `package.json` has no `"type": "module"`), which preserves `await import('better-auth')` so it loads on any supported Node. Jest compiles to plain CommonJS (see `jest.config.js`), where `import()` becomes `require()` and `jest.mock` works. Docker and CI use Node 22.

**Schema ownership.** `migrate.ts` is the only thing that changes the schema. `010_auth_tables.sql` mirrors what Better Auth expects; never run `better-auth migrate` against a real database.

**Client.**
- `lib/authClient.ts`: `createAuthClient()` from `better-auth/react`, same-origin.
- `hooks/useMe.ts` (`useMe()`, query key `['me']`) and `context/UserContext.tsx`: `useUserContext()` still returns `selectedUser`, `users`, `usersLoading`; `selectedUser` is now the signed-in member from `/api/me` and `users` is the (group-scoped) `GET /api/users`. It also exposes `authUser`, `authLoading` and `refreshMe()`. There is no `setSelectedUser` and no `localStorage` user id.
- `App.tsx` routes by auth state: signed out → `AuthScreen` at `/`; signed in with a profile → `/dashboard` (`RequireUser` guards the app pages); signed in without a profile → `OnboardingScreen`, or `PendingApprovalScreen` when a join request is waiting (see "Groups, invites & join requests"). `/claim/:token` and `/join/:code` work in every state.
- **Sign out** lives in the desktop sidebar footer (`components/shell/SideNav.tsx`) and the phone profile sheet (`components/shell/ProfileSheet.tsx`, opened from the avatar on Today). Both call `hooks/useSignOut.ts`: Better Auth `signOut`, then drop every cached query and mark `['me']` signed out, then `navigate('/')`.
- `api/client.ts`: an axios response interceptor reports 401 (and 403 `no_profile`) to the handler UserProvider registers, which flips `['me']` to signed out so the app falls back to sign-in without a reload. `/me`, `/auth-config` and `/claims` are exempt (their 401 and 403 answers are part of normal flow, so there are no loops). The same interceptor reports 5xx and no-response failures to `POST /api/client-errors` (see Observability, Client errors).
- `components/auth/AuthScreen.tsx` (sign in / create account / Google / Try as…), `components/auth/ClaimPage.tsx` (route `/claim/:token`, lazy-loaded). Admins create claim links from `components/manage/people/PeopleSection.tsx`.

## Goal types & approval

Added by migration 014 and `server/src/services/goalTypeService.ts`; the routes are in `routes/categories.ts`. The mechanics copy join requests (`groupService`): a `status` column with `decided_by` / `decided_at`, transactions with `SELECT … FOR UPDATE` that re-check `pending`, discriminated-union results that the routes map to 404 / 409, and fire-and-forget pushes.

**What needs approval.** Only a new *type* (a category with its units) or a new *unit* on an approved type. A goal on an approved type and unit is created instantly. An **admin's own proposals are approved at once**.

**Statuses.**

| Row | `pending` | `approved` | `rejected` |
|-----|-----------|------------|------------|
| `categories` | proposed by a member, under review | usable | refused; keeps its name but no longer blocks the name (partial unique index on `lower(name)` where `status <> 'rejected'`) |
| `category_units` | proposed, or a unit of a pending type | usable | refused (and no longer the main unit, so it cannot hold the type's one main-unit slot) |
| `goals` (`active` instead of `approved`) | its type or unit is pending: shows for its owner, cannot be logged, hidden from the Family view and history | `active`: normal | its type or unit was rejected: kept as "Not approved" with the admin's note until the owner moves or deletes it |

**Flow.**
1. *Propose.* A member sends `POST /api/categories` (new type with its units) or `POST /api/categories/:id/units` (new unit). The row is `pending` with `proposed_by`; every admin gets a push ("Sara suggested Swimming" / "Adam wants to track Quran in hizb"). Unit names are unique per type and type names per group, case-insensitively (409 otherwise). New units need a rate (`to_base > 0`, approximate is fine); the first unit of a type is its main unit (`to_base = 1`).
2. *Create the goal.* The client then sends `POST /api/goals` with the new type's id and one of its units. The server lets a member use their **own** pending type or unit only (`resolveGoalType(member, categoryId, unit, { allowOwnPending })`); the goal gets `status: 'pending'`. Goal updates (`allowOwnPending: false`) and copy-from-previous only accept approved types and units.
3. *Review.* `GET /api/categories/requests` lists pending types and units with their proposer, the waiting goals and (for types) `similar` approved types that share a unit name or a name word (words of 3+ letters). The admin approves, optionally editing name, icon, tracking kind, rates (`units`) and adding units (`add_units`; unit names are locked), or rejects with an optional note (≤ 300 characters).
   - *Approve a type:* in one transaction it becomes `approved`, all its pending units become `approved`, and its waiting goals become `active` and take the type's final `goal_type`. A goal switched to a measurement type keeps `start_value` NULL; the plan then reports no progress and no pace.
   - *Approve a unit:* it becomes `approved` (the admin may fix its rate) and the waiting goals of that type that use it become `active`.
   - *Reject:* the type (and its units) or the unit becomes `rejected` with `decided_by`, `decided_at` and `decision_note`, and the waiting goals become `rejected`.
   - The proposer gets a push after the decision ("Swimming was approved", "Swimming wasn't approved: <note>"). A second admin acting on an already decided request gets 409.
4. *After a rejection.* The owner moves the goal with `PUT /api/goals/:id` to an approved type and unit (it becomes `active` again), or deletes it.
5. *Editing an approved type.* `PATCH /api/categories/:id` changes name, icon and rates and adds units. Units cannot be renamed or removed (goals store the unit's name as text), the main unit's rate stays 1, and `goal_type` is fixed. A changed rate only affects future conversions and displays: stored entry values never change.

**Where only active goals count.** The group dashboard, history (periods and dashboards), another member's goals and personal dashboard, `goals_this_month` and copy-from-previous. Only the owner's own personal dashboard and goal list include waiting and refused goals.

**Logging.** `POST /api/progress` answers 409 `goal_not_active` for a goal that is not active and 400 for a `logged_unit` that cannot be converted within the goal's type (`canLogInUnit`: the goal's own unit, or another approved unit of the type when both have a rate).

**Migration 013 → 014 data.** Every existing type, unit and goal stays usable (`approved` / `active`). Type names are now case-insensitive; the migration fails if one group already has two types whose names differ only by case.

## Groups, invites & join requests

**Model: one group per person.** A person has at most one `users` profile, so `users.group_id` stays NOT NULL. Signing up creates only a login; the profile appears when the person **creates a group** (they become its admin) or an admin **approves** their join request. Everyone else in a group is a plain `member` until promoted.

**Invite codes.** Every group has an 8-character `invite_code` from the alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I/L), generated with `crypto.randomInt` (`groupService.generateInviteCode`) and stored upper-case; lookups upper-case and trim the input, so codes are case-insensitive. The shareable link is `<origin>/join/<code>`. Admins can regenerate the code (the old one stops working immediately). Existing groups got random codes in migration 012. Only admins ever receive the code from the API.

**Flow.**
1. *Create:* `POST /api/groups` runs in one transaction: group (with a fresh code), the creator's profile as `admin` with the first palette colour, `groups.created_by`, and the generic `DEFAULT_CATEGORIES` (`server/src/constants/defaultCategories.ts`: Fitness, Health, Reading, Learning, Professional Learning, Mindfulness), each with its icon key, `goal_type` and main unit (`category_units`). The family seed (`FAMILY_CATEGORIES`, used by `seedService.ts`) also creates units.
2. *Join:* the person enters a code (or opens `/join/<code>`); `GET /api/groups/lookup/:code` shows the group name and size; `POST /api/groups/join` stores a `pending` row in `group_join_requests` (partial unique index: one pending request per login) and pushes every admin of that group. `/api/me` now reports the `pendingRequest`, so the client shows the waiting screen, which re-checks on focus and every ~20 s. `DELETE /api/groups/join` cancels.
3. *Decide:* an admin sees pending requests on the Members page. **Approve as new member** inserts a profile (next palette colour, next `sort_order`). **Approve & link to existing profile** takes an *unclaimed* profile of the admin's group (`auth_user_id IS NULL`) and sets its `auth_user_id` to the requester's login, so goal history is kept; this is the way for an existing family member who signed up without their claim link to get their old profile back. Both run in a transaction that locks the request row (`FOR UPDATE`), re-checks it is still `pending` and that the login has no profile yet, and records `status`, `linked_user_id`, `decided_at`, `decided_by`. **Reject** only records the decision; the person may ask again.
4. *Roles:* admins can promote or demote members of their own group. `setMemberRole` locks the group row first so two admins cannot demote each other at once; the last admin cannot be demoted (409).

Requests whose login got a profile some other way (e.g. a claim link) are hidden from the admin list. Requests and profiles of *other* groups answer 404.

**Server.** `routes/groups.ts` is mounted at `/api/groups` with no blanket middleware; each route picks `requireSession`, `requireMember` or `requireGroupAdmin`. Logic lives in `services/groupService.ts`. `GET /api/me` calls `getPendingRequest` for a login without a profile.

**Client.**
- `components/groups/OnboardingScreen.tsx`: choose **Create a group** or **Join with an invite code** (code, then the looked-up group name, then your display name, then send); hint "Already part of a group on Family Goals? Use the claim link your admin sent you."; Sign out. Takes `initialCode` to open on the join step.
- `components/groups/PendingApprovalScreen.tsx`: "Waiting for <group> to approve you"; refetches `['me']` on window focus / visibility and every 10 s; Cancel request; Sign out.
- `components/groups/JoinPage.tsx` (route `/join/:code`, lazy): signed out → an invite landing ("Join <group> on Family Goals" and its member count from `GET /api/groups/lookup/:code`) with **Create account** / **I already have an account**, which open `AuthScreen` in that mode (code kept in `sessionStorage` via `utils/pendingInvite.ts`, Google returns to `/join/<code>`); signed in without a profile → onboarding on the join step; request already sent → the waiting screen; already a member → a friendly "you're already in a group" message. `Home` also pre-fills the join step from the remembered code.
- **New goal flow** (`components/goals/GoalFormDialog.tsx`, also the edit form; state and pure logic in `components/goals/workshop/`). Three steps, held in one typed draft that `draftToPayload` turns into the request. **What**: a grid of the group's types with their units ("Latest reading · " before measurement types) and a dashed **Propose a type** card, which opens the propose form. **How much, and by when**: type row with Change; **When** tiles (**This month**, preselected, the month being viewed; the next month by its name, while the current one is viewed; **Several months** with **Starts** chips (today, or this month's 1st in its first week, and the next 1st, which is preselected after the 20th) and **Ends** chips for the two month ends after that start, the half year and the year; **My own dates**, up to 5 years); **How often** (Total / Daily / Weekly); the target ("Target for <Month>", "Target by Mar 31", "per day", "per week"); unit chips and **+ New unit** (typed as "1 <new> = n <existing unit>"). Latest-reading types show **Starting at** and **Target by <last day>** with a direction hint, and no How often. Under the target: my recent pace against what this needs a day (`GET /api/goals/recent-pace`; for readings, the change per week), and a note when I already have a goal of the type in those dates (from `GET /api/goals` for up to 12 of the months). A whole month, this one or the next, is saved from this step (`period_key`); anything else goes on to **Check your plan** (name, a row per choice that goes back to it, "Where you should be" from `plannedBy`) and is sent as `start_date` / `end_date`. Editing opens on the review, sends dates only when they changed, and says how many entries fall outside shortened dates (they keep counting); dates that **Several months** offers open there again. Dates off that were filled in without **Add** are added on the way to the next step. Once something is filled in, Escape goes back a step and a click outside does nothing. Phone: full screen with a progress bar; desktop: one dialog (max 920px) with a step rail showing what is chosen. Members see an amber notice and **Create and send for approval** when the type or unit is new. Submit: `POST /api/categories` (new type) or `POST /api/categories/:id/units` (new unit) first, then `POST /api/goals` or `PUT /api/goals/:id` (a retry does not propose twice); edit mode lists approved types and units only. Rates are stored as `to_base` relative to the main unit (`utils/unitRates.ts`; the pure draft model is `components/goals/typeDraft.ts`).
- **Staying current.** `PeriodProvider` re-checks the date on focus, visibility change and every minute, so an app left open past midnight moves a person who was on today to the new today (a day they picked is left alone). `usePersonalDashboard` refetches every 10 s (`PENDING_POLL_MS`) while any goal is `pending`, so an admin's decision appears without reopening the app; nothing is pushed.
- **Waiting and not-approved goals.** Dashboard goals carry `status` (`active` | `pending` | `rejected`), `status_reason` (`new_type` | `new_unit`), `status_note`, `status_decided_by`, `status_decided_at`. `GoalCard` shows a *waiting* card (dashed amber border, **Waiting** pill, striped empty track, "An admin is reviewing X. You can log once it's approved.", Log disabled with a lock) or a *not approved* card (rose pill, the admin's note quoted with "Omar, admin · today"; on phones **Move to a type** and **Delete goal**). **Move to a type** (`MoveSuggestionCard`) suggests the same type's main unit (when only the unit was refused) with **Use this**, or **Another type…**; both open the edit form (`moveTo` / `startAtPick`) and send `PUT /api/goals/:id`. On desktop the not-approved goal shows `MoveGoalPanel` in the detail slot (radio, **New target**, **Move and keep goal**, **Delete goal**). Delete reuses `DeleteGoalDialog`. `MonthSummary` and its averages count active goals only; `GoalDetail` hides logging and Edit for non-active goals.
- **Goal types in Manage group** (admins only; `hooks/useCategories.ts`: `useGoalTypeRequests` with key `['goal-type-requests']`, `useProposeGoalType`, `useProposeUnit`, `useUpdateGoalType`, approve / reject mutations that invalidate `['categories']`, `['goal-type-requests']`, `['dashboard']` and `['goals']`). The panel's **Members** and **Goal types** tabs carry the waiting counts (`/members/types`). `components/goalTypes/GoalTypesTab.tsx`: on desktop the waiting list (type and unit requests, oldest first), a review panel (`RequestReviewBody`: icon, name, **How it's tracked**, units with rates and "was n", **+ Add unit**, the "Similar type" box only when the server lists similar types, "Note to <name> (optional)", **Don't approve** / **Approve**, **Approve with changes** once edited) and the **Approved types** table (Type, Tracked as, Units with rates, Goals this month, **Edit** → `GoalTypeEditor` in a `BottomSheet`; names and used units can't change, the tracking kind is fixed). On phones the waiting list links to `GoalTypeReviewPage` (route `/members/types/:kind/:id`: "Goal type requests · i of N", back to the group, proposer line, editor, **Next request** card, sticky actions; it moves on to the next request after a decision). The sidebar **Manage group** badge counts join requests plus goal type and unit requests. Non-admins get no goal type UI apart from the New goal flow.
- `components/manage/` (route `/members`, inside `Layout`): see "Manage group: the admin panel". Admins get **Manage group** (with what is waiting); everyone else sees the plain member list (`MembersReadOnly`: Members in the sidebar and the phone profile sheet). Members, invite link and join requests live in `components/manage/people/` (`PeopleSection`, `InviteSection`, `RequestsSection`).
- `api/groups.ts` and `hooks/useGroups.ts` (react-query; `['group']`, `['group-requests']`; onboarding mutations invalidate `['me']`). `UserContext` also exposes `pendingRequest`.

**Reverse proxy.** `client/nginx.conf` appends to `X-Forwarded-For` and forwards the reverse proxy's `X-Forwarded-Proto`, so cookies are marked Secure and Better Auth resolves the client IP (it skips the private proxy hops). Express trusts only loopback and private hops (`trust proxy`), so a client cannot spoof `req.ip` or `req.secure`.

**Response headers and caching.** nginx sends `server_tokens off` and the headers in `client/security-headers.conf` on every response: a Content-Security-Policy (same origin only, plus Google Fonts; `style-src 'unsafe-inline'` because MUI/emotion injects styles; `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` and HSTS. `index.html` and `sw.js` are `no-cache` so a deploy reaches everyone promptly; the fingerprinted `/assets/` are cached for a year. Any `location` block that sets its own `add_header` must include the snippet again (nginx drops inherited headers there).

## Goal dates and pace

A goal runs from `start_date` to `end_date`, both inclusive. A month is the default (`period_key` on create), but the dates can be anything up to 5 years. The maths is in `goalPlan.ts`, pure and unit-tested, kept byte for byte identical in `server/src/services/` and `client/src/utils/` (`goalPlan.sync.test.ts` fails when they differ). Dates are `YYYY-MM-DD` strings, so the server's timezone plays no part; without a `reference_date` the day is today on the group's clock (`appToday`).

Each day of a goal has a weight: 0 on a rest day or a date off, otherwise 1 (the schedule's slider slides it from `1 + front_load` on the first day to `1 - front_load` on the last, and monthly amounts replace it). Where the goal should be by a day is the weight so far over the total weight, times the target. A goal without a schedule is steady:

```typescript
// total: the target over the goal's days
planTotal = target
expected  = target * (dayOfGoal / goalLength)
// daily: the target is per day
planTotal = target * goalLength
expected  = target * dayOfGoal
// weekly: the target is per week; a one-month goal counts a started week as a whole one
planTotal = isMonthGoal ? target * ceil(goalLength / 7) : target * goalLength / 7
expected  = target * dayOfGoal / 7

percentage = current / planTotal * 100
onTrack    = current >= expected

// measurement (goal_type = 'measurement'): a path from start_value through each phase's reading to the target
expected   = linear inside the phase the day falls in
percentage = distance covered along the path / length of the path * 100
onTrack    = the phase counts down ? current <= expected : current >= expected
```

A reading that moved the wrong way is no progress: a goal from 158 down to 150 reads 0% at 160 (it used to read 25%). Zero targets, a reading goal without a start value and a target equal to the start all give 0% and, for readings, no pace. `dayOfGoal` is clamped into the goal's dates, so a day before reads as the first day and a day after as the last.

### Schedules

`goals.schedule` (JSONB, null = steady) is how a goal's work is spread over its dates:

```typescript
{
  front_load: number,                            // the slider, 0 (steady) to 1 (aggressive: most of the work early)
  weekdays: number[] | null,                     // days to work on, 0 = Sunday; null = every day
  month_amounts: Record<'YYYY-MM', number> | null,  // an amount per month; replaces the slider
  days_off: { from: string; to: string }[],      // inclusive; up to 20
  phases: { until: string; reading: number }[],  // turning points before the target; up to 3
}
```

Each kind of goal takes only some of it:

| Goal | `front_load` | `weekdays` | `month_amounts` | `days_off` | `phases` |
|---|---|---|---|---|---|
| total | yes | yes | yes | yes, the work moves to other days | no |
| daily or weekly | no | yes | no | yes, those days are skipped | no |
| latest reading | yes | no | no | yes, the plan holds still | yes |

The rules are in `goalSchedule.ts`, kept byte for byte identical in `server/src/services/` and `client/src/utils/` so the workshop refuses what the API would (`services/scheduleRules.ts` adds the zod shape). Dates off lie inside the goal's dates, in order and not overlapping. Month amounts name only months the goal runs in, are not negative, add up to the target (within 0.01) and are 0 in a month with no working day. Turning points are in date order strictly inside the dates, each reading above zero and different from the one before it, and the last different from the target. At least one day is left to work on, in each part for a reading goal. All seven weekdays are stored as `null`, and a schedule that changes nothing as `null`.

A schedule changes the plan like this: the slider slides each day's weight from `1 + front_load` to `1 - front_load` (within each part, for a reading goal); a rest day or a date off weighs 0; month amounts give each month its share, spread over that month's working days; turning points split a reading goal's path into parts.

**When the goal changes** without a new schedule, only what no longer fits is dropped: dates off are clipped to the new dates, turning points outside them or no longer a change are removed, month amounts go altogether when the months or the target change, and anything the new kind does not take goes. A season that moves keeps the schedule, and `goalPlan.ts` skips what falls outside. Carry-over and copy-from-previous keep `front_load` and `weekdays` only.

**One month of a longer goal** (`monthShare`, `monthProgress`): anything about a month counts only that month's share. A running total's share is what the plan puts in the month, and `done` what was logged in it; a reading goal's is the movement planned in the month against the movement made, starting from the last reading before the month. `percentage` is `null` when nothing was planned in the month, and such goals are left out of averages. A goal already complete has done its share of every month left.

**How the client shows pace** (`client/src/utils/pace.ts`, unit-tested):
- `paceStatus`: `on` when `on_track`; otherwise `close` if at least 80% of the expected amount (for measurement goals, 80% of the expected change from the start value), else `behind`. These map to the green / amber / orange pace colours in `theme/tokens.ts`.
- `paceTickPct`: where the dark "you should be here today" tick sits on each bar (`expected / monthly target`, or the expected share of the change for measurement goals).
- `paceDeltaText`: "12 pages ahead of pace" / "0.4 lbs behind pace", in the same unit the card shows (`goalFigures`: the goal's own unit when its category's units (`goal.category.units`) convert to each other, otherwise the readable scaling such as minutes → hours).
- `projectFinish`: the finish date at the average daily rate so far ("Finishes around Nov 28"), or the per-day amount still needed. `progressSeries` builds the goal detail chart line from the goal's entries.
- `quickAmounts`: the preset chips in the log sheet (half, one and two days of pace, or of what a schedule plans for the day; ± a small step for measurement goals).
- **Changes** (`utils/readingChanges.ts`): the log sheet of a latest-reading goal has a switch, **Weigh-in** (**New reading** for anything that is not a weight) or **Change**, with Down / Up, the unit, and chips from what the plan asks of the day. Once one of a goal's five most recent entries is a change (`changeUnitOf`), the sheet opens on Change in that unit and its pace, daily plan and entries are said in it ("485 calories behind pace", "Today: 500 calories down (plan 384)"), while the reading stays in the goal's own unit. A weight reading is only offered in weight units (`readingUnits`).
- **Rest days** (`isResting`): a day the schedule leaves free has no pace status or delta and a neutral bar, the card and the Family page say "Rest day" with the next working day, and "On pace with X of Y" counts the goal as on pace. Logging stays open.
- **Turning points** (`currentPart`): the card heads for the end of the part the day is in ("/ 150 lbs", "until Mar 31"), with the bar and tick measured within it; the goal page lists the parts and the chart marks each turning point.

**Big goals in the app** (`components/bigGoals/`). "A big goal" sits above the types on the workshop's first step: name, why, by when, then **Just keep it in sight** or **Split it into smaller goals**. Suggestions come from plain keyword rules on the title (`constants/goalBreakdowns.ts`: running, Quran, reading, weight); they use the group's own types where one matches and otherwise propose one first (`POST /api/categories`, so a member's goals on it wait for an admin), and never fill in where a reading starts. Smaller goals run from today to the by-when date, or for three months. Today lists big goals (one achieved before today moves under "Achieved"), and `?big=<id>` opens a big goal's page: its smaller goals with their usual cards, how many are on pace, and **Mark as achieved**. Nothing adds the smaller goals up.

## Streak Tracking

`server/src/services/streakService.ts` exports `getUserStreak(userId, referenceDate?)`.

**One log of anything keeps the streak.** A day counts when the member has either a `progress_entries.logged_for` on any of their goals (archived goals included) or a `daily_completions.completed_date` (a close-out). Closing out is not required. The two sources are merged with a SQL `UNION`, so a day with both counts once. Dates up to the reference day are walked backward, counting consecutive days. Computed on the fly, so no cached column is needed. (Before the notifications release only close-outs counted, so some members' streaks went up when this shipped.)

### Entries logged ahead

`POST /api/progress` takes any day inside the goal's dates, so an entry can be dated after today. **It counts on its day, not before.** A dashboard sums entries up to its `reference_date` only, so the amount shows from that day on. Everything that asks "what has this member done" stops at today:

- the dashboard's `streak` is counted to today when `reference_date` is ahead;
- `last_logged_on`, Manage group's `days_since_log` and `lastActiveDate` (lapse journey, check-in) skip entries after the member's today (`arrivedBySql`, `services/goalDates.ts`);
- `loggedToday` counts an entry logged ahead on the day it is for, not on the day it was typed, so today's reminder still goes out after logging tomorrow.

A latest-reading goal takes entries ahead too; a change's reading is chained in date order, so a weigh-in logged later for an earlier day moves it. Milestone messages are sent when an entry is made, so one crossed by an entry logged ahead is not announced. Daily close-outs still refuse future dates.

**Grace period:** if a user was active yesterday but not yet today, the streak is still alive. It only resets when the last active day is 2+ days ago. The streak is included in the `PersonalDashboardResponse` as `streak: number` and displayed as a flame chip in the stats bar.

## Push Notification / Reminder Service

### Web Push (`server/src/services/pushService.ts`)

Sends Web Push notifications via the `web-push` npm package using VAPID authentication. Requires `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_EMAIL` env vars.

Because the server POSTs to whatever endpoint a browser registered, `isAllowedPushEndpoint()` only accepts `https:` URLs on the real push services (hostname equal to or a subdomain of `fcm.googleapis.com`, `android.googleapis.com`, `push.services.mozilla.com`, `notify.windows.com` or `push.apple.com`). Subscribing validates it, and sending deletes any stored row that fails it instead of calling it. Each member keeps at most 10 subscriptions: subscribing drops the oldest beyond that, and re-subscribing the same endpoint refreshes it.

### Reminders (`server/src/services/reminderService.ts`)

`runHourly(now)` runs from `node-cron` every hour at `:00` on the group clock (`server/src/index.ts`). Since the check-in triggers shipped, its only job is to move challenges that ran out to judging at midnight. The daily reminder (`sendDailyReminders`) and the 9 PM close-out nudge (`sendCloseoutReminders`) are retired: they are the planner's pace check-in and streak-at-risk triggers, which go through `deliver()` like every other message. The file still exports `CLOSEOUT_HOUR` (21), the default close-out hour that `GET /api/manage/settings` reports until it reads `groups.closeout_hour`.

A second job, `runPlanner(now)`, runs every 15 minutes (`*/15 * * * *`, no zone: each member's own clock decides what is due). It drives the scheduled triggers described under [Personalized notifications](#personalized-notifications), including the daily check-ins.

### User Preferences API

`PATCH /api/users/:id/preferences` — update `push_reminders_enabled`, `reminder_hour`. Deprecated: it stays as an alias for one release, use `PATCH /api/notifications/preferences`.

### Push Subscription API

See [Push Notifications](#push-notifications) under the API reference: subscribing needs a session and always subscribes the signed-in member; unsubscribing only removes the member's own subscription.

```
POST /api/push/subscribe
Body: { subscription: { endpoint, keys: { p256dh, auth } } }
```

### Daily completions and the notification log

Members mark a day as done ("Close out") via `POST /api/daily-completions` (see [Daily completions](#daily-completions)). A close-out counts toward the streak, but so does any progress entry, so closing out is optional for keeping it (see [Streak Tracking](#streak-tracking)). `notification_log` (schema above) records every notification; its `dedupe_key` keeps each one to a single send (see [Personalized notifications](#personalized-notifications)).

## Personalized notifications

Every message names one goal, the exact amount, and what it changes ("Reading: 12 pages keeps you on pace"). It arrives at the member's usual time, never in their quiet hours, and within their daily limit. The design is the "Personalized notifications" and "When people drift" sections of the redesign canvas.

This is being built in stages. Migration 017, the shared types and the dispatcher are in place; the event pushes (like, nudge, join request, goal type decisions, challenges) already go through `deliver()`, with their words from the composer (`events.ts`). Parts marked *(planned)* below are the agreed contract and are not live yet. Each stage updates its part of this section.

### Pipeline (`server/src/services/notifications/`)

```
trigger (planner, every 15 min) ─┐
event hook (log, like, nudge...) ┴→ facts → composer(kind, facts) → Message → deliver() → push / email
```

| File | Role |
|---|---|
| `types.ts` | Shared shapes: `Category`, `NotificationKind`, `Message`, `PushPayload`, `DeliveryResult`, `GoalFacts`, `PlannerUser` and `Trigger`. |
| `categories.ts` | The category list, `DEFAULT_CHANNELS`, `KIND_CATEGORY`, `effectiveChannels(overrides)`, `parseChannelOverrides(raw)` and `countsTowardCap`. |
| `dispatcher.ts` | `deliver(userId, msg)` sends one message to one member and answers a `DeliveryResult`. In order: (1) `skipped_pref` if the category or channel is off, or a `pace` message while reminders are paused or `push_reminders_enabled` is off (nothing is recorded); (2) push only, in the member's quiet hours (their own zone, a window may wrap midnight) insert a `queued` row with `deliver_after` = the end of quiet hours and answer `queued`; (3) push in a capped category (everything but `group`) at `daily_cap` sent today (member's local day): insert a `skipped` row, so the recap can mention a like later, and answer `skipped_cap`; (4) claim `(user_id, dedupe_key)` with `ON CONFLICT DO NOTHING`, no row back is `duplicate`; (5) send: push through `pushService.sendPushPayload`, or email to `auth_user.email` (`no_target` without an address or device); (6) set the row `sent`, `failed` or, with no target, `skipped`. Every outcome adds to `goals_notifications_total`. Every push row stores its `payload` (what a snooze copies). `flushQueue(now)` sends the `queued` rows that are due through the same send path: it claims a batch in one statement (`FOR UPDATE SKIP LOCKED`), so overlapping runs cannot send a row twice, and re-checks the member's switches and daily limit (a snooze skips the limit). `eventMessage(...)` builds the `Message` for an event push. The planner calls `flushQueue` at the end of every run. |
| `events.ts` | `composedEvent(kind, dedupeKey, input, extra?)` builds the `Message` of an event push: `compose(kind, input)` for the title, body and deep link, `eventMessage` for the key. The call sites (likes, join requests, goal type decisions, challenges, nudges) use it, so every push has the composer's words. |
| `emails.ts` | `recapEmail`, `lapseEmail` (`d7`, `d14`) and `planningEmail` return `{ subject, html, text, listUnsubscribeUrl }`: a centered 560px card (app name, headline, subline, stats, one row per goal with a slim bar, a best-day callout, the family list, one button) in table-based HTML with inline styles, every member-supplied string escaped, plus a plain-text twin. The footer says why you got it ("You get this because Weekly recap is on") and links **Turn off this email** (the unsubscribe link) and **Change what you get** (`/?notifications=1`). Plain, direct, no exclamation marks. |
| `unsubscribe.ts` | `signUnsubscribe(userId, category)`, `verifyUnsubscribe(token)` and `unsubscribeUrl`. A token is `base64url("<userId>.<category>")` + `.` + `base64url(HMAC-SHA256)`, keyed with `UNSUBSCRIBE_SECRET` or else `BETTER_AUTH_SECRET`, compared in constant time, and only the categories of My notifications are accepted (never `group`). It has no expiry, so an old email's link keeps working. `sendEmail` sends it as the `List-Unsubscribe` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers (from `EmailContent.listUnsubscribeUrl`), so mail apps show their own Unsubscribe button. |
| `triggers/index.ts` | The planner's list of `Trigger`s. Each trigger has its own file in `triggers/`. |
| `planner.ts` | `runPlanner(now)`, run every 15 minutes from `index.ts` (`*/15 * * * *`, wrapped in `trackCronRun('notifications')`). One query loads every member with a group; each becomes a `PlannerUser` on their own clock (`users.timezone`, else `APP_TIMEZONE`). Every trigger in `triggers/index.ts` whose `due(user, now)` is true is built and each returned `Message` goes to `deliver()`. A failing trigger or delivery is logged (`module: notifications`) and the rest carry on; only failing to load the members fails the run. Every run ends with `flushQueue(now)`, which sends the queued rows whose `deliver_after` has passed (quiet hours that ended, snoozes); it runs even when the triggers failed, and a flush failure is only logged. |
| `pace.ts`, `facts.ts`, `composer.ts`, `usualHour.ts` | The building blocks the triggers use; see [Facts and the composer](#facts-and-the-composer). `pace.ts` is the server port of the client's pace math, built on `goalPlan.ts`. `facts.ts` builds `GoalFacts`. `composer.ts` holds pure templates `compose(kind, input) → {title, body, url, tag?, actions?}` in one voice. `usualHour.ts` learns `usual_log_hour` (the nightly trigger `usualHourNightly` writes it, see [Daily check-in triggers](#daily-check-in-triggers)). |

### Facts and the composer

All of these are pure except `facts.ts` and `usualHour.ts`, which read the database. Amounts are in the goal's own unit: `progress_entries.value` is already stored in it (`logged_unit` and `logged_value` only remember what the member typed), so there is nothing to convert.

- **`pace.ts`** (`PaceGoal` = the plan fields plus `day`, `current`, `expected`, `onTrack`; `buildPaceGoal`): `paceStatus`, `paceDeltaText`, `goalFigures`, `projectFinish` and `quickAmounts` are ports of `client/src/utils/pace.ts`, working over the goal's own dates and, for a reading goal, the current phase; `__tests__/pace.test.ts` carries over the client's test cases so the two cannot drift. The server-only helpers are `paceDelta` (ahead positive, in the goal's unit and direction), `neededToday` (the gap to pace rounded up, 0 when on pace), `requiredPerDay` (what is left over the working days left, today included) and `toMainUnit(value, unit, units)` (value times the unit's `to_base`, or `null` when the unit has no rate; unlike `convertUnit` it never passes a value through, which the group compare endpoint relies on to leave unrated goals out).
- **`facts.ts`**: `goalFacts(userId, localDate, { memberDay? })` returns a `GoalFacts` for each active, unarchived goal running on that day (`oneMonthOnly` keeps the one-month ones), with `percentage`, `paceDelta`, `neededToday`, `daysLeft`, `requiredPerDay` and `paceGapPct` (points of the whole target behind pace, comparable across goal types). `pickFocusGoal(facts)` returns the goal furthest behind relative to its target among goals with `neededToday > 0`, or `null` when everything is on pace; a daily goal with nothing logged yet today counts as needing today's target. A goal on a rest day (`restDay`, by `memberDay`, the member's own date) is never picked, so a member whose goals are all resting gets no pace check-in; streaks are unaffected. A scheduled goal's suggested amounts use what the plan asks of the day (`plannedToday`). `streakFacts(userId, date)` wraps `getUserStreak`. `loggedToday(userId, localDate, timeZone)` is true for any entry created on that date on the member's clock, or a close-out. `familyFinishes(groupId, localDate, excludeUserId)` lists the members whose goal crossed 100% with an entry on `localDate`; callers only ever say who finished.
- **`usualHour.ts`**: `computeUsualLogHours(now)` takes each member's most common `created_at` hour over the last 28 days on their own clock (`users.timezone`, else `APP_TIMEZONE`), needs 5 entries, breaks ties toward the earlier hour, and writes `users.usual_log_hour` (NULL below 5 entries). `computeUsualLogHours` does everyone in one pass; the nightly trigger uses a per-member version of the same rule (`usualLogHourFor`).
- **`composer.ts`**: `compose(kind, input)` returns `{ title, body, url, tag?, actions? }` and the trigger adds the dedupe key, category and channel. Numbers are whole when whole and one decimal otherwise, units agree with the number ("1 page", "12 pages"), and a goal is named by its category ("Reading"), else its title. A message names the month only for a one-month goal and the season for a goal on one ("behind for Ramadan 2027"); for other dates it names no period. The email kinds (`lapse_d7`, `lapse_d14`, `planning_email`, `weekly_recap`) are composed by the email templates, not here.

| Kind | Input | Example title |
|---|---|---|
| `pace_checkin` | `{ goal, localDate, localHour, snoozeHour? }`: actions "Log 12 pages" and "Remind me at 9" (no snooze from 8 PM); url `/?log=<goalId>&amount=<n>` | Reading: 12 pages keeps you on pace |
| `streak_at_risk` | `{ streak, quick? }`: one log of anything keeps it | Your 14-day streak closes at midnight |
| `milestone` | `{ goal, threshold: 50 \| 80 \| 100 }` or `{ goal, turn, localDate }`; a daily or weekly goal is quoted by its whole target | 80 of 100 miles. Running, nicely done |
| `finished_early` | `{ goal, localDate, stretchAmount? }`: offers a stretch goal | Running done with 9 days to spare |
| `family_finishes` | `{ finishers, ownGoal? }`: who finished, never who has not | Layla and Adam finished today |
| `lapse_d3` | `{ localDate, quick? }`: permission and the smallest log, no counts | Pick up where you left off |
| `planning_joined` | `{ localDate, step?, peers?, picked? }` | What do you want to do in December? |
| `planning_month_end` | `{ localDate, goalsOnTrack, goalsTotal }` | November wraps up Monday |
| `planning_no_goals` | `{ localDate, lastMonthGoals }`: names last month's goals | December has no goals yet |
| `like`, `nudge` | `{ likerName, goalTitle }`, `{ adminName? }` | Layla liked your progress |
| `join_request`, `goal_type_proposal`, `goal_type_decision` | requester and group; proposer, type and unit; approved or not, with the admin's note | New join request |
| `challenge_started`, `challenge_winner`, `challenge_judging` | duration and prize; audience `winner` or `admin`; none | Gift card challenge started |
| `test` | none | Notifications are on |

### Daily check-in triggers

Three triggers in `notifications/triggers/` replace the old hourly reminders. Each runs on every 15-minute planner run and compares the member's own `localHour`; `deliver()`'s dedupe key makes the up-to-four runs in an hour send once.

| Trigger (`name`) | Due when | Sends |
|---|---|---|
| `usualHourNightly` (`usual_hour_nightly`) | `localHour === 3` | Nothing. Sets `users.usual_log_hour` to the member's most common log hour over the last 28 days (their clock, at least 5 entries, ties to the earlier hour, else NULL). It computes for the one member rather than calling `computeUsualLogHours` for everyone on each of the four runs, because members reach 03:00 at different instants; the `UPDATE` only writes on a change, so repeating is harmless. |
| `paceCheckin` (`pace_checkin`) | `localHour` equals the check-in hour, `push_reminders_enabled` and not `reminders_paused_at`. The check-in hour is `smart_timing ? (usual_log_hour ?? reminder_hour) : reminder_hour`. | One push naming `pickFocusGoal(goalFacts(...))`, dedupe key `pace_checkin:<local date>`, category `pace`. Nothing when: the member logged today (`loggedToday`, their clock); they are lapsing (`daysQuiet >= LAPSE_AFTER_DAYS`, which the lapse journey owns); no goal needs anything today (this includes a member with no goals); or the **back-off** applies: the last 5 `pace_checkin` rows with `status = 'sent'` (snoozed copies left out) all have `opened_at IS NULL` and one was sent for yesterday's local date, so check-ins go out every other day until one is opened. |
| `streakAtRisk` (`streak_at_risk`) | The group's `closeout_reminder_enabled` is on, `localHour === groups.closeout_hour` (default 21), `push_reminders_enabled` and not paused. | One push, dedupe key `streak_at_risk:<local date>`, category `streak`, when the streak (`streakFacts`, group clock) is at least 3 and nothing was logged today. `due()` is synchronous and only sees the member, so it answers from a per-group cache of the two settings (reloaded after 5 minutes, so an admin's change lands within a few minutes) and says yes while the group is not cached; `build()` loads the row and checks the hour. |

Goal dates, the quiet-day count and the streak day use the group clock (`appToday(now)`); "logged today", the due hour and the dedupe keys use the member's.

### Lapse and planning journeys

Two planner triggers (`triggers/lapseJourney.ts`, `triggers/planningJourney.ts`, helpers and SQL in `triggers/journeyQueries.ts`) that run before the pace check-in. Dates (the month, "the 3rd", quiet days) are on the group's clock, like goal dates; the hour is the member's own (`PlannerUser.localHour`). Each step uses a window of days rather than one day (`>=`, not `==`), so a member whose hour was missed (server down, a push held by the daily limit) still gets it on a later run; the dedupe key keeps it to once. Only the latest step of a lapse is built, so an earlier step never follows a later one.

**Lapse journey** (`welcome_back`). Quiet days = whole days since `lastActiveDate` (last log or close-out, up to the member's today); a member who never logged is not a lapse (that is the planning journey). It runs at the member's check-in hour (`smart_timing ? (usual_log_hour ?? reminder_hour) : reminder_hour`) and is skipped once `reminders_paused_at` is set.

| Quiet days | Message | Notes |
|---|---|---|
| 3-6 | push `lapse_d3` "Pick up where you left off" | names the smallest log (half a day's pace) on the focus goal, else the first goal that has one; the pace check-in stops from day 3 |
| 7-13 | email `lapse_d7` (`lapseEmail({ step: 'd7', ... })`) | carries `smallStep` ("6 pages") when a goal has one; the Message's title is the subject and its body the email's first line |
| 14 and up | email `lapse_d14`, then `users.reminders_paused_at = now()` | the pause is set in `build()` before `deliver()` (it can't see the outcome), only while still NULL; so a failed day-14 email is not retried and a member who turned the email off is paused anyway. Any log clears it (`routes/progress.ts`) |

**Planning journey** (`planning`). Pushes go out at 19:00 member-local (`PUSH_HOUR`), the email at 10:00 (`EMAIL_HOUR`). "Has goals" counts goals that overlap the month, active or pending approval and not archived. The month-end message and "last month's goals" are about one-month goals only. A member whose reminders are paused gets none of it.

| Message | When | Who |
|---|---|---|
| push `planning_joined` step 1 | 1-2 days after joining (member-local dates from `users.created_at`) | no goals this month |
| push `planning_joined` step 3 | 3-6 days after joining | no goals this month |
| push `planning_month_end` | 1-3 days before the month ends | has goals this month (says how many are on track) |
| push `planning_no_goals` | the 3rd to the 6th | no goals this month, goals last month (names them); skipped on an evening the joined step goes out |
| email `planning_email` | the 7th to the 9th | no goals this month, goals last month (needs them to say last month's result and suggest goals) |

### Wins, family finishes and the weekly recap

**Progress hook** (`progressHook.ts`, called from `POST /api/progress` after the insert, fire and forget: a failure is logged as `progress notification hook failed` and the request still answers 201). Only a new entry triggers it, not an edit or a delete.

1. Any log, even a correction, runs `UPDATE users SET reminders_paused_at = NULL WHERE id = $1 AND reminders_paused_at IS NOT NULL`: the pause the lapse journey sets at day 14 ends, so check-ins resume.
2. A log of more than zero looks at the goal (the member's own, active, unarchived, and running today on the group clock; a backfill into a goal that is over earns nothing). Its percentage before the entry (the same sum or latest reading, without that entry, as of today) and after it are worked out against the whole goal with `progressOf`. The highest of 50, 80 and 100 that the log crossed is sent, one message at most, through `deliver()` to the member's `milestone` category:
   - 50 or 80: `milestone`, dedupe `milestone:<goalId>:<50|80>`.
   - 100 with days left in the goal: `finished_early` (offers a stretch goal), dedupe `finished_early:<goalId>`, instead of the 100 milestone. It is in the `planning` category.
   - 100 on the last day of the goal: `milestone`, dedupe `milestone:<goalId>:100`.
   - A reading goal with turning points sends no 50 or 80. It sends a `milestone` as the reading reaches each turning point while its part is running ("Down to 150. Next: up to 160 by Jul 31."), dedupe `milestone:<goalId>:turn:<n>`.
3. A correction (0 or negative) never sends. An entry dated in the future adds nothing to today's figure, so it never sends. Because the dedupe key is per goal, logging a threshold away and back sends nothing twice. `sentFor` is the member's local date.

**Family finishes** (`triggers/familyFinishes.ts`): due in the 19:00 hour of the member's clock. It needs `groups.share_finishes_enabled`, then `familyFinishes(groupId, appToday(now), userId)` from `facts.ts`; nobody finished means no message. One push per member per day (`family_finishes:<local date>`, category `family`) naming only who finished, plus the member's own focus goal when one is behind. Never who has not.

**Weekly recap** (`triggers/weeklyRecap.ts`, reads in `triggers/recapQueries.ts`): due on the member's Sunday in the 18:00 hour of their clock, an email (`weekly_recap`, category `recap`, dedupe `weekly_recap:<Sunday>`) built with `recapEmail(...)` over Monday to Sunday: `daysLogged` (days with an entry or a close-out), `streak`, the `goals` running today, a `bestDay` when one day clearly had the most logs (at least two, no tie), and `family` sentences (who finished a goal this week, who cheered the member on). It is skipped, before the heavier reads, when `groups.weekly_recap_enabled` is off, the member's recap email switch is off, the member is paused by the lapse journey, this Sunday's key already exists in `notification_log`, or the member logged nothing that week (a quiet week gets the welcome-back journey, not a tally). The planner runs it up to four times in the hour; the dedupe key makes it send once.

### Categories

Each category is sent on fixed channels ("Sent by"), and My notifications has a button for those only: Push, Email, or both. A member turns each one on or off. Their choices are stored as overrides in `users.notification_channels`, for example `{"planning": {"email": false}}`, on top of these defaults:

| Category | Sent by | Default | What goes in it (`NotificationKind`) | Counts toward the daily limit |
|---|---|---|---|---|
| `pace` | push | push | `pace_checkin` | yes |
| `streak` | push | push | `streak_at_risk` | yes |
| `milestone` | push | push | `milestone` (50%, 80%, done) | yes |
| `family` | push | push | `like`, `nudge`, `family_finishes` | yes |
| `planning` | push and email | push + email | `planning_joined`, `planning_month_end`, `planning_no_goals`, `planning_email`, `finished_early` | yes (push) |
| `recap` | email | email | `weekly_recap` | no (email) |
| `welcome_back` | push and email | push + email | `lapse_d3`, `lapse_d7`, `lapse_d14` | yes (push) |
| `group` | push | push, can't be turned off | `join_request`, `goal_type_proposal`, `goal_type_decision`, `challenge_*`, `test` | no |

### Dedupe keys

`deliver()` sends each `(user, dedupe_key)` at most once. Dates are the member's local date.

| Message | Key |
|---|---|
| Once a day | `<kind>:<YYYY-MM-DD>`, e.g. `pace_checkin:2026-12-06` (old rows: `reminder_daily:…`, `nudge:…`) |
| Milestone | `milestone:<goalId>:<50\|80\|100>`, `milestone:<goalId>:turn:<n>` |
| Finished early | `finished_early:<goalId>` |
| Family finishes | `family_finishes:<YYYY-MM-DD>` (the once-a-day pattern) |
| Lapse journey step | `lapse:<first quiet day>:d3\|d7\|d14`, e.g. `lapse:2026-12-08:d3` (first quiet day = last active day + 1, so a new lapse after the next log gets new keys) |
| Planning journey step | `planning:<YYYY-MM>:joined1\|joined3\|month_end\|no_goals\|email`, e.g. `planning:2026-12:no_goals` (the month is the group-clock `period_key`) |
| Weekly recap | `weekly_recap:<Sunday's date>` |
| Like | `like:<goalId>:<likerId>:<date>` |

### Push payload and deep links

The server sends this payload from `deliver()`, and the service worker (`client/public/sw.js`, covered by `utils/__tests__/sw.test.ts`) receives it:

```json
{ "title": "Reading: 12 pages keeps you on pace",
  "body": "You're 4 pages behind for December, and tonight's 12 squares it.",
  "url": "/?log=<goalId>&amount=12",
  "tag": "pace",
  "nid": "<notification_log.id>",
  "actions": [{ "action": "log", "title": "Log 12 pages" }, { "action": "snooze", "title": "Remind me at 9" }] }
```

The service worker shows `title`, `body`, `tag` (a newer notification with the same tag replaces the older one) and `actions`, and keeps `url` and `nid` in `notification.data`. A push with no payload falls back to "Time to log your progress!". When tapped, it focuses an open app window and navigates it to `url` (same origin only, anything else becomes `/`), or opens one, and POSTs `/api/notifications/<nid>/opened` (failures ignored). The `log` action opens `url`; `snooze` POSTs `/api/notifications/<nid>/snooze` and does not open the app. On `pushsubscriptionchange` it re-subscribes with the key from `/api/push/vapid-public-key` and POSTs the new subscription to `/api/push/subscribe`.

`/?log=<goalId>&amount=<n>` opens Today (the query string survives the redirect from `/` to `/dashboard`). `DeepLinkLog` opens the log sheet for that goal prefilled with `n` (`ProgressLogDialog`'s `initialAmount`), then strips the two params. Goals that are missing or not active are ignored.

### Client (`components/`)

| Piece | What it does |
|---|---|
| `NotificationSettings.tsx` | **My notifications**, a sheet on `GET/PATCH /api/notifications/preferences` (`api/notifications.ts`, `hooks/useNotifications.ts`). A **Reminders** switch (`push_reminders_enabled`); **Smart timing** with the learned hour (`usual_log_hour`), or a fixed-hour picker (`HourChoice`) when it is off; quiet hours; **Most per day** (1-3); a Push and/or Email button for each of the seven member categories, only for the channels it is sent on (`group` is not a row); an editable time zone; and **This phone** (the device subscription switch and **Send a test**, `POST /api/notifications/test`). Turning reminders off never unsubscribes the device. |
| `notifications/NotificationOptIn.tsx` | "Want a check-in around this time?" Shown after a successful log (a `['progress','create']` mutation) on a device with no push subscription, unless dismissed before (`localStorage` `goals.notifOptInDismissed`, wrapped in try/catch). **Turn on check-ins** subscribes the device, then PATCHes `reminder_hour` (the current local hour, changeable) and `push_reminders_enabled: true`. On iPhone in Safari (not installed) it explains Add to Home Screen instead. |
| `utils/pushDevice.ts` | Device helpers shared by both: `pushSupported`, `needsHomeScreen`, `hasDeviceSubscription`, `enableDevice`, `disableDevice`. |

### Admin: manage settings and stats

`GET|PATCH /api/manage/settings` also carries `default_smart_timing`, `default_quiet_start`, `default_quiet_end`, `share_finishes_enabled` and `weekly_recap_enabled`, and `closeout_hour` comes from its column (read-only here). `GET /api/manage/notifications/stats` (group admin) answers `{ checkins_sent_7d, led_to_log_2h_pct }`: the `notification_log` rows with `category = 'pace'` and `status = 'sent'` in the last 7 days, and the percentage of them followed by a `progress_entries.created_at` on any of that member's goals within 2 hours (`null` when none were sent). The nudge endpoint can answer 409 `not_now` (the member switched nudges off or is at their daily limit).

### API

Everything under `/api/notifications` except the unsubscribe link needs a signed-in member. Lines marked `[planned]` are the agreed contract and are not live yet.

```
GET /api/notifications/preferences
→ { push_reminders_enabled, reminder_hour, smart_timing, usual_log_hour, timezone,
    quiet_start, quiet_end, daily_cap,
    channels: Record<Category, { push: boolean, email: boolean }> }   (effective, group included)

PATCH /api/notifications/preferences
Body: any of { push_reminders_enabled, reminder_hour (0-23), smart_timing, timezone (IANA),
               quiet_start (0-23), quiet_end (0-23), daily_cap (1-3),
               channels: { <user category>: { push?: boolean, email?: boolean } } }   (merged into the overrides)
→ 200 same shape as GET

POST /api/notifications/:nid/opened     → 204   (only my own rows; sets opened_at once; 404 otherwise)
POST /api/notifications/:nid/snooze     Body: { hour?: 0-23 } (default: an hour from now)  → 202 { deliver_after }
                                        (queues a copy of my own push under `<dedupe_key>:snooze`; hour = the next
                                        time my clock reads it; 404 not mine, 409 not a push or already sent)
POST /api/notifications/test            → 200 { outcome: DeliveryOutcome }   (10 per 15 minutes)

GET  /api/notifications/unsubscribe?token=<token>   (no session; a small confirm page with a POST button. Changes nothing:
                                        mail apps and link scanners prefetch links. 400 page for a bad token)
POST /api/notifications/unsubscribe?token=<token>   (no session; RFC 8058 one-click, body List-Unsubscribe=One-Click, also the
                                        confirm page's button. Sets that category's `email` off in users.notification_channels,
                                        leaving its push switch and every other category alone. 200 page; 400 for a bad token;
                                        30 per 15 minutes per address)

```

`GET` returns `timezone` as the zone in effect (my own, or the group's while unset). `PATCH` merges `channels` into the stored overrides per category and per channel, and answers 400 for an unknown time zone, an unknown or `group` category, or a value out of range. `PATCH /api/users/:id/preferences` is deprecated and stays as an alias for one release.

`POST /api/goals/carry-over` (the New month screen) is built: see [Goals](#goals).

### Welcome back and New month screens (client)

Two screens can come before Today (`PersonalDashboard` renders them in place of the goal list; `hooks/useTodayScreens.ts` decides). Neither blocks the app: both are dismissible and are skipped on a visit that came from a `?log=` notification deep link (for the rest of that visit, since the log sheet strips the param), while the URL has `?goal=`, when the day on screen is not today, and on anyone's profile but the signed-in member's own.

- **Welcome back** (`components/dashboard/WelcomeBack.tsx`, rules in `utils/welcomeBack.ts`). Shown when: the dashboard's `last_logged_on` is 3 or more calendar days before today (`LAPSE_DAYS`; someone who never logged has no lapse), and a running goal with at least one day left went two or more of its planned days without a log since (`needsFreshPlan`; rest days and days before the goal started are not missed). Dismissal ("Keep my plan, go to Today") is remembered in `localStorage` (try/catch, plus in memory) under `goals.welcomeBack.dismissed.<userId>` and keyed by the `last_logged_on` it was dismissed for, so it stays gone for that lapse and returns for the next one. Content: "Welcome back, <name>." and "Life happens. Here's a fresh plan for the N days left in <Month>", (without the day count when a goal is not one month long), then a row per running goal: the old daily amount struck through (the goal's target over all of its days) and the new one (`projectFinish().requiredPerDay`: what is left over the days left, rounded up). With rest days both are per planned day. A goal needing more than **1.3 times** its original daily pace (`STRETCH_RATIO`) is a *stretch*: it offers "Lower to N <unit>?" (`PUT /api/goals/:id { target_value }`), where N is what the original pace reaches by the goal's end from here (`done + original pace × planned days left`, rounded to `friendlyStep`; only for `total` accumulation goals, and only when N is above what is done and below the old target). Daily goals say "Fresh start today"; a finished goal says "Already done". **Log N unit** opens `ProgressLogDialog` with `initialAmount` for the goal furthest behind its original pace (half a day of pace, `quickAmounts()[0]`; a day of a daily goal; no amount for a measurement goal).
- **New month** (`components/dashboard/NewMonth.tsx`, rules in `utils/newMonth.ts`). Shown on day 1 to 7 of the month when this month has no one-month goals for the member and last month (`GET /api/history/<last month>`) had active ones. Longer and season goals play no part here (`isCarryable`, `utils/goalMonth.ts`): they are never offered, and having one does not hide the screen; a type one already covers starts unticked, with "Already covered by …". A goal set for this month before it began (`created_at`) does not hide the screen either. Dismissal is remembered per month under `goals.newMonth.dismissed.<userId>` ("Not now"). Once it has shown it stays until dismissed or done, so adding a goal through "Add a new goal" does not make the rest of the list disappear; goals of a type that already has one this month are left out. Content: "2 of 3 November goals done" (`percentage >= 100` counts as done) with a one-line summary, then "Carry over from <Month>" with a suggested target per goal: a hit goal steps up about 10% (rounded to `friendlyStep`, at least one step; a small whole number moves by 1), a missed goal steps down to about what was achieved (rounded down, never below half of the old target, always below it), a daily goal stays the same, a measurement goal continues by the same distance from its last reading when hit and keeps its target when missed. Each row has a tick and Edit (inline target). "Start <Month> with N goals" sends `POST /api/goals/carry-over`; a 409 means the goals are already there and the screen refreshes. "<names> have set theirs." lists only members with a one-month goal this month (from `GET /api/dashboard/group`), never anyone who has not.
- "Today" for both screens is the browser's date, as everywhere else in the client; `last_logged_on` is the group-clock date the server stored, so the two agree when the browser is in the group's time zone.

### Goals that are not one month (client)

Every screen works from a goal's `start_date`, `end_date` and `utils/goalPlan.ts`. A goal that is exactly one calendar month (`isMonthGoal`) reads as it always has, including the "/month" labels; any other reads "600 pages by Mar 31", or "10 pages a day until Mar 9" for a daily or weekly goal.

- **Today.** A card adds "day 41 of 90" and the viewed month's share (`goal.month`). `upcoming` and `ended` are quiet lists under the goals (`components/dashboard/GoalLists.tsx`), and `?goal=<id>` opens a goal from any of the three. `just_ended` joins the last list, which is then called "Recently ended".
- **Logging** is offered for any day inside the goal's dates (`canLogOn`); the server's `outside_goal_dates` is shown as a sentence.
- **Looking ahead.** The week strip goes past today (`PeriodContext.isFuture`), and Today reads "planning ahead" with "Back to today". A day ahead shows what the plan asks of it and what is logged for it (`aheadDayText`), says "N to be on pace" instead of "behind" (`paceColor` / `paceDeltaText` with `future`), and on goal detail where the plan has the goal by then, with no projection. It cannot be closed out, the log sheet says the entry counts on that day, and a `?log=` reminder link goes back to today first. A month ahead offers "New goal". The Family views stay on today (`hooks/useSoFarPeriod.ts`).
- **Anything about a month** (Month so far, History, Family averages) uses `monthPercentage` and leaves out goals with nothing planned that month (`monthStats`).
- **Goal detail** runs over the goal's dates. `PaceChart` draws `planCurve` (a straight line for a steady one-month goal) with at most about 180 points a line, so a five-year goal stays light; `MonthByMonth` shows done against planned per month and links its owner to the schedule.
- **The workshop's Schedule step** (`components/goals/workshop/schedule/`) sits between "how much" and the review; a one-month goal reaches it from "Set a schedule first". The slider with its curve, and under Advanced whatever the goal's kind takes.

### The tour and the practice family (client)

`/tour` lists the chapters of a tour, and each is played on the app's real screens in an invented "practice family". There is no server side to it: no endpoint, no table and no flag.

**Changed a member screen? Check its chapter.** Steps point at `data-tour="..."` attributes in the screens and say things about them. `npm test` in `client/` plays every chapter on a phone and a computer and fails when a step's target is gone, but it cannot tell that a sentence is no longer true. Search `client/src/components/tour/chapters/` for the attribute or the wording you changed.

- **How practice is sealed** (`client/src/practice/`). `PracticeProvider` wraps the router and everything under it. `usePractice().enter(chapter)` takes the app off the screen, gives it a query cache of its own and turns on an axios adapter that answers every call from memory (`adapter.ts` over `store.ts`, which follow the server's rules); `leave(path)` puts the real cache back untouched, and steps back over the pages opened in practice so the Back button never returns to one. The interceptor in `api/client.ts` picks the adapter synchronously, so a call goes to the family that was on screen when it was made. In practice nothing is kept on the device (`dismissals`), asked of the browser about push (`pushDevice`) or signed out. Whether practice is on is kept only in memory, so a reload is always the real account. The family is dated from today, and `practice/__tests__/seal.test.ts` fails on any request that leaves the app, except the one below.
- **A crash in practice** is the one thing that leaves it. The error screen says the member's own account has not changed and leads back to it, and the crash is reported to the server log with the chapter's id in `practice` (see [Client errors](#client-errors)). `errorReporter` sends it by beacon or fetch, past the practice adapter. Failed calls, uncaught errors and rejections in practice are not reported.
- **Sheets in practice** (`practice/PracticeStage.tsx`). An open MUI sheet keeps focus inside itself and puts `aria-hidden` on everything beside it, which would lock keyboard and screen reader users out of the practice bar and the tour's card. Both live in `#practice-host`, a box beside `#root`, and in practice only: a theme override stops sheets from pulling focus back, an observer takes the `aria-hidden` off the host as soon as it is set, and Tab goes round the sheet and the host (`tabOrder.ts`). Escape on the card closes the sheet. On a phone the log sheet opens with focus on itself, not on the amount (`ProgressLogDialog`), so the keyboard comes up only when the member taps the number. jsdom does not show any of this going wrong, so try a change to it in a browser. `--app-top` is the height of the bar (unset outside practice); anything pinned to the top of the screen has to start there.
- **Practice-only pages** (`practice/TodayScreens.tsx`). New month and Welcome back come before Today only in the first week of a month or after a few quiet days. The tour shows the same components on any day at `/dashboard/new-month` and `/dashboard/welcome-back`. `App.tsx` has these routes only while practice is on; outside it both addresses lead to Today.
- **The tour** (`components/tour/`). `registry.ts` picks up `chapters/*.ts`, which are data only (`types.ts`). `useTour` lands each step (its page, sheets it does not need closed, target found and in view), then follows the target frame by frame and notices when the step is done: by an event of the practice store, or by what is on the page. A closed sheet, a Back or another page returns to the nearest step that works; a target that cannot be found leaves the card with Next. What is scrolled out of its sheet, or under a dialog's buttons, is not lit. Dimmed parts are only painted: taps on them are stopped in the capture phase, so the page and an open sheet still scroll. `place.ts` puts the card under, over or beside what is lit; when a wide dialog leaves no room it goes to the side of the screen, away from the dialog's buttons, and on a phone it keeps off the control the step rings. A form that fills the phone starts below the card while all of it is lit. In practice the app's messages show at the bottom, off the week and the header that steps point at (`PracticeStage.tsx`). While the member types on a phone the tour steps aside: from the tap on a field until the keyboard is gone there is no light and no card, no step ends, and a tap on what is not part of the step only closes the keyboard. iOS slides the page while its keyboard is up, and what it then says about where things are cannot be relied on, so nothing is placed by it. Tab reaches the card, the bar and, in a step the member does, the lit part.
- **Loading.** The family, the page with the chapters, and the overlay are separate chunks, loaded when someone opens the tour or starts a chapter. The overlay and the family are both there before the app is switched; if either cannot load, the tour page says so and nothing changes. The practice bar is in the main bundle, so Leave works even if a screen crashes.
- **Ways in.** "New here?" under the empty Today card (`NewHere.tsx`, for someone with no goals and no `last_logged_on`), a row in the phone's profile sheet and an item in the sidebar. Nothing opens by itself. `/dashboard?new=goal` opens the New goal form and drops the parameter; the tour's "Set your first real goal" uses it.
- **Finished chapters** are kept per real member in `localStorage` under `goals.tour.finished.<memberId>` (`finished.ts`), so on one device only.

### Time zones

Each member's notifications run on their own clock: `users.timezone`, or `APP_TIMEZONE` while it is unset. The client sends `Intl.DateTimeFormat().resolvedOptions().timeZone` with `PATCH /api/users/:id/touch` (once per page load, from `UserContext`); the server saves it when `isValidTimeZone` passes and it differs from the stored value, so a member who travels or moves follows their phone. The planner (every 15 minutes, because some zones are on a :30 or :45 offset) reads each member's `localDate` and `localHour` through `appToday`/`appHour` with that zone. `appClock.ts` takes an optional zone: `appToday(now, tz)` and `appHour(now, tz)`. It also has `isValidTimeZone(tz)`, and `nextLocalHour(now, tz, hour)` for the next time that zone's clock reads `hour`:00, such as when quiet hours end; it handles :30/:45 offsets and DST. "Logged today" for a trigger means a `progress_entries.created_at` on the member's local date for that day or an earlier one, an entry [logged ahead](#entries-logged-ahead) for that date, or a close-out for it. Which goals are running, the streak day and the dashboard's "today" stay on `APP_TIMEZONE`, so a notification never quotes a number the app doesn't show.

### Group defaults

New members copy `reminder_default_enabled`, `reminder_default_hour`, `default_smart_timing`, `default_quiet_start` and `default_quiet_end` from their group when the profile is created (`groupService.createGroup` and `approveJoinRequest`). Changing a default later doesn't change existing members.

## Observability

### Server logs

Every log line is one JSON object on stdout, written by [pino](https://getpino.io) (`server/src/logger.ts`). Docker collects it, and the base compose file rotates it (see [Compose files](#compose-files)). Locally (`NODE_ENV=development`) the same lines are pretty-printed by `pino-pretty`.

```json
{"level":"info","time":"2026-12-06T14:03:22.114Z","env":"production","service":"server","reqId":"3f6c2e9a-...","msg":"request completed","method":"GET","route":"/api/dashboard/personal","status":200,"durationMs":14,"memberId":"11111111-1111-4111-8111-111111111111"}
```

| Field | Meaning |
|-------|---------|
| `level` | `trace`, `debug`, `info`, `warn`, `error` or `fatal` as text. `LOG_LEVEL` sets the minimum (default `info`, `silent` under `NODE_ENV=test`) |
| `time` | ISO 8601 UTC timestamp |
| `env`, `service` | `NODE_ENV` and the constant `server`, on every line |
| `module` | Which part of the server wrote the line (`push`, `email`, `cron`, `reminders`, `challenge`, `migrate`, `auth`, ...). Modules use `logger.child({ module })`. Better Auth's own messages come through as `module: "auth"` |
| `reqId` | The request id, on the request line and on anything logged through `req.log` |
| `err` | An error passed as `{ err }`: `type`, `message` and `stack` |

**Request line.** `server/src/middleware/requestLogger.ts` (pino-http) writes one line per completed request, mounted first in `app.ts` so `/api/auth/*` and CORS-rejected calls are covered too. It holds `method`, `route` (the matched pattern such as `/api/goals/:id`, not the raw URL; the path without its query string if no route matched), `status`, `durationMs` and `memberId` (the signed-in member's UUID, absent when signed out). Level is `error` for 5xx and `info` for everything else, so the 401s from `/api/me` are not noise. `/health` is not logged: Docker calls it every 15 seconds (`/api/health` is logged like any request). The error handler logs the error itself (with its stack) under the same `reqId`: `error` for 5xx, `warn` for 4xx. It leaves out the `body` that body-parser puts on a malformed-JSON error, which is the raw request text.

**Cron.** The hourly job logs `hourly job started`, then `hourly job finished` with `durationMs`, or `hourly job failed` with `err`. The notifications planner (every 15 minutes) logs the same three lines as `notifications job started`, `finished` and `failed`; per-member trigger and delivery failures are logged separately under `module: notifications`. An `unhandledRejection` or `uncaughtException` is logged at `fatal` and the process exits with code 1, so Docker (`restart: unless-stopped`) starts a fresh one.

### Request id

```
browser ──▶ nginx ($request_id) ──X-Request-Id──▶ Express (req.id) ──▶ log lines, X-Request-Id response header, 5xx body
```

- nginx generates `$request_id` per request, writes it to its own JSON access log (`request_id`) and sends it to Express as `X-Request-Id`. The `/api/` location always overwrites a client-sent header, so a caller cannot pick the id.
- Express uses the incoming `X-Request-Id` when it is 1 to 128 characters of `A-Za-z0-9._-`, and otherwise (direct calls, tests, anything odd) generates a UUID. It sets `req.id`, adds the `reqId` field to every line logged through `req.log`, and echoes the id as the `X-Request-Id` response header.
- A 5xx response outside development is `{ "error": "Internal server error", "requestId": "..." }`. A family member's screenshot of that id finds the request line, the error line and its stack: `docker compose logs --no-log-prefix server | jq 'select(.reqId == "<id>")'`, and the nginx line with `docker compose logs --no-log-prefix client | jq 'select(.request_id == "<id>")'`.

The nginx access log (`client/nginx.conf`, `log_format json_access`) has `time`, `remote_addr`, `method`, `uri`, `status`, `request_id`, `request_time`, `upstream_response_time`, `bytes_sent` and `user_agent`. It logs `$uri`, never the query string, because a query can carry a token (the page a password-reset link lands on, for example). The API paths that carry a secret in the path itself (`/api/auth/reset-password/<token>`, `/api/claims/<token>`, `/api/groups/lookup/<code>`) are logged with a placeholder such as `/api/claims/:token`, and app pages such as `/claim/<token>` are logged as `/index.html`, the file nginx serves for them. Values are strings; `upstream_response_time` is `-` for static files.

### Metrics

`server/src/metrics.ts` keeps a [prom-client](https://github.com/siimon/prom-client) registry (its own, not the global one) and serves it in the Prometheus text format from a **separate HTTP server** on `METRICS_PORT` (default `9464`; `0` turns it off), started from `index.ts` after the app listens. It answers `GET /metrics` and nothing else. The app on port 3001 does not serve `/metrics` at all: nginx only forwards `/api/`, and a separate port means no proxy change can expose it by accident. Compose does not publish the port, so only containers on the Compose network (a Prometheus container) can reach it. Besides the metrics below it exports the standard Node ones (`nodejs_heap_size_*`, `nodejs_gc_*`, `nodejs_eventloop_lag_*`, `process_*`).

| Metric | Type | Labels | Meaning |
|--------|------|--------|---------|
| `http_request_duration_seconds` | histogram (5 ms to 5 s) | `method`, `route`, `status_code` | Every request except `/health`; its `_count` is the request count |
| `goals_db_pool_connections` | gauge | `state` = `total`, `idle`, `waiting` | Postgres pool, read at each scrape. Sustained `waiting` means the pool is too small or queries are slow |
| `goals_progress_entries_total` | counter | | Progress entries created |
| `goals_daily_completions_total` | counter | | Days newly closed out (marking an already closed day again does not count) |
| `goals_auth_signins_total` | counter | `method` = `email`, `social`; `outcome` = `success`, `failure` | Sign-in attempts |
| `goals_signups_total` | counter | `method` = `email` | Successful email sign-ups |
| `goals_push_sent_total` | counter | `outcome` = `sent`, `failed`, `expired` | Web Push deliveries; `expired` is a 404/410 from the push service (the subscription is deleted) |
| `goals_email_sent_total` | counter | `outcome` = `sent`, `failed`, `skipped` | Transactional emails; `skipped` is "email not configured" |
| `goals_notifications_total` | counter | `category` = `pace`, `streak`, `milestone`, `family`, `planning`, `recap`, `welcome_back`, `group`; `channel` = `push`, `email`; `outcome` = `sent`, `queued`, `skipped_pref`, `skipped_cap`, `duplicate`, `no_target`, `failed` | Every `deliver()` call by what it did (queued rows are counted again when `flushQueue` sends them). `goals_push_sent_total` stays the per-device count |
| `goals_cron_runs_total` | counter | `job` = `hourly`, `notifications`; `outcome` = `success`, `failure` | Scheduled job runs |
| `goals_cron_duration_seconds` | histogram | `job` | Run time of the job |
| `goals_cron_last_success_timestamp_seconds` | gauge | `job` | Unix time of the last successful run; alert when it stops advancing |
| `goals_client_errors_total` | counter | `kind` = `render`, `error`, `unhandledrejection`, `api` | Browser error reports accepted by `POST /api/client-errors` (see Client errors) |
| `goals_app_info` | gauge | `version` | Always 1. `version` is `APP_VERSION` (a git sha when CI passes one), else `unknown` |

**Cardinality rule.** Label values come from a small fixed set: an enum, an allowlist or a route pattern. Never a user id, an email, a raw path or an error message. A new label needs the same discipline, or Prometheus's memory grows without bound.

**The `route` label** is the matched Express pattern (`/api/goals/:id`), taken from the same record the request logger keeps (`routePatternOf` in `requestLogger.ts`), so a log line and a metric always agree. A request that matches no route is `unmatched`, never its raw path: scanners and 404s cannot create series. That includes a `401` from `requireMember` and a malformed JSON body, which fail before a route is reached. Better Auth's catch-all `/api/auth/*` is mapped to an allowlist of actions (`/api/auth/sign-in/email`, `/api/auth/callback/:provider`, `/api/auth/reset-password/:token`, ...) and anything else is `/api/auth/other`. A request whose client hung up before the response finished is recorded with `status_code="499"`.

**Sign-ins and sign-ups** are counted in the metrics middleware from the Better Auth route and its response status, not by hooking Better Auth, so an upgrade cannot silently break them and `auth.ts` stays untouched. Email sign-in is a 2xx (`success`) or anything else (`failure`, including the 429 of a rate limit). A social sign-in is counted when the provider sends the browser back to `/api/auth/callback/:provider`: a redirect without `error=` is `success`. Starting one (`/api/auth/sign-in/social`) is not counted. Better Auth treats a first social sign-in as a sign-up, but that is indistinguishable here, so it counts as a social sign-in and `goals_signups_total` is email only.

**Adding a metric.** Define it in `metrics.ts` (`registers: [registry]`), add it to the `metrics` object and increment it where the event happens. Tests reset the registry with `registry.resetMetrics()` and read it with `registry.getMetricsAsJSON()`.

### Client errors

A crash in a family member's browser used to vanish: the `ErrorBoundary` showed a message and forgot it. Now the client reports it, and it lands in the server log next to everything else.

```
browser ──sendBeacon (fetch keepalive fallback)──▶ POST /api/client-errors ──▶ warn line, module "client", source "client"
```

- **What reports.** `utils/errorReporter.ts` (`reportError`) is called by `ErrorBoundary.componentDidCatch` (`kind: render`, with the component stack), by the `error` and `unhandledrejection` listeners installed in `main.tsx` (cross-origin "Script error." and ResizeObserver loop noise are ignored), and by the axios response interceptor in `api/client.ts` (`kind: api` for 5xx answers and for calls that got no response at all, status 0; 4xx are not reported). An unhandled rejection that is an axios error is left to the interceptor, so it is not reported twice.
- **Joining server logs.** For `api` reports the client sends the response's `X-Request-Id` as `requestId`, so `docker compose logs --no-log-prefix server | jq 'select(.reqId == "<id>" or .requestId == "<id>")'` shows the failing request, its error and stack, and the browser's side of it.
- **Client caps.** The same kind, message and path is sent once per page load, and at most 20 reports per page load. `reportError` never throws and never reports its own failures, so it cannot loop. The build may expose a version as `VITE_APP_VERSION`; it is sent as `appVersion` when set and omitted otherwise.
- **In the practice family** (the [tour](#the-tour-and-the-practice-family-client)) only `render` crashes are reported, with the chapter's id as `practice`. They have their own cap of 5 per page load and are de-duplicated apart from the real account's, so neither uses up the other's. The metric counts them as any `render` report; the log line tells them apart, so `jq 'select(.source == "client" and .practice)'` shows only these.
- **Server.** `routes/clientErrors.ts` is mounted before the app-wide `express.json()` (100 kb), so its own parser bounds the body at 16 kb first (413 above that); it also accepts `text/plain`, which `sendBeacon` uses for a plain string (the client sends a Blob typed `application/json`). The session is optional, because errors on the sign-in page must count; when a profile is signed in the line carries `memberId`, and a failing session lookup just makes the report anonymous. A zod schema rejects unknown fields and anything over its cap with 400, so the log cannot be filled with free-form data. The limiter (`clientErrorLimiter`: 30 per 15 minutes per person, per IP when signed out) answers 429 and does not log the excess.
- **The log line** (`warn`, message `client error`): `kind`, `message`, `stack`, `path`, `requestId`, `status`, `appVersion`, `componentStack`, `practice` (only for a crash in the tour; `^[a-z0-9-]{1,40}$`), `userAgent` (first 200 characters of the header) and `memberId`. `message` and `stack` are whatever the browser produced, so they are the one place text from outside lands in the log: the server escapes it (it is a JSON string) but cannot know what it says.
- **Privacy.** `path` is the pathname only: the client sends `location.pathname`, and the server cuts any `?query` or `#hash` again, because a query can carry a token (a password-reset link). Some paths carry a secret in the path itself: a claim link's token (`/claim/<token>`, `POST /api/claims/<token>`) and a group's invite code (`/join/<code>`, `/api/groups/lookup/<code>`). Both sides replace those with `:token` or `:code` in `path`, `message` (an `api` report's message names its path), `stack` and `componentStack` (`redactSecrets` in `utils/errorReporter.ts` and `routes/clientErrors.ts`). People are identified by member UUID only. Nothing else leaves the browser: no request or response bodies, no headers other than the user agent, no query strings.

### Privacy rules

Logs are readable by whoever can run `docker compose logs` and are easy to copy elsewhere, so they follow the same rules as any other copy of the data:

- People are identified by member UUID only: never a display name, an email or a login id.
- No request or response bodies, no headers and no query strings are logged. Handlers log ids and counts, not content (a push line has the recipient's id and the title, not the message).
- Email addresses are masked (`a***@example.com`) wherever an email-sending path mentions a recipient, including any address Resend echoes in an error.
- pino redacts `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]` and any `email`, `password`, `token` or `endpoint` (a Web Push URL) key at up to three levels of nesting (`REDACT_PATHS` in `logger.ts`). Redaction is a backstop, not permission to log objects: pass the specific fields.
- In development only, the text of an email without a configured sender and the body of a push without VAPID keys are printed, so reset links can be clicked locally.

Adding a log line: `const log = logger.child({ module: 'name' })`, then `log.error({ err, userId }, 'what failed')`. Put values in fields, not in the message, and use `req.log` in a handler to carry the request id.

### Monitoring stack

`monitoring/` is an optional Compose project (`goals-monitoring`) that collects the logs and metrics above and alerts on them. It is separate from the app: the app's compose files are unchanged, and the stack joins the app stacks' existing networks (`goals-prod_goals-net`, and `goals-staging_goals-net` with `docker-compose.staging-scrape.yml`) as external networks. Setup is in [docs/self-hosting.md](docs/self-hosting.md#monitoring), variables in [docs/configuration.md](docs/configuration.md#monitoring-stack-monitoringenv).

```
 server (prod, staging) ── stdout JSON ─▶ Docker ──┐ docker.sock (read-only)
 server :9464/metrics ─── scrape, env label ───────┤
 host: node_exporter, containers: cAdvisor ────────┼─▶ Alloy ──▶ Loki       (30 d, filesystem) ──┐
 blackbox probe of GOALS_PUBLIC_URL / and /api/health ┘    └──▶ Prometheus  (30 d / 5 GB)  ──────┴─▶ Grafana ──▶ email (Resend SMTP)
                                                                                                        ▲
                                              reverse proxy (ops.example.com → goals-grafana:3000, network `web`)
```

- **Alloy** (`monitoring/alloy/config.alloy`) is the only collector. Logs: every container whose Compose project is `goals-*` (`goals-prod` becomes `env="prod"`, `goals-staging` `env="staging"`, the monitoring stack itself `env="monitoring"`) goes to Loki with the labels `env`, `service` (the Compose service: `server`, `client` = nginx, `db`) and, for `server` lines, `level` parsed from the JSON. Request ids, member ids and routes are deliberately **not** labels: they live in the line and are found with LogQL (`| json`). Metrics are pushed to Prometheus by remote write, so Prometheus has no scrape config. Scrape jobs: `goals-server` (`env` = `prod`/`staging`), `host`, `cadvisor` (`env`, `service`, `name` for goals-* containers only) and `blackbox` (`probe` = `site`/`health`, `env="prod"`). A scraped metric whose own label collides with a scrape label is renamed `exported_*`: the cron metrics' `job` is `exported_job`.
- **Prometheus** keeps 30 days or 5 GB. **Loki** (single binary, TSDB schema v13) keeps 30 days through its compactor.
- **Grafana** provisions everything from files in `monitoring/grafana/`: datasources (fixed uids `prometheus`, `loki` and `goals-postgres`, the last being the prod database as the read-only `grafana_ro` role, see [Reporting schema](#reporting-schema-reporting-migration-016)), dashboards (`dashboards/*.json`, folder Goals) and alerting (`provisioning/alerting/`: rules, one email contact point, one policy).

**Dashboards** (all have an `env` variable, default `prod`, except Host and Product usage, which is prod only):

| Dashboard | Shows |
|-----------|-------|
| Service | Server up, version, request rate, 5xx ratio, p50/p95 latency by route, requests by status class, DB pool, event-loop lag, memory, restarts, cron age and runs, push, email and sign-in outcomes |
| Logs | Warnings and errors per service, the server error stream, a `requestId` box that finds a request across nginx, server and client reports, nginx 5xx |
| Client errors | Reports by kind, top messages and pages, the latest reports (path, kind, message, requestId, memberId) |
| Host & containers | Host CPU, memory, disk, load; memory, CPU and network per container; uptime probe status, duration and certificate expiry |
| Product usage | Site-wide, across all groups, from the `reporting` views over the time range: members, active members, groups, goals created, entries, sign-ups, push opt-in; daily active members, entries / completions / cheers, sign-ups and goals per day; members by group (id only), last-active buckets, claimed vs unclaimed profiles; notifications sent per day by category, and outcome and opens by category (`reporting.notifications`) |

**Alert rules** (group `Goals prod`, evaluated every minute, email to `ALERT_EMAIL`; only `env="prod"` series, host rules apply to the shared server):

| Rule | Condition | For |
|------|-----------|-----|
| Site probe failing | `probe_success == 0` for `/` or `/api/health` | 3 min (no data also alerts) |
| Server metrics endpoint down | `up{job="goals-server"} == 0` | 2 min (no data also alerts) |
| High 5xx ratio | 5xx / all requests over 10 min > 5%, and more than 3 requests a minute | 5 min |
| Slow requests | p95 over 15 min > 1.5 s, and more than 3 requests a minute | 5 min |
| Scheduled job failed | any `goals_cron_runs_total{outcome="failure"}` in the last 2 h | at once |
| Scheduled job has not succeeded | no success for 75 min (the server's start time stands in until its first success) | 5 min |
| Many client error reports | more than 20 `goals_client_errors_total` in 15 min | at once |
| Disk filling up | `/` more than 85% used | 10 min |
| Host memory low | less than 10% of memory available | 10 min |

Traffic-based rules (5xx, latency, cron, client errors) treat "no data" as fine: a quiet night is not an outage. The probe, scrape, disk and memory rules treat it as an alert (after the same `for:` period, so an Alloy restart does not page), so a dead Alloy or Prometheus, or a host mountpoint selector that matches nothing, is noticed instead of staying silent; the alert text says so. Staging is on the dashboards but never alerts. Notifications are grouped by alert name, repeat every 4 hours, and carry a link to the dashboard panel that explains them.

## Deployment Architecture

The step-by-step guide is [docs/self-hosting.md](docs/self-hosting.md); every environment variable is in [docs/configuration.md](docs/configuration.md).

### Single-stack internal architecture

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│    nginx      │────▶│   Express    │────▶│  Postgres 16 │
│   (client)    │     │   (server)   │     │    (db)      │
│      :80      │     │    :3001     │     │   :5432      │
└──────────────┘     └──────────────┘     └──────────────┘
       │
       ├── Serves React build (static files)
       └── Proxies /api/* → Express server (adds X-Request-Id, see Observability)

All services: restart: unless-stopped, healthcheck configured
Startup order: db healthy → server healthy → client starts
```

The stack sits behind any reverse proxy that terminates HTTPS (required for secure cookies, the Web Push API and the PWA service worker). Only the client container is meant to be reachable from the proxy; the server and database are internal.

### Compose files

| File | Purpose |
|------|---------|
| `docker-compose.yml` | Base: three services on a private network, healthchecks, environment forwarding, and log rotation (`json-file`, 5 files of 10 MB per service, so each keeps at most 50 MB). Works on its own locally |
| `docker-compose.prod.yml` | Example override for a deployment: declares the external `web` network the reverse proxy uses and attaches the client to it under a unique alias |
| `docker-compose.staging.yml` | Example second environment on the same host: its own database, `NODE_ENV=staging`, and its own alias on `web` |
| `docker-compose.sandbox.yml` | Local development: `goals_sandbox` database, `SANDBOX=true` |
| `docker-compose.dev.yml` | Local development: publishes Postgres on `localhost:5432` for host-side migrations and seeding |

### CI/CD

| Workflow | What it does |
|----------|--------------|
| `ci.yml` | On every pull request and push to `main`: server and client tests, typechecks, lint, a dependency audit (`--audit-level=high`), a client build, and the server integration tests against a Postgres service. Pull requests into `main` from this repository also deploy to staging. A push to `main`, or **Run workflow** on `main`, deploys to production, but only after every check above has passed on `main` itself |
| `dependabot-auto-merge.yml` | Approves Dependabot's patch and minor security fixes and turns on auto-merge, so they merge once the required checks pass (see below) |
| `dev-setup.yml` | When dev-setup files change: follows [docs/development.md](docs/development.md) from a clean clone (`./dev.sh setup`, server boots without `DATABASE_URL`, `/health`, integration tests), runs `scripts/test-dev-env.sh`, and checks that every compose override still merges with the expected networks |
| `codeql.yml` | CodeQL analysis of the JavaScript/TypeScript on pull requests, pushes to `main` and weekly |

**Dependency updates.** Dependabot opens security fixes only: routine version updates are off in `.github/dependabot.yml` (`open-pull-requests-limit: 0`), and the Docker images stay on Node 22 LTS. `dependabot-auto-merge.yml` approves a fix only when Dependabot opened the PR and made its latest push, the commits verify as Dependabot's, and the update is a patch or minor. Majors stay open for the owner. Anything else pushed to such a branch skips the workflow, and branch protection dismisses the earlier approval. Branch protection on `main` requires the code owner's review for anything under `.github/` (see `.github/CODEOWNERS`), so the workflows, this config and the auto-merge rules can't change without the owner. A merge made by the workflow's `GITHUB_TOKEN` starts no new workflow run. An auto-merged fix therefore reaches production with the next deploy: the owner's next merge, or **Run workflow** on `ci.yml`. `main` does not require branches to be up to date, because Dependabot only rebases on conflicts; every PR's checks already run against its merge with the current `main`, and production re-checks `main` before deploying.

**Workflow hardening.** Every workflow defaults to a read-only `GITHUB_TOKEN` (`permissions: contents: read`), and every action is pinned to a full commit SHA. The deploy jobs SSH into the server and run a script there. Nothing from the event payload is interpolated into that script: values travel as environment variables, and the pull request's branch name is base64-encoded, then decoded and checked against `[A-Za-z0-9._/-]` on the server before use. Pull requests from forks never deploy (and never receive secrets). The server path comes from the `DEPLOY_DIR` repository variable: production builds from that checkout, and staging from its own clone in `$DEPLOY_DIR/staging/src` (created on its first deploy), so deploying a pull request never changes the code production builds from. Staging and production deploys share one concurrency group, so they run one at a time without cancelling a deploy in progress. This deployment is specific to this repository's owner; see [docs/self-hosting.md](docs/self-hosting.md#continuous-deployment-example).

## Key Dependencies

### Server
- express, cors, dotenv
- pg (node-postgres)
- zod (validation)
- date-fns (date math in frequency calc)
- web-push (Web Push / VAPID notifications)
- node-cron (hourly reminder scheduler)
- pino, pino-http (structured JSON logs and request logging; pino-pretty in development only)
- prom-client (Prometheus metrics, served on a separate port)
- better-auth (accounts: email + password, Google OAuth, sessions; ESM-only, loaded via dynamic `import()`)
- typescript, tsx (dev), ts-jest + jest + supertest (tests)

### Client
- react 18, react-dom, react-router-dom v7
- @mui/material v5, @mui/icons-material, @emotion/react, @emotion/styled
- @tanstack/react-query v5
- axios
- better-auth (`better-auth/react` client for sign-in / sign-up / session)
- date-fns
- Inter (body) and Space Grotesk (figures, headings) from the Google Fonts CDN (`index.html`)
- Light-only theme: design tokens in `src/theme/tokens.ts`, MUI theme in `src/theme/createTheme.ts` (no dark mode)
- PWA manifest + service worker (`public/sw.js`) for push notification support
- typescript, vite, vitest (dev)
