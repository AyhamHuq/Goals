# Family Goal Tracker - Implementation Plan

## Context

Building a lightweight web app for a family of 5-7 people to set monthly goals, track daily progress, and view each other's progress for accountability. Deploying to Hetzner CX23 via Docker Compose.

## Stack

- **Frontend:** React (Vite) + TypeScript + Material UI, light-only "calm, pace-first" design (warm grey ground, ink text, Inter + Space Grotesk; tokens in `client/src/theme/tokens.ts`)
- **Backend:** Node.js + Express + TypeScript
- **Database:** PostgreSQL 16
- **Data fetching:** @tanstack/react-query
- **Validation:** zod (server-side)
- **Deployment:** Docker Compose (nginx + node + postgres)
- **Notifications:** Web Push via `web-push` + VAPID (PWA service worker, `push_subscriptions` table)
- **Production DNS:** `goals.ayhamhuq.com` (the old `admin-goals.` name is retired and only redirects to `/members`)

## Database Schema

```sql
-- Future-proofed with group_id even though MVP has one group
groups (id UUID PK, name, invite_code VARCHAR(12) UNIQUE, created_by FK users, created_at)
group_join_requests (id UUID PK, group_id FK, auth_user_id FK auth_user, display_name, status CHECK(pending|approved|rejected|cancelled), linked_user_id FK users, created_at, decided_at, decided_by FK users; one pending per login)
users (id UUID PK, group_id FK, display_name, avatar_color, sort_order, push_reminders_enabled, last_active_at, created_at)
push_subscriptions (id UUID PK, user_id FK, endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT, created_at)
categories (id UUID PK, group_id FK, name, icon (icon key), sort_order, goal_type CHECK(accumulation|measurement), status CHECK(pending|approved|rejected), proposed_by FK users, decided_by FK users, decided_at, decision_note VARCHAR(300); unique (group_id, lower(name)) where status <> 'rejected')
category_units (id UUID PK, category_id FK CASCADE, name, to_base NUMERIC NULL, is_main BOOL, sort_order, created_at, status / proposed_by / decided_by / decided_at / decision_note as on categories; unique (category_id, lower(name)) where status <> 'rejected', one main unit per category)
goals (id UUID PK, user_id FK, category_id FK, period_key CHAR(7), title, target_value NUMERIC, unit, frequency_type CHECK(total|daily|weekly), goal_type CHECK(accumulation|measurement), start_value NUMERIC, status CHECK(active|pending|rejected), is_archived BOOL, created_at, updated_at)
progress_entries (id UUID PK, goal_id FK CASCADE, value NUMERIC, logged_for DATE, note, logged_unit VARCHAR(50), logged_value NUMERIC, created_at, updated_at)
```

Key decisions:
- `period_key` as `'YYYY-MM'` string — simple to query/sort
- No `current_value` column on goals — always computed as `SUM(progress_entries.value)`
- `logged_for` allows backdating progress entries
- Goals editable anytime (trust-based system)

## Frequency Math (server-side)

```
total:    percentage = current / target * 100
daily:    total_target = target * days_in_month; expected = target * days_elapsed
weekly:   total_target = target * ceil(days_in_month/7); expected = target * weeks_elapsed
```

Both `percentage` and `on_track` (current >= expected) computed in `dashboardService.ts`.

## API Endpoints

| Area | Endpoints |
|------|-----------|
| Health | `GET /health` |
| Users | `GET /api/users` (my group), `PATCH /api/users/:id/touch` (myself) |
| Categories (goal types) | `GET /api/categories` (approved types with `goal_type`, approved `units`, `goals_this_month`), `POST /api/categories` (propose a type), `POST /api/categories/:id/units` (propose a unit); admin: `GET /api/categories/requests`, `POST /api/categories/:id/approve\|reject`, `POST /api/categories/units/:unitId/approve\|reject`, `PATCH /api/categories/:id` |
| Goals | `GET/POST /api/goals` (`category_id` required, the unit must belong to the type; goals carry `status`), `PUT/DELETE /api/goals/:id` (changing type or unit moves the goal to an approved pair), `POST /api/goals/copy-from-previous` (active goals with approved type and unit) |
| Progress | `GET/POST /api/progress` (409 `goal_not_active`, 400 for an unconvertible `logged_unit`), `PUT/DELETE /api/progress/:id` |
| Dashboard | `GET /api/dashboard/personal`, `GET /api/dashboard/group` |
| History | `GET /api/history`, `GET /api/history/:period_key` |
| Accounts | `ALL /api/auth/*` (Better Auth), `GET /api/me`, `GET /api/auth-config`, `POST /api/claims/:token` |
| Groups | `POST /api/groups`, `GET /api/groups/lookup/:code`, `POST/DELETE /api/groups/join`, `GET /api/groups/current`, `GET /api/groups/requests`, `POST /api/groups/requests/:id/approve\|reject`, `POST /api/groups/invite-code/regenerate`, `PATCH /api/groups/members/:id/role` |
| Manage group (group admins) | `GET /api/manage/summary`, `GET /api/manage/members`, `POST /api/manage/members/:id/claim-link|nudge`, `GET /api/manage/insights?range=`, `GET /api/manage/challenges/current|history`, `POST /api/manage/challenges`, `POST /api/manage/challenges/:id/leader|winner|cancel`, `GET/PATCH /api/manage/settings`, `GET/POST /api/manage/exports`, `GET /api/manage/exports/:id/download` |

All non-account endpoints require a signed-in member (401 / 403 `no_profile`); see ARCHITECTURE.md "Access rules".

## Frontend Components

```
App (ErrorBoundary, ToastProvider)
├── AuthScreen (sign in / create account / Google; "Try as…" demo row in demo, sandbox and dev) — at "/" when signed out
├── OnboardingScreen (signed in, no group yet: create a group or join with an invite code) — at "/"; PendingApprovalScreen once a join request is sent
├── JoinPage (/join/:code invite link, any auth state)
├── Layout (global GoalFormDialog, NotificationSettings, ProfileSheet)
│   ├── SideNav (desktop ≥ 900px: Today / Family / History, Manage group with the pending join-request + goal-type-request count, Reminders, user + Sign out)
│   ├── BottomTabs (phones: Today / Family / History; hidden on full-screen goal detail, Members and the goal type review)
│   └── MainContent
│       ├── PersonalDashboard = Today (/dashboard)
│       │   ├── WeekStrip (pick a day, previous/next week, closed-out dots)
│       │   ├── MonthSummaryCard (phone) / MonthSummaryTiles (desktop)
│       │   ├── GoalCard (pace bar with today's tick, delta copy, + Log → ProgressLogDialog; waiting variant: dashed amber, striped track, Log locked; not-approved variant: the admin's note, Move to a type / Delete goal)
│       │   ├── MoveSuggestionCard (phone) / MoveGoalPanel (desktop detail slot): move a not-approved goal to an approved type
│       │   ├── GoalDetail (?goal=<id>: full screen on phones, side panel on desktop; PaceChart, unit toggle, entries, cheers, edit/delete)
│       │   └── Close out <weekday> (daily completion, tap to undo)
│       ├── GroupDashboard = Family (/group: ChallengeCard, People / By goal type, read-only GoalDetail sheet)
│       ├── HistoryView (/history: month list + ArchivedMonthDetail with closed-out calendar and final results)
│       ├── MembersPage (/members: admins get Members | Goal types tabs; join requests, invite link, members list / table)
│       │   └── GoalTypesTab (waiting list + review panel + Approved types table with Edit; phone: lists linking to the review page)
│       └── GoalTypeReviewPage (/members/types/:kind/:id, phones: "Goal type requests · i of N", editor, Next request, Don't approve / Approve)
```

Phone-first with a real desktop layout: below MUI `md` (900px) a centred column (max 560px) with bottom tabs; from `md` up a sidebar. `BottomSheet` is a bottom drawer on phones and a dialog on desktop. Light-only (dark mode was dropped with the redesign).

## Project Structure

```
Goals/
├── docker-compose.yml              # 3 services with healthchecks, env-var config, restart policies
├── docker-compose.prod.yml         # Production web-network alias
├── docker-compose.staging.yml      # Staging DB/env + web-network alias
├── docker-compose.sandbox.yml      # Override: points server at goals_sandbox DB + sets SANDBOX=true
├── .env.example                    # All required + optional vars (DB_PASSWORD, VAPID_*, BETTER_AUTH_*, GOOGLE_*)
├── dev.sh                          # Local development setup script (start|sandbox|stop|reset|...)
├── client/                     (Vite + React + MUI)
│   ├── src/
│   │   ├── api/                (axios client functions per resource)
│   │   ├── hooks/              (react-query hooks for all data + mutations)
│   │   ├── context/            (UserContext, PeriodContext)
│   │   ├── lib/                (authClient — Better Auth client)
│   │   ├── components/
│   │   │   ├── shell/          (SideNav, BottomTabs, ProfileSheet, icons, useShell / useIsDesktop)
│   │   │   ├── dashboard/      (PersonalDashboard, GroupDashboard, GoalCard, WeekStrip, MonthSummary, ChallengeCard)
│   │   │   ├── goals/          (GoalFormDialog, GoalDetailsFields, ProposeTypeForm, GoalTypeEditor, UnitRateRow, MoveGoal, DeleteGoalDialog, typeDraft / goalFormState helpers)
│   │   │   ├── goalTypes/      (GoalTypesTab, GoalTypeReviewPage, RequestReviewBody, useRequestReview, requests helpers)
│   │   │   ├── progress/       (GoalDetail, ProgressLogDialog, QuickLogButton)
│   │   │   ├── history/        (HistoryView, ArchivedMonthDetail)
│   │   │   ├── shared/         (BottomSheet, PaceChart, Celebration, ui: PaceBar, SegmentedControl, InitialAvatar, Pill, Figure)
│   │   │   ├── auth/           (AuthShell, AuthScreen, DemoAccountPicker, ClaimPage, ForgotPasswordScreen, ResetPasswordPage)
│   │   │   ├── groups/         (OnboardingScreen, PendingApprovalScreen, JoinPage + invite landing)
│   │   │   ├── manage/         (the admin panel: ManagePage, ManageHub, ManageTabs, sections.ts; insights/, people/, types/, challenges/, reminders/, export/; HourChoice, MembersReadOnly)
│   │   │   ├── ErrorBoundary.tsx
│   │   │   └── Toast.tsx       (global snackbar system)
│   │   ├── utils/              (pace.ts: pace status/tick/delta/projection/presets; week.ts; frequency labels; date helpers)
│   │   ├── types/              (shared TypeScript interfaces)
│   │   └── theme/              (tokens.ts design tokens, createTheme.ts light-only MUI theme)
│   ├── Dockerfile              (multi-stage: Node build → nginx serve)
│   └── nginx.conf              (static files + /api/* proxy to server)
├── server/                     (Express + pg)
│   ├── src/
│   │   ├── auth/               (auth.ts — Better Auth instance, currentMember.ts — session → profile seam)
│   │   ├── middleware/         (requireAuth.ts — requireMember / requireGroupAdmin / requireSession)
│   │   ├── db/
│   │   │   ├── pool.ts         (pg.Pool from DATABASE_URL)
│   │   │   ├── migrate.ts      (runs on startup; idempotent via schema_migrations table)
│   │   │   └── migrations/     (001_initial.sql — full schema; 010/011 add auth tables, profile claims; 012 groups invite codes + join requests; 013 goal types: `category_units`, `categories.goal_type`; 014 goal type approval: `status` / `proposed_by` / `decided_*` on categories and category_units, `goals.status`; 015 manage group: reminder defaults on `groups`, who set a challenge leader (+ `challenge_leader_changes`), `notification_log.sent_by`, `group_exports`)
│   │   ├── routes/             (users, categories, goals, progress, dashboard, history, me, claims, groups, manage/ — members, insights, challenges, settings, exports)
│   │   ├── services/
│   │   │   ├── dashboardService.ts   (aggregation + frequency math)
│   │   │   ├── frequencyCalc.ts      (pure function; 56 tests)
│   │   │   └── pushService.ts        (Web Push via web-push + VAPID)
│   │   └── middleware/         (errorHandler, validate)
│   ├── seed.ts                 (1 group, 6 users, 8 categories)
│   └── Dockerfile              (multi-stage; copies migrations SQL into dist/)
└── db/
    ├── init.sql                (placeholder — schema managed by migrate.ts)
    └── init-sandbox.sql        (creates goals_sandbox DB on first Postgres init)
```

## Implementation Status

| Phase | Description | Status |
|-------|-------------|--------|
| 1 | Scaffolding + Database | ✅ Done |
| 2 | Backend API (all routes + 56 tests) | ✅ Done |
| 3 | Frontend Shell + User Selection | ✅ Done |
| 4 | Personal Dashboard | ✅ Done |
| 5 | Group Dashboard | ✅ Done |
| 6 | History + Monthly Flow | ✅ Done |
| 7 | Docker + Deployment config | ✅ Done |
| 8 | Polish (loading/empty/error states, UI) | ✅ Done |
| 9 | Sandbox mode (isolated goals_sandbox DB) | ✅ Done |
| 10 | Unit system overhaul — multi-unit logging, conversion constants, Professional Learning category | ✅ Done |
| 11 | PWA push notifications — replaced Twilio SMS with Web Push (VAPID, service worker, push_subscriptions, custom DNS + Caddy HTTPS) | ✅ Done |
| 12 | Admin dashboard — hostname-gated admin UI and `/api/admin/*` analytics protected by `ADMIN_PIN`. **Retired in phase 15**: replaced by Manage group inside the app | ✅ Done, then retired |
| 13 | Accounts — PR 1: Better Auth + profile claiming (identity tables, `/api/me`, claim links, `/claim/:token`). PR 2: sessions enforced on every route (`requireMember`, group-scoped reads, ownership in SQL, CORS allowlist, `GET /api/admin/groups`), avatar picker replaced by sign-in with one-tap demo accounts, Sign out. PR 3: groups, invite codes and join requests (`/api/groups`, onboarding to create or join a group, `/join/:code` links, waiting-for-approval screen, Members page with approve / approve-and-link / reject, promote and demote). PRs 4-5 in [docs/auth-plan.md](docs/auth-plan.md) | ✅ Done |
| 13 (PR 4) | Accounts — PR 4: multi-group admin dashboard. Optional `group_id` on every `/api/admin/*` analytics endpoint, richer `GET /api/admin/groups` (claimed and pending-request counts), group selector in `?group=` + localStorage, Groups page, per-group Challenges, Group column on Users | ✅ Done |
| 13 (PR 5) | Optional email via Resend — forgot-password (`ForgotPasswordScreen`, `/reset-password`) and verification email on sign-up; `emailService`, `RESEND_API_KEY` / `EMAIL_FROM`, `passwordReset` flag in `GET /api/auth-config`. Off by default: without it "Forgot password?" points to a new claim link | ✅ Done |
| 14 | Goal types in the database (PR A of 3: migration 013 `category_units` + `categories.goal_type`, units and rates served by `GET /api/categories` and the dashboard, client unit helpers read `category.units`; legacy hardcoded equivalencies retired). PR B: propose / approve goal types and units (server: migration 014 approval columns and `goals.status`, `goalTypeService`, the categories propose / admin-inbox / approve / reject / edit routes, pending and rejected goals, `goal_not_active` and `logged_unit` checks, active-only group dashboard and history, push to admins and proposers; see ARCHITECTURE.md "Goal types & approval"). PR C: the client screens | 🚧 In progress |
| 15 | Manage group: the admin panel inside the app, replacing the separate PIN-gated admin site. Group admins get Insights, Members (with claim links and sign-in methods), Goal types, Challenges (manual leader, shown to members with who picked), Reminders and Export under `/members`, via `/api/manage/*` scoped to their own group (migration 015). Nudge a quiet member (once a day). Reminders move to one daily push at each member's own hour, with group defaults and an optional 9 PM close-out nudge. The `/api/admin/*` endpoints, `ADMIN_PIN`, `cookie-parser`, recharts and the admin screens are removed; the old admin hostnames redirect to `/members`. See ARCHITECTURE.md "Manage group" | ✅ Done |

## Verification

1. `./dev.sh` — starts DB, runs migrations + seed, launches dev servers
   `./dev.sh sandbox` — same but against `goals_sandbox`; amber banner shows in UI
2. `docker compose up --build` — all 3 services start healthy (check `/health`)
3. Select a user → lands on personal dashboard with greeting
4. Create a goal (each frequency type) → appears with correct pacing
5. Log progress → bar updates, % recalculates, toast confirms
6. Switch to group view → all users' summaries visible
7. Navigate to past month → read-only, shows final stats
8. New month → empty state, "copy from last month" works
9. Mobile viewport → bottom nav, full-width cards, fullScreen dialogs

## Critical Files

- `server/src/db/migrations/001_initial.sql` — schema, everything depends on this
- `server/src/db/migrate.ts` — runs on every server start; idempotent
- `server/src/services/dashboardService.ts` — core business logic
- `server/src/services/frequencyCalc.ts` — frequency math (56 unit tests)
- `client/src/components/dashboard/PersonalDashboard.tsx` — primary user view
- `client/src/components/manage/` — Manage group, the admin panel for group admins (`/members`)
- `client/src/theme/tokens.ts` + `client/src/theme/createTheme.ts` — visual identity for the whole app
- `client/src/utils/pace.ts` — how far ahead/behind each goal is (tick, status colour, copy, projection)
- `docker-compose.yml` — deployment orchestration
- Portfolio repo `Caddyfile` — production/staging DNS routing through the shared Docker `web` network

---

## Future Enhancements (V2+)

- ~~Authentication (OAuth/email+password)~~ ✅ Implemented — Better Auth (email/password + Google), groups with invite codes and join requests, multi-group admin, optional reset email; see [docs/auth-plan.md](docs/auth-plan.md)
- ~~Twilio SMS notifications~~ ✅ Replaced by PWA Web Push — `pushService.ts`, `reminderService.ts`, node-cron scheduler, `push_subscriptions` table
- ~~Streak tracking~~ ✅ Implemented — `streakService.ts`, driven by `daily_completions` table; retroactive repair supported
- ~~Day-focused navigation~~ ✅ Implemented — week strip on Today (previous/next week) replaces the month picker; dashboard filtered by selected day; "Close out <weekday>" button
- ~~Pacing suggestions / charts~~ ✅ Redesign — pace tick on every goal, on pace / close / behind status, goal detail chart with a "finishes around" projection
- A site-wide admin across groups (the old analytics queries in `adminAnalyticsService.ts` are kept for it; `ADMIN_USER_ID` is the intended identity)
- Social features (comments, likes, encouragement feed)
- Pacing suggestions
- Category leaderboards, shared group goals
- Calendar view, charts, GitHub-style heatmaps
- PWA offline support (push notifications already implemented)
- Code-split MUI bundle (currently ~581 kB, addressable with lazy imports)
