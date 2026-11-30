# Architecture Reference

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
    push_reminders_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_group ON users(group_id);

CREATE TABLE IF NOT EXISTS categories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id    UUID NOT NULL REFERENCES groups(id),
    name        VARCHAR(100) NOT NULL,
    icon        VARCHAR(50),
    sort_order  SMALLINT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(group_id, name)
);

CREATE TABLE IF NOT EXISTS goals (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id),
    category_id     UUID REFERENCES categories(id),
    period_key      CHAR(7) NOT NULL,
    title           VARCHAR(255) NOT NULL,
    target_value    NUMERIC(10,2) NOT NULL,
    unit            VARCHAR(50) NOT NULL,
    frequency_type  VARCHAR(10) NOT NULL CHECK (frequency_type IN ('total','daily','weekly')),
    is_archived     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_goals_user_period ON goals(user_id, period_key);
CREATE INDEX IF NOT EXISTS idx_goals_category ON goals(category_id);

CREATE TABLE IF NOT EXISTS progress_entries (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    goal_id      UUID NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    value        NUMERIC(10,2) NOT NULL,
    logged_for   DATE NOT NULL,
    note         VARCHAR(500),
    logged_unit  VARCHAR(50),    -- original unit entered by user (if different from goal unit)
    logged_value NUMERIC(10,2),  -- original value entered by user before conversion
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_progress_goal ON progress_entries(goal_id);
CREATE INDEX IF NOT EXISTS idx_progress_logged_for ON progress_entries(goal_id, logged_for);

CREATE TABLE IF NOT EXISTS push_subscriptions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint    TEXT NOT NULL UNIQUE,
    p256dh      TEXT NOT NULL,
    auth        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);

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

-- Internal migration tracking (managed by migrate.ts, not part of app schema)
CREATE TABLE IF NOT EXISTS schema_migrations (
    filename    VARCHAR(255) PRIMARY KEY,
    applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

## Migration System

Migrations live in `server/src/db/migrations/` as numbered SQL files (`001_initial.sql`, etc.).

`server/src/db/migrate.ts` exports `runMigrations()`:
- Called automatically on server startup (before `app.listen`)
- Idempotent: tracks applied files in `schema_migrations`, skips already-applied ones
- Each migration runs in a transaction — rolls back on error
- Can also be run standalone: `npm run migrate`

To add a migration: create `002_add_something.sql` in the migrations directory. It will be picked up on next startup.

## API Reference

### Health

```
GET /health
→ { status: 'ok', sandbox: false, timestamp: '2026-04-04T...' }
```

Used by the Docker healthcheck and local backend checks. In production, Caddy routes public DNS to the client container, so `https://goals.ayhamhuq.com/health` is handled by the React SPA unless the proxy is extended to expose backend health directly.

### Users

```
GET /api/users
→ User[]  (ordered by sort_order)

PATCH /api/users/:id/touch
→ 204  (updates last_active_at = NOW())
```

### Categories

```
GET /api/categories?group_id=<uuid>
→ Category[]  (ordered by sort_order)

POST /api/categories
Body: { group_id: uuid, name: string, icon?: string }
→ 201 Category
```

### Goals

```
GET /api/goals?user_id=<uuid>&period_key=<YYYY-MM>
→ Goal[]  (with category_name, category_icon joined)

POST /api/goals
Body: { user_id, category_id?, period_key, title, target_value, unit, frequency_type }
→ 201 Goal

PUT /api/goals/:id
Body: { title?, target_value?, unit?, frequency_type?, category_id? }
→ Goal  (404 if not found)

DELETE /api/goals/:id
→ 204  (404 if not found)

POST /api/goals/copy-from-previous
Body: { user_id, from_period_key, to_period_key }
→ 201 { copied: number }
```

### Progress

```
GET /api/progress?goal_id=<uuid>
→ ProgressEntry[]

POST /api/progress
Body: { goal_id, value, logged_for (YYYY-MM-DD), note?, logged_unit?, logged_value? }
→ 201 ProgressEntry

PUT /api/progress/:id
Body: { value?, logged_for?, note?, logged_unit?, logged_value? }
→ ProgressEntry

DELETE /api/progress/:id
→ 204
```

### Dashboard

```
GET /api/dashboard/personal?user_id=<uuid>&period_key=<YYYY-MM>
→ PersonalDashboardResponse

GET /api/dashboard/group?group_id=<uuid>&period_key=<YYYY-MM>
→ GroupDashboardUserSummary[]
```

### History

```
GET /api/history?user_id=<uuid>
→ string[]  (distinct period_keys where user has goals, desc)

GET /api/history/:period_key?user_id=<uuid>
→ PersonalDashboardResponse  (same shape as personal dashboard, read-only intent)
```

### Push Notifications

```
GET /api/push/vapid-public-key
→ { publicKey: string }

POST /api/push/subscribe
Body: { user_id: uuid, endpoint: string, p256dh: string, auth: string }
→ 201

DELETE /api/push/unsubscribe
Body: { endpoint: string }
→ 204
```

### User Preferences

```
PATCH /api/users/:id/preferences
Body: { push_reminders_enabled?: boolean, reminder_hour?: number }
→ 200 User
```

### Accounts & Authentication

```
ALL /api/auth/*                       # owned by Better Auth (sign-up/email, sign-in/email,
                                      # sign-in/social, sign-out, get-session, callback/google, ...)
GET /api/me
→ { authUser: { id, email, name } | null, member: User | null }   # 200 with nulls when signed out
GET /api/auth-config
→ { google: boolean }                 # whether to show "Continue with Google"
POST /api/claims/:token               # requires a session
→ 200 { member: User }                # login now linked to that profile
→ 401 signed out · 404 unknown token · 410 expired or already used · 409 login already linked to another profile
POST /api/admin/claims                # admin PIN cookie required
  body { user_id: uuid }
→ 201 { url: "<BETTER_AUTH_URL>/claim/<token>" }   # 404 if the profile does not exist
```

`GET /api/admin/users` rows also carry `claimed: boolean` (`auth_user_id IS NOT NULL`).

## API Response Shapes

### PersonalDashboardResponse
```json
{
  "period_key": "2026-04",
  "days_in_month": 30,
  "days_elapsed": 4,
  "weeks_elapsed": 0.57,
  "goals": [
    {
      "id": "uuid",
      "title": "Read books",
      "category": { "id": "uuid", "name": "Reading" },
      "target_value": 4,
      "unit": "books",
      "frequency_type": "total",
      "current_value": 1,
      "expected_value": null,
      "percentage": 25,
      "on_track": null,
      "recent_entries": [
        { "id": "uuid", "value": 1, "logged_for": "2026-04-02", "note": null, "logged_unit": null, "logged_value": null }
      ]
    }
  ]
}
```

### GroupDashboardUserSummary
```json
{
  "user": { "id": "uuid", "display_name": "Alice", "avatar_color": "#5C6BC0" },
  "goals_summary": {
    "total_goals": 5,
    "completed": 1,
    "on_track": 3,
    "avg_percentage": 42.5
  }
}
```

## Authentication

Accounts are being rolled out in stages (plan: [docs/auth-plan.md](docs/auth-plan.md)). **PR 1** adds the identity layer and lets the existing family attach logins to their existing profiles. Nothing is enforced yet: the avatar picker at `/` still works and API routes still trust the request.

**Identity vs profile.** [Better Auth](https://www.better-auth.com) (free, self-hosted, MIT) owns *identity*: `auth_user`, `auth_session`, `auth_account`, `auth_verification`, stored in the app's Postgres. Our `users` table remains the *profile and membership* record (display name, avatar, group, role) and is linked by `users.auth_user_id`. A login may have no profile and a profile may have no login (not yet claimed).

**Sign-in methods.** Email + password always works (including in the iOS home-screen PWA). "Continue with Google" appears only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set. Sessions last ~60 days. The session cookie is first-party because nginx serves the SPA and proxies `/api` from the same origin.

**Claim flow** (moves an existing profile and its history onto a login):
1. In the admin dashboard, **Users → Copy claim link** calls `POST /api/admin/claims`. A token (32 random bytes, base64url) is created; only its sha256 hash is stored, with a 14-day expiry.
2. The person opens `/claim/<token>`, signs in or creates an account, and the client calls `POST /api/claims/<token>`.
3. The server checks the token (unknown 404, expired or used 410), refuses if this login is already linked to a *different* profile (409, token not consumed), then consumes the token and sets `users.auth_user_id` in a single SQL statement.
4. The client selects that profile and goes to `/dashboard`.

Re-claiming a profile deliberately replaces its `auth_user_id`; it doubles as the "forgot password" fallback (issue a new link, attach a new login).

**Server wiring.**
- `server/src/auth/auth.ts`: `getAuth()` lazily builds the `betterAuth({...})` instance (pg pool, `modelName` renames, 60-day sessions, `trustedOrigins` from `BETTER_AUTH_URL` + `TRUSTED_ORIGINS`, Google only when configured, client IP taken from `X-Forwarded-For` skipping the private Caddy/nginx hops).
- `app.ts` mounts `app.all('/api/auth/*', …)` **before** `express.json()` (Better Auth parses its own bodies).
- `server/src/auth/currentMember.ts`: `getCurrentMember(req)` → `{ authUser, member }` (session via `auth.api.getSession`, then `users` by `auth_user_id`). This is the single seam route tests mock (`jest.mock('../../auth/currentMember')`).
- `server/src/services/claimService.ts`: claim token create/redeem, and `syncAdminRole()`, an idempotent startup step that sets `role='admin'` for `ADMIN_USER_ID`.
- `config.assertAuthConfig()` runs at startup: `BETTER_AUTH_SECRET` is required whenever `NODE_ENV` is not `development`/`test` (so staging and production fail fast with a clear message).

**ESM-only dependency in a CommonJS server.** `better-auth` ships ESM only. `server/tsconfig.json` uses `module`/`moduleResolution` `node16` (output stays CommonJS because `package.json` has no `"type": "module"`), which preserves `await import('better-auth')` so it loads on any supported Node. Jest compiles to plain CommonJS (see `jest.config.js`), where `import()` becomes `require()` and `jest.mock` works. Docker and CI use Node 22.

**Schema ownership.** `migrate.ts` is the only thing that changes the schema. `010_auth_tables.sql` mirrors what Better Auth expects; never run `better-auth migrate` against a real database.

**Client.** `client/src/lib/authClient.ts` (`createAuthClient()` from `better-auth/react`, same-origin), `components/auth/AuthScreen.tsx` (sign in / create account / Google), `components/auth/ClaimPage.tsx` (route `/claim/:token`, lazy-loaded), `components/admin/ClaimLinkButton.tsx`.

**Reverse proxy.** `client/nginx.conf` appends to `X-Forwarded-For` and forwards Caddy's `X-Forwarded-Proto`, so rate limiting sees real client IPs and cookies are marked Secure.

## Frequency Calculation Logic

Implemented in `server/src/services/frequencyCalc.ts` (56 unit tests).

```typescript
// total: no pacing
percentage = (current / target) * 100
expectedValue = null
onTrack = null

// daily: target is per-day
totalTarget = target * daysInMonth
expectedValue = target * daysElapsed          // daysElapsed = differenceInDays(ref, monthStart) + 1
percentage = (current / totalTarget) * 100
onTrack = current >= expectedValue

// weekly: target is per-week
weeksInMonth = Math.ceil(daysInMonth / 7)
totalTarget = target * weeksInMonth
weeksElapsed = daysElapsed / 7
expectedValue = target * weeksElapsed
percentage = (current / totalTarget) * 100
onTrack = current >= expectedValue
```

Edge cases handled:
- Zero target → percentage = 0 (no division by zero)
- `referenceDate` clamped to `[monthStart, monthEnd]` so past/future period queries are stable
- `daysElapsed` minimum 1 (day 1 of month has 1 day elapsed)

## Streak Tracking

`server/src/services/streakService.ts` exports `getUserStreak(userId, referenceDate?)`.

Computed on-the-fly from `progress_entries` — no cached column needed. Uses a SQL query for distinct `logged_for` dates across all of the user's goals, then walks backward counting consecutive days.

**Grace period:** if a user logged yesterday but not yet today, the streak is still alive. It only resets when the last logged day is 2+ days ago. The streak is included in the `PersonalDashboardResponse` as `streak: number` and displayed as a flame chip in the stats bar.

## Push Notification / Reminder Service

### Web Push (`server/src/services/pushService.ts`)

Sends Web Push notifications via the `web-push` npm package using VAPID authentication. Requires `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_EMAIL` env vars.

### Daily Reminders (`server/src/services/reminderService.ts`)

Exports `sendDailyReminders(currentHour, today)`. Runs via `node-cron` every hour at `:00` (server/src/index.ts). For each user with `push_reminders_enabled=true` and `reminder_hour` matching the current hour:
1. Skips if they already logged progress today
2. Skips if `notification_log` already has an entry for today (idempotent)
3. Computes their streak, composes an encouraging message
4. Sends a Web Push notification to all of the user's subscribed devices and records in `notification_log`

### User Preferences API

`PATCH /api/users/:id/preferences` — update `push_reminders_enabled`, `reminder_hour`.

### Push Subscription API

```
GET /api/push/vapid-public-key
→ { publicKey: string }

POST /api/push/subscribe
Body: { user_id: uuid, endpoint: string, p256dh: string, auth: string }
→ 201

DELETE /api/push/unsubscribe
Body: { endpoint: string }
→ 204
```

### Daily Completions Table

```sql
CREATE TABLE daily_completions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id),
    completed_date  DATE NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(user_id, completed_date)
);
```

Users mark a day as done via **`POST /api/daily-completions`**. This drives the streak — not raw progress entries. GET/DELETE endpoints support range queries and undo.

### Notification Log Table

```sql
CREATE TABLE notification_log (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           UUID NOT NULL REFERENCES users(id),
    notification_type VARCHAR(20) NOT NULL,   -- 'push_reminder'
    sent_for          DATE NOT NULL,
    sent_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(user_id, notification_type, sent_for)  -- prevents double-sends
);
```

## Deployment Architecture

### Production + Staging on One Server

Both environments run on the same Hetzner CX23 using Docker Compose project isolation:

```
Host (Hetzner CX23)
│
├── Docker project: goals-prod   (compose -p goals-prod -f docker-compose.yml -f docker-compose.prod.yml)
│   ├── client/nginx  :80   (Docker web alias: goals-prod-client)
│   ├── server        :3001 (internal only)
│   └── db            :5432 (internal only)   database: goals
│
└── Docker project: goals-staging (compose -p goals-staging -f docker-compose.yml -f docker-compose.staging.yml)
    ├── client/nginx  :80   (Docker web alias: goals-staging-client)
    ├── server        :3001 (internal only)
    └── db            :5432 (internal only)   database: goals_staging
```

The `-p` (project name) flag gives each stack its own namespaced containers, network, and volume (`goals-prod_pgdata` vs `goals-staging_pgdata`), so the two environments are fully isolated at the data layer.

Caddy is owned by the sibling Portfolio deployment and terminates HTTPS on the shared Docker `web` network. Production serves `goals.ayhamhuq.com` and `admin-goals.ayhamhuq.com`, both reverse-proxied to the production Goals client container. Staging can use `staging-goals.ayhamhuq.com` and `admin-staging-goals.ayhamhuq.com`, both reverse-proxied to the staging Goals client container. HTTPS is required for the Web Push API and the PWA service worker.

The admin dashboard is intentionally hostname-based: the React app enters admin mode when the hostname starts with `admin.` or `admin-`. That means `admin-goals.ayhamhuq.com` is the production admin entrypoint; `/admin` on `goals.ayhamhuq.com` is not an admin route. The production admin name is hyphenated so it remains a first-level subdomain covered by Cloudflare Universal SSL.

### Per-Environment Docker Compose

| File | Purpose |
|------|---------|
| `docker-compose.yml` | Base: 3 services, healthchecks, shared config |
| `docker-compose.prod.yml` | Override: adds the `goals-prod-client` alias on the external `web` network |
| `docker-compose.staging.yml` | Override: `goals_staging` DB, `NODE_ENV=staging`, and `goals-staging-client` alias |
| `docker-compose.sandbox.yml` | Local dev only: `goals_sandbox` DB, `SANDBOX=true` |

### Single-Stack Internal Architecture

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│    nginx      │────▶│   Express    │────▶│  Postgres 16 │
│   (client)    │     │   (server)   │     │    (db)      │
│      :80      │     │    :3001     │     │   :5432      │
└──────────────┘     └──────────────┘     └──────────────┘
       │
       ├── Serves React build (static files)
       └── Proxies /api/* → Express server

All services: restart: unless-stopped, healthcheck configured
Startup order: db healthy → server healthy → client starts
```

### CI/CD Pipeline

Defined in `.github/workflows/ci.yml`:

| Trigger | Jobs run |
|---------|----------|
| PR to `main` | All test/lint/typecheck/build jobs |
| PR to `main` | All jobs + `deploy-staging` from the PR branch |
| Push to `main` (merged PR) | All jobs + `deploy-prod` |

Deploy jobs SSH into the server, reset `/opt/goals` to the deployed ref (`github.head_ref` for staging, `main` for production), and run `docker compose up -d --build --remove-orphans`.

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DB_PASSWORD` | `goals` | PostgreSQL password |
| `NODE_ENV` | `production` | Node environment (`production` / `staging`) |
| `VAPID_PUBLIC_KEY` | — | VAPID public key for Web Push (generate with `npx web-push generate-vapid-keys`) |
| `VAPID_PRIVATE_KEY` | — | VAPID private key for Web Push |
| `VAPID_EMAIL` | — | Contact email sent with Web Push requests (e.g. `mailto:you@example.com`) |
| `TZ` | `America/New_York` | Server timezone for reminder scheduling |
| `ADMIN_PIN` | — | PIN required by `/api/admin/auth` for the admin dashboard |
| `ADMIN_USER_ID` | — | Profile id of the family admin. Sets `users.role = 'admin'` on startup and receives challenge notifications |
| `BETTER_AUTH_SECRET` | — | Signs sessions/cookies. **Required** unless `NODE_ENV` is `development`/`test`. Generate with `openssl rand -base64 32`; use a different value per environment |
| `BETTER_AUTH_URL` | `http://localhost:5173` in development, otherwise unset | Public origin of the main app (e.g. `https://goals.ayhamhuq.com`; staging: `https://staging-goals.ayhamhuq.com`). Used for the Google callback URL, trusted origins, and the host of generated claim links. The admin dashboard is on a different hostname, so set this in every deployed environment |
| `TRUSTED_ORIGINS` | — | Optional extra comma-separated origins allowed to call `/api/auth` (`http://localhost:5173` is added automatically in development) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | — | Optional. Enables "Continue with Google". The server starts fine without them |

## Key Dependencies

### Server
- express, cors, dotenv
- pg (node-postgres)
- zod (validation)
- date-fns (date math in frequency calc)
- web-push (Web Push / VAPID notifications)
- node-cron (hourly reminder scheduler)
- better-auth (accounts: email + password, Google OAuth, sessions; ESM-only, loaded via dynamic `import()`)
- typescript, tsx (dev), ts-jest + jest + supertest (tests)

### Client
- react 18, react-dom, react-router-dom v6
- @mui/material v5, @mui/icons-material, @emotion/react, @emotion/styled
- @tanstack/react-query v5
- axios
- better-auth (`better-auth/react` client for sign-in / sign-up / session)
- date-fns
- Inter font (Google Fonts CDN)
- PWA manifest + service worker (`public/sw.js`) for push notification support
- typescript, vite, vitest (dev)
