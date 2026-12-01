# Family Goal Tracker

A lightweight web app for small, trusted groups (families, close friends) to set monthly goals, track daily progress, and hold each other accountable through shared visibility.

## What It Does

- **Monthly goals**: Each user creates goals with a title, goal type (a category such as Fitness or Reading; each group has its own, with its own units), target value, unit, and frequency (total, daily, or weekly).
- **Goal type approval**: a member can propose a new goal type, or a new unit on an existing one. The group admin approves it (optionally fixing the name, icon or rates) or rejects it with a note. A goal on a type or unit that is waiting shows for its owner but cannot be logged until it is approved; a rejected goal is kept as "Not approved" until the owner moves it to an approved type or deletes it. Admins' own proposals are approved at once. See [ARCHITECTURE.md](./ARCHITECTURE.md#goal-types--approval).
- **Multi-unit logging**: Log progress in any unit that has an exchange rate to the goal's unit (e.g. Quran pages or juz, Fitness minutes or hours). Values are converted to the goal's stored unit automatically. Goal types, their units and the rates between them are stored per group (`categories` + `category_units`), not hardcoded.
- **Progress logging**: Log incremental progress with support for backdating. Current value is always `SUM` of entries — never cached.
- **Today**: a week strip to pick the day (a dot marks each closed-out day), a month summary (goals on pace, streak, gift card challenge), and one card per goal. Each bar shows progress plus a tick for where you should be by the selected day, coloured on pace / close / behind, with "12 pages ahead of pace" style copy. **Close out** the day to keep your streak.
- **Goal detail**: the goal's running total against a dashed steady-pace line, a "finishes around" projection, a unit toggle (e.g. pages / juz), and its entries with cheers. Full screen on phones, a side panel beside the list on desktop.
- **Family**: everyone's goals as small pace-coloured bars (People) or ranked by category (By goal type), plus the consistency challenge. Open anyone's goal to cheer an entry.
- **History**: past months with goals completed, a calendar of closed-out days and each goal's final result; copy a month's goals to the current month.
- **Monthly lifecycle**: New month shows an empty state; copy goals from last month in one click.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18 + TypeScript + Vite |
| UI | Material UI v5, light-only theme from `client/src/theme/tokens.ts` (Inter body, Space Grotesk figures and headings) |
| Data Fetching | @tanstack/react-query v5 + axios |
| Backend | Node.js + Express + TypeScript |
| Validation | zod |
| Database | PostgreSQL 16 |
| Deployment | Docker Compose (nginx + Express + Postgres) on Hetzner CX23 |

## Project Structure

```
Goals/
├── client/                  # React frontend
│   ├── src/
│   │   ├── api/             # Axios functions per resource
│   │   ├── hooks/           # React Query hooks + mutations
│   │   ├── context/         # UserContext, PeriodContext
│   │   ├── components/
│   │   │   ├── shell/       # SideNav (desktop), BottomTabs (phone), ProfileSheet, icons
│   │   │   ├── dashboard/   # PersonalDashboard (Today), GroupDashboard (Family), GoalCard, WeekStrip, MonthSummary, ChallengeCard
│   │   │   ├── goals/       # GoalFormDialog (pick / details / propose), GoalTypeEditor, UnitRateRow, MoveGoal
│   │   │   ├── goalTypes/   # GoalTypesTab, GoalTypeReviewPage (admin review of proposed types and units)
│   │   │   ├── progress/    # GoalDetail, ProgressLogDialog, QuickLogButton
│   │   │   ├── history/     # HistoryView, ArchivedMonthDetail
│   │   │   ├── shared/      # BottomSheet, PaceChart, ui (PaceBar, SegmentedControl, InitialAvatar…)
│   │   │   ├── ErrorBoundary.tsx
│   │   │   └── Toast.tsx    # Global snackbar system
│   │   ├── theme/           # tokens.ts (design tokens) + createTheme.ts (MUI theme)
│   │   └── utils/           # pace.ts (pace tick, status, projection), week.ts, frequency.ts
│   ├── Dockerfile           # Multi-stage: Node build → nginx serve
│   └── nginx.conf           # Static files + /api/* proxy
│
├── server/                  # Express backend
│   ├── src/
│   │   ├── db/
│   │   │   ├── pool.ts      # pg.Pool from DATABASE_URL
│   │   │   ├── migrate.ts   # Auto-runs on startup; idempotent
│   │   │   └── migrations/  # 001_initial.sql (full schema)
│   │   ├── routes/          # users, categories, goals, progress, dashboard, history
│   │   ├── services/
│   │   │   ├── dashboardService.ts  # Aggregation + pacing
│   │   │   ├── frequencyCalc.ts     # Pure frequency math (56 tests)
│   │   │   └── pushService.ts       # Web Push via web-push + VAPID
│   │   └── middleware/      # errorHandler, validate (zod)
│   ├── seed.ts              # 1 group, 6 users, 8 categories
│   └── Dockerfile
│
├── db/
│   ├── init.sql             # Placeholder — schema managed by migrate.ts
│   └── init-sandbox.sql     # Creates goals_sandbox DB on first Postgres init
│
├── docker-compose.yml           # Base: 3 services, healthchecks, env-var config
├── docker-compose.prod.yml      # Override: production web-network alias
├── docker-compose.staging.yml   # Override: goals_staging DB + staging web-network alias
├── docker-compose.sandbox.yml   # Override: goals_sandbox DB (local dev only)
├── .env.example                 # All required vars
└── dev.sh                       # Local dev setup script
```

## Quick Start (Local Dev)

```bash
./dev.sh          # normal mode — uses goals DB
./dev.sh sandbox  # sandbox mode — uses goals_sandbox DB, real data untouched
```

Normal mode starts the database, runs migrations + seed, and launches both dev servers. Sandbox mode does the same but against a separate `goals_sandbox` database. An amber banner appears in the UI when sandbox is active.

**Signing in locally.** Every API route needs a signed-in member, so there is no avatar picker any more. In local dev (`NODE_ENV=development`), the sandbox and the public demo, the seed gives each profile a real login (`<name>@demo.local`, password `DEMO_PASSWORD`, default `demo-password`) and the sign-in screen shows a **Try as…** row of avatars: tap one to sign in as that profile. The first profile is the group admin. To sign in with your own email instead, use the form above the row.

### Manual setup

```bash
# 1. Copy env
cp .env.example .env

# 2. Generate VAPID keys for Web Push and add them to .env
npx web-push generate-vapid-keys
# Add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_EMAIL to .env

# 3. Start the database
docker compose up db -d

# 4. Install + migrate + seed
cd server && npm install && npm run migrate && npm run seed && cd ..

# 5. Start the backend (hot reload)
cd server && npm run dev

# 6. In another terminal, start the frontend
cd client && npm install && npm run dev
```

Frontend: http://localhost:5173 · Backend: http://localhost:3001 · Health: http://localhost:3001/health

### Accounts & sign-in (Better Auth)

Sign-in is built on [Better Auth](https://www.better-auth.com) (free, self-hosted; data lives in the app's Postgres). **Every API route now needs a signed-in member**; the avatar picker is gone. Accounts are being introduced in stages (see [docs/auth-plan.md](docs/auth-plan.md)). People attach a login to their existing profile through a one-time **claim link**: an admin opens **Manage group → Members**, chooses **Send claim link** on the profile (only for profiles nobody has signed in to yet) and sends the link to them. A login that is not attached to a profile sees the **onboarding** screen: create a new group, or join one with an invite code.

#### Groups and invites

- **Create a group**: sign up, choose *Create a group*, give it a name and your display name. You become its admin and the group starts with a few default categories.
- **Goal types**: when you create a goal you pick one of your group's types (each with its units), or propose a new type or a new unit. Members' proposals wait for an admin: the goal shows on Today as "Waiting" and can't be logged until it's approved. Admins review them under **Manage group → Goal types** (fix the name, icon or rates, then approve, or don't approve with a note). A goal that isn't approved stays on Today as "Not approved" until you move it to an approved type or delete it.
- **Invite people**: on desktop, **Manage group** in the sidebar; on a phone, tap your avatar on Today → **Manage group** → **Members** (plain members see a read-only **Members** list). Admins see an invite link (`<your-site>/join/<code>`) with **Copy** and **Share** buttons. **New link** replaces the code; the old link stops working.
- **Join**: the invitee opens the link (it shows which group invited them), signs in or creates an account (or chooses *Join with an invite code* and types the code), enters their name and sends a request. Admins get a push notification, and the invitee sees "Waiting for <group> to approve you" until someone decides.
- **Approve**: on the Members page an admin chooses **Approve as new member**, **Approve & link to existing profile** (for someone who already has a profile with history but signed up without their claim link: pick their old, not-yet-signed-in profile) or **Reject**.
- **Roles**: admins can promote members to admin and demote admins; a group always keeps at least one admin.
- **Manage group**: the admin panel (admins only, scoped to their own group). **Insights**: active members, average progress, entries, days closed out and cheers against the period before, entries per day, when people log, and per-member stats with **Send a nudge** for anyone quiet for 3+ days (a push, once a day per member). **Challenges**: start a gift card challenge, set the current leader while it runs (you weigh consistency, goal difficulty and progress; members see who picked), confirm the winner when it ends. **Reminders**: each member gets one daily reminder at their own hour (**My reminders**), the group sets the default for new members, and can turn on a 9 PM "day is about to close" nudge. **Export**: Activity log, Goals, Weekly summary and Challenges as CSVs (one zip when you pick several).
- One group per person for now. Existing profiles still join through claim links as before.

Environment variables (see `.env.example`):

| Variable | Notes |
|----------|-------|
| `BETTER_AUTH_SECRET` | Required whenever `NODE_ENV` is not `development`/`test` (the server refuses to start without it). `openssl rand -base64 32`; use a different one per environment |
| `BETTER_AUTH_URL` | Public origin of the main app, no trailing slash: `https://goals.ayhamhuq.com` (staging: `https://staging-goals.ayhamhuq.com`). Defaults to `http://localhost:5173` in development. Also the host used in claim links, so set it in every deployed environment |
| `TRUSTED_ORIGINS` | Optional extra comma-separated origins allowed to call the auth API |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional. "Continue with Google" is shown only when both are set. Email + password always works |
| `ADMIN_USER_ID` | Optional. Profile id of the family admin; gets `role = 'admin'` on startup |
| `DEMO_SEED`, `SANDBOX` | `true` for the public demo / the sandbox. Turns on one-tap "Try as…" sign-in (also on in `NODE_ENV=development`, never otherwise) |
| `DEMO_PASSWORD` | Optional. Shared password of the `<name>@demo.local` demo logins (default `demo-password`). Only used when quick sign-in is on; the public demo shows it to every visitor, so do not reuse a real password |

`BETTER_AUTH_URL` / `TRUSTED_ORIGINS` also form the CORS allowlist: other origins can no longer call the API with credentials. The demo and sandbox stacks need `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` set like any other deployment.

**Creating a free Google OAuth client** (only if you want "Continue with Google"):

1. In the [Google Cloud console](https://console.cloud.google.com/), create (or pick) a project.
2. **APIs & Services → OAuth consent screen**: choose *External*, fill in the app name and your email, and publish it ("In production") so family members outside your test-user list can sign in. Only the default `openid`, `email` and `profile` scopes are used, which need no Google review.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type *Web application*.
4. Add **Authorized redirect URIs**: `https://<host>/api/auth/callback/google` for each environment (e.g. `https://goals.ayhamhuq.com/api/auth/callback/google` and `https://staging-goals.ayhamhuq.com/api/auth/callback/google`). For local dev add `http://localhost:5173/api/auth/callback/google`. Authorized JavaScript origins are not needed.
5. Copy the client ID and secret into `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in that environment's `.env` and restart the server.

Google sign-in inside an iOS home-screen PWA redirects through Safari; email + password is the dependable fallback there.

### Email (optional)

Email adds **Forgot password?** (a reset link that works for one hour) and a verification email on sign-up. It is off by default and nothing depends on it: without it, "Forgot password?" tells people to ask their group admin for a new claim link, and sign-in never requires a verified address. Mail is sent through [Resend](https://resend.com) (free tier, 100 emails/day) with plain `fetch`, no SDK.

| Variable | Notes |
|----------|-------|
| `RESEND_API_KEY` | Resend API key. Email is on only when this **and** `EMAIL_FROM` are set |
| `EMAIL_FROM` | Sender, on a domain verified in Resend, e.g. `Family Goals <noreply@ayhamhuq.com>` |

Without them the server just logs the recipient and subject of each email it would have sent (in development it also prints the text body, so you can click the reset link from the server console).

Setup:

1. Create a free account at [resend.com](https://resend.com) and open **Domains → Add Domain**. Enter `ayhamhuq.com` (a subdomain such as `mail.ayhamhuq.com` also works).
2. Resend shows DNS records (a DKIM `TXT`, plus an SPF `TXT` and `MX` for the `send` subdomain). Add each one in the Cloudflare dashboard under **DNS → Records**, with the proxy **off** (grey cloud, "DNS only") and exactly the names and values Resend shows. Then click **Verify** in Resend (takes a few minutes).
3. **API Keys → Create API Key** (permission *Sending access*, restricted to that domain). Copy it once.
4. In GitHub, for both the `staging` and `production` environments (Settings → Environments): add the secret `RESEND_API_KEY` and the variable `EMAIL_FROM` (e.g. `Family Goals <noreply@ayhamhuq.com>`). The next deploy writes them to `/opt/goals/<env>/.env`.
5. Locally, put both in `.env` and restart the server.

Emailed links are built from `BETTER_AUTH_URL`, so make sure it is set correctly in each environment.

## Deployment

The app runs on a single Hetzner CX23 server with two isolated environments — **staging** and **production** — sharing the same machine via Docker Compose project isolation. Production is served at `https://goals.ayhamhuq.com`.

```
https://goals.ayhamhuq.com          → prod app    (Portfolio Caddy → goals prod client)
https://staging-goals.ayhamhuq.com  → staging app (Portfolio Caddy → goals staging client)
```

Each environment is a fully independent Docker Compose project (`-p goals-prod` / `-p goals-staging`) with its own containers, network, volume, and database (`goals` / `goals_staging`).

The admin panel lives inside the app: group admins open **Manage group** (the profile sheet on a phone, the side nav on desktop) for insights, members, goal types, challenges, reminders and CSV export, all scoped to their own group (`/api/manage/*`, see [ARCHITECTURE.md](./ARCHITECTURE.md#manage-group-the-admin-panel)). The separate PIN-gated admin site (`admin-goals.ayhamhuq.com`) is retired: its hostnames only redirect to `/members`, and the old `/api/admin` endpoints are gone.

### CI/CD Flow

- **Open/push to a PR** → tests run + auto-deploy to staging from the PR branch
- **Merge to `main`** → tests run + auto-deploy to production

### HTTPS Setup (Custom DNS + Caddy)

Web Push requires HTTPS. Caddy is owned by the sibling Portfolio deployment and terminates TLS for the custom DNS names, then proxies to the Goals client containers on the shared Docker `web` network:

1. Point `goals.ayhamhuq.com` at the Hetzner server. (The old `admin-goals.ayhamhuq.com` name can be removed; until then, send it to `https://goals.ayhamhuq.com/members` with a Caddy `redir`.)
2. Ensure the external Docker network exists: `docker network create web`.
3. Update the sibling Portfolio repo's `Caddyfile`, then redeploy Portfolio or reload Caddy.

Caddy handles TLS automatically via Let's Encrypt and reverse-proxies to the Goals client containers on the shared `web` network. The app containers do not publish host ports in production.

### First-Time Server Setup

```bash
# Install Docker, clone repo, create env files
mkdir -p /opt/goals/prod /opt/goals/staging
# /opt/goals/prod/.env  — DB_PASSWORD, NODE_ENV=production, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_EMAIL, BETTER_AUTH_SECRET, BETTER_AUTH_URL (+ optional ADMIN_USER_ID, TRUSTED_ORIGINS, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET)
# /opt/goals/staging/.env — DB_PASSWORD, NODE_ENV=staging, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_EMAIL, BETTER_AUTH_SECRET, BETTER_AUTH_URL (+ the same optional vars)

docker compose -p goals-staging --env-file /opt/goals/staging/.env \
  -f docker-compose.yml -f docker-compose.staging.yml up -d --build

docker compose -p goals-prod --env-file /opt/goals/prod/.env \
  -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Migrations run automatically on server startup. Seed is only needed once per environment:
```bash
docker compose -p goals-prod exec server node -e "require('./dist/seed')"
```

### GitHub Secrets Required

| Secret | Value |
|--------|-------|
| `HETZNER_HOST` | Server IP |
| `HETZNER_USER` | SSH username |
| `HETZNER_SSH_KEY` | Private key contents (ed25519) |

The account settings are set per GitHub **environment** (`staging` and `production`, Settings → Environments), and every deploy upserts them into `/opt/goals/<env>/.env` (a value that is empty or unset in GitHub leaves the server's existing line alone):

| Name | Kind | Notes |
|------|------|-------|
| `BETTER_AUTH_SECRET` | secret | Required. Different value per environment |
| `BETTER_AUTH_URL` | variable | Required. `https://goals.ayhamhuq.com` / `https://staging-goals.ayhamhuq.com` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | secrets | Optional (Google sign-in) |
| `TRUSTED_ORIGINS`, `ADMIN_USER_ID` | variables | Optional |
| `RESEND_API_KEY` | secret | Optional (forgot-password email, see [Email (optional)](#email-optional)) |
| `EMAIL_FROM` | variable | Optional, needed together with `RESEND_API_KEY` |

## API

Application endpoints are under `/api`; the server healthcheck is at `/health` on the backend origin. Full reference in [ARCHITECTURE.md](./ARCHITECTURE.md).

| Area | Key Endpoints |
|------|--------------|
| Health | `GET /health` on the server/backend origin; includes `sandbox: bool` and is used by Docker healthchecks |
| Users | `GET /api/users` (my group), `PATCH /api/users/:id/touch`, `PATCH /api/users/:id/preferences` (myself only) |
| Categories (goal types) | `GET/POST /api/categories`, `POST /api/categories/:id/units`; admins: `GET /api/categories/requests`, `POST /api/categories/:id/approve\|reject`, `POST /api/categories/units/:unitId/approve\|reject`, `PATCH /api/categories/:id` |
| Goals | `GET/POST /api/goals`, `PUT/DELETE /api/goals/:id`, `POST /api/goals/copy-from-previous` |
| Progress | `GET/POST /api/progress`, `PUT/DELETE /api/progress/:id` |
| Dashboard | `GET /api/dashboard/personal`, `GET /api/dashboard/group` |
| History | `GET /api/history`, `GET /api/history/:period_key` |
| Push | `GET /api/push/vapid-public-key`, `POST /api/push/subscribe`, `DELETE /api/push/unsubscribe` |
| Accounts | `ALL /api/auth/*` (Better Auth), `GET /api/me`, `GET /api/auth-config`, `POST /api/claims/:token` |
| Groups | `POST /api/groups`, `GET /api/groups/lookup/:code`, `POST/DELETE /api/groups/join`, `GET /api/groups/current`, `GET /api/groups/requests`, `POST /api/groups/requests/:id/approve\|reject`, `POST /api/groups/invite-code/regenerate`, `PATCH /api/groups/members/:id/role` |
| Manage group (group admins) | `GET /api/manage/summary`, `GET /api/manage/members`, `POST /api/manage/members/:id/claim-link|nudge`, `GET /api/manage/insights`, `GET/POST /api/manage/challenges…`, `GET/PATCH /api/manage/settings`, `GET/POST /api/manage/exports`, `GET /api/manage/exports/:id/download` |

Everything except the Accounts, Groups (per-route rules in ARCHITECTURE.md), `/health`, `/api/sandbox` and `GET /api/push/vapid-public-key` rows needs a session: **401** without one, **403** `no_profile` for a login without a profile. The acting user always comes from the session; `user_id` / `liker_user_id` / `group_id` in requests are ignored for writes, other people's data is readable only inside your own group, and anything outside it is a **404**. See [ARCHITECTURE.md](./ARCHITECTURE.md#access-rules).

## Key Design Decisions

- **Sessions are enforced**: the acting user comes from the Better Auth session on every route (`requireMember`), never from the request. Existing profiles get a login via one-time claim links. Groups are self-service: create one or join with an invite code, and an admin approves each request (see [docs/auth-plan.md](docs/auth-plan.md)).
- **No cached progress**: `current_value` is always `SUM(progress_entries.value)` — computed server-side.
- **Pacing computed server-side**: `dashboardService.ts` handles all frequency math so the client is purely presentational.
- **Migrations on startup**: Server calls `runMigrations()` before `listen()` — zero manual steps in production.
- **PWA push notifications**: `pushService.ts` sends Web Push via VAPID. Requires HTTPS (Caddy + custom DNS). Users subscribe per-device; subscriptions stored in `push_subscriptions` table.
- **Admin panel inside the app**: group admins get Manage group (insights, members, goal types, challenges, reminders, export) at `/members`, scoped to their group by their session. There is no separate admin site or PIN.

## Development Practices

- TDD — tests first, then implementation
- Feature branches only — never commit to main directly
- PRs require: Summary (what) + Motivation (why), `AyhamHuq` as reviewer, Codex review comment
- Docs updated alongside code changes

## Roadmap

- ~~**V2**: Custom domain + Caddy reverse proxy (HTTPS via Let's Encrypt)~~ ✅ Done — `goals.ayhamhuq.com` active in production
- ~~**V2**: PWA push notifications replacing Twilio SMS~~ ✅ Done — `web-push` + VAPID, service worker, `push_subscriptions` table
- **V3**: Authentication — 🚧 in progress: Better Auth foundation + profile claiming (PR 1), session enforcement on every route (PR 2), groups, invite codes and join requests (PR 3); email follows ([docs/auth-plan.md](docs/auth-plan.md)). A site-wide admin (across groups) is still to do
- **V3**: Comments, pacing suggestions
- **V4**: Category leaderboards, shared group goals
- **V5**: Charts, heatmaps, PWA offline support

See [PLAN.md](./PLAN.md) for full phase breakdown and [ARCHITECTURE.md](./ARCHITECTURE.md) for technical details.
