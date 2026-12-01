# Real accounts, sign-in & group join requests

**Status:** implemented as one release in stacked PRs #42 → #44 → #48 → #46 → #47 (PR 1 → PR 2 → PR 3 → PR 4 → PR 5 below).

> **Update:** the PIN-gated admin site described in PR 4 below has since been folded into the app as **Manage group** (group admins, `/api/manage/*`, scoped by session; see ARCHITECTURE.md "Manage group"). `ADMIN_PIN`, `/api/admin/*` and the `admin-goals.*` hostname are gone, and the cross-subdomain cookie problem noted under PR 4 no longer applies. A site-wide admin across groups is a follow-up.

## Context

The app has **no user authentication** today. `UserSelectScreen` lists every user from
`GET /api/users` (unscoped, across all groups), and the chosen id sits in `localStorage`
(`client/src/context/UserContext.tsx`). Every route trusts the `user_id` / `group_id` /
`liker_user_id` the client sends (~130 references across 7 route files). "Read-only" for other people's goals
exists only in the UI (`GroupDashboard.tsx` → `readOnly={drawer.userId !== currentUserId}`).
Admin is a shared `ADMIN_PIN` (`server/src/middleware/adminAuth.ts`).

That works for one trusted family, but not for opening the app to other groups. Anyone with the URL can
see every group's members and edit or delete anyone's goals. The goal is real accounts that are free and
easy for users, using a real auth framework (so you learn one), with self-serve groups:
**the creator of a group is its admin**, others **request to join** and an admin approves.
**One group per person** for now. You stay admin of the existing family group, and remain the
super-admin through the existing admin dashboard.

## Difficulty: medium

The login itself is the easy part. Most of the effort goes into making every API route trust the
session instead of the request, and into moving your family's existing profiles over without losing history.

Already in place: `groups` table + `users.group_id`, with categories and challenges already
group-scoped. `cookie-parser` is installed. nginx serves the SPA and `/api` from the same origin, so cookies just work.
Web Push (`services/pushService.ts`) can notify admins about join requests. Route tests use
supertest + mocked `pool`.

Relative size: PR 1 medium · **PR 2 largest** (every route + its tests + client context) · PR 3 medium · PR 4 small · PR 5 small/optional.

## Framework choice: Better Auth

- Free, MIT, self-hosted. Runs inside the existing Express server and stores everything in the existing Postgres. No vendor or monthly cost. Free Google sign-in via a Google Cloud OAuth client.
- Users get **"Continue with Google"** (no password to remember) plus **email + password** as the fallback that always works, especially in the iOS home-screen PWA.
- It's a real, widely used TypeScript framework (sessions, OAuth, CSRF/origin checks, built-in rate limiting), so you learn the actual concepts rather than hand-rolled crypto.
- **Not** using its `organization` plugin: it would duplicate our `groups` table and the `group_id` FKs on categories and challenges, and it has no request-to-join. Our own small tables are simpler and teach more.
- **Identity vs profile:** Better Auth owns *identity* (`auth_user`, `auth_session`, `auth_account`, `auth_verification`, renamed via `modelName` to avoid Postgres' reserved `user` and confusion with `users`). Our `users` table stays the *profile and membership* (display name, avatar, group, role), linked by `users.auth_user_id`.

## Schema (new migrations in `server/src/db/migrations/`)

- `010_auth_tables.sql`: generated once with `npx @better-auth/cli generate` and committed, so `migrate.ts` stays the only owner of the schema (never run the CLI's `migrate` in prod).
- `011_accounts_and_groups.sql`:
  - `users`: add `auth_user_id TEXT UNIQUE REFERENCES auth_user(id) ON DELETE SET NULL`, `role VARCHAR(10) NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member'))`
  - `groups`: add `invite_code VARCHAR(12) UNIQUE`, `created_by UUID REFERENCES users(id)`; backfill invite codes for existing groups
  - `group_join_requests (id, group_id, auth_user_id, display_name, status pending|approved|rejected, created_at, decided_at, decided_by)` + partial unique index on `auth_user_id WHERE status='pending'`
  - `profile_claims (id, user_id, token_hash, expires_at, used_at)`: one-time links that attach a login to an existing profile
- A signed-up person has **no `users` row until** they create a group or get approved, so `users.group_id NOT NULL` stays true.
- An idempotent startup step sets `role='admin'` for `config.adminUserId` (`ADMIN_USER_ID` is already set in prod). That makes you admin of the family group.

## PR 1: Better Auth foundation + profile claiming (old picker keeps working)

Server:
- `server/src/auth/auth.ts`: `betterAuth({ database: pool, emailAndPassword, socialProviders.google, session.expiresIn ≈ 60d (PWA users rarely re-login), trustedOrigins, advanced.ipAddress headers })`
- `server/src/app.ts`: mount `app.all('/api/auth/*', toNodeHandler(auth))` **before** `express.json()`, which Better Auth requires
- `server/src/auth/currentMember.ts`: `getCurrentMember(req)` calls `auth.api.getSession({ headers: fromNodeHeaders(req.headers) })`, then loads the `users` row by `auth_user_id`. This is the single seam that tests mock.
- `GET /api/me` → `{ authUser, member | null, pendingRequest | null }`
- Claims: `POST /api/admin/claims { user_id }` (adminGuard) returns a one-time link; `POST /api/claims/:token` (signed in) sets `users.auth_user_id`
- `config.ts` / `.env.example` / compose: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` (per env), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `client/nginx.conf`: forward `X-Forwarded-For` / `X-Forwarded-Proto`, so rate limiting sees real IPs and secure cookies work behind Caddy
- Bump `node:20-alpine` → `node:22-alpine` in both Dockerfiles + CI (Node 20 is EOL, and 22 also handles ESM-only deps under the CommonJS server)

Client:
- `client/src/lib/authClient.ts`: `createAuthClient()` from `better-auth/react`
- `AuthScreen.tsx` (sign in / sign up, Google button), reusing `UserSelectScreen`'s gradient and logo styling
- `/claim/:token` route; admin dashboard "Users" page gets a **Copy claim link** button per profile

**Rollout:** deploy, then text each family member their claim link. They sign up or sign in with Google and their existing goals and history carry over. The picker still works meanwhile.

## PR 2: Enforce sessions on every route

> **As built** (differences from the plan below): `accessService` exports `userInMyGroup`, `goalInMyGroup`, `categoryInMyGroup` and `resolveReadableUserId` (booleans / ids, the routes send the 404) rather than `assertSameGroup`. `requireMember` is mounted per router in `app.ts`; `push.ts` applies it itself after its public `vapid-public-key` route. The demo, sandbox and local dev lost the picker, so they got **one-tap demo sign-in** that uses real auth: `config.quickLogin` (`DEMO_SEED` / `SANDBOX` / development only), `<name>@demo.local` Better Auth logins created idempotently by the seeds and at startup (`services/demoLoginService.ts`), `/api/auth-config` returning `demoAccounts` and the shared `demoPassword`, and a "Try as…" row on `AuthScreen`. CORS is an allowlist (`getAllowedOrigins()`). Extras beyond the plan: `GET /api/admin/groups`; goal `category_id` must belong to my group (400); `GET /api/users` omits `auth_user_id`; the first seeded profile is `admin`; the signed-in-without-profile state is a placeholder `NoProfileScreen` that PR 3 replaces; CI now also runs for stacked PRs (staging deploys only for PRs into `main`).

- `server/src/middleware/requireAuth.ts`: `requireMember` (401 no session, 403 no profile) and `requireGroupAdmin`, applied in `app.ts` to all `/api/*` except `/api/auth`, `/api/admin` (keeps PIN), `/api/sandbox`, `/api/push/vapid-public-key`
- Pattern for every route: **the acting user always comes from `req.member`**. Body/query `user_id`, `liker_user_id` and `group_id` stop being trusted (the param is ignored for writes). Reads of another person's data require the same group. Ownership is folded into the SQL (e.g. `UPDATE goals … WHERE id=$1 AND user_id=$2` → 404), which avoids extra queries.
  - `users.ts`: list scoped to my group. `touch` / `preferences` apply to me only.
  - `goals.ts`, `progress.ts`, `dailyCompletions.ts`: writes require me as owner. Reads require the same group.
  - `dashboard.ts`, `history.ts`: personal → target user in my group. Group → my `group_id` only.
  - `likes.ts`: the liker is me, and the goal must be in my group. `categories.ts`, `push.ts`: group / user taken from the session.
- Helper `server/src/services/accessService.ts` (`assertSameGroup`, `goalInMyGroup`) for read checks
- `app.ts` CORS: replace `origin: true` with an explicit allowlist (prod, staging, localhost)
- Admin breakage fix: `AdminChallenges.tsx` reads `group_id` from `/api/users`, which becomes session-scoped. Add `GET /api/admin/groups` and use it instead.
- Client: `UserContext.tsx` keeps its `useUserContext()` shape (`selectedUser`, `users`, `usersLoading`), so the 48 `selectedUser` uses in 9 files stay untouched. Internally it now reads `/api/me` and the group member list. `RequireUser` in `App.tsx` routes by auth state: no session → sign in, no profile → onboarding. `TopAppBar` gets **Sign out**. The avatar picker is removed, and an axios 401 interceptor goes in `api/client.ts`.
- Tests: new `server/src/test/auth.ts` helper (`mockMember(...)`, `mockSignedOut()`) via `jest.mock('../../auth/currentMember')`. Existing `mockQuery` sequences mostly stay as they are. Add 401 + cross-group 404 cases per route.

## PR 3: Groups, invite codes & join requests

> **As built** (differences from the plan below): migration `012_groups.sql` (the plan folded this into 011, but 011 shipped in PR 1 without it). `groups.invite_code` is `NOT NULL UNIQUE` with a SQL default (`generate_invite_code()`), so the seeds that insert a group without a code keep working; the app generates codes with `crypto.randomInt`. `group_join_requests` also has `cancelled` status and `linked_user_id`. **One group per person.** Whoever creates a group is its admin. Extras beyond the plan: approve can **link** the requester to an *unclaimed* profile of the admin's group (`link_user_id`), `DELETE /api/groups/join` (cancel), `GET /api/groups/current`, `PATCH /api/groups/members/:id/role` (last admin protected), `pendingRequest` on `/api/me`, a `requireSession` middleware for routes that need a login but no profile, and a `/members` page instead of an admin-only panel (everyone sees the list). Details: ARCHITECTURE.md "Groups, invites & join requests".

- `server/src/routes/groups.ts` + `services/groupService.ts`:
  - `POST /api/groups { name, display_name }`: creates the group plus my profile as `admin`, and seeds default categories (extract the list from `seedService.ts` into a shared `DEFAULT_CATEGORIES`, made generic for non-family groups)
  - `GET /api/groups/lookup/:code` → group name (for the join screen)
  - `POST /api/groups/join { code, display_name }` → pending request, plus `sendPushNotification` to each group admin
  - `GET /api/groups/requests`, `POST /api/groups/requests/:id/approve|reject` (requireGroupAdmin). Approve creates the `users` row with a palette avatar color.
  - `POST /api/groups/invite-code/regenerate` (requireGroupAdmin)
- Client: `OnboardingScreen` (Create a group / Join with code), `/join/:code` deep link (shareable invite link), `PendingApprovalScreen` (refetches `/api/me` on focus), and `MembersPanel` for admins (copy/share invite link, approve/reject, member list), reachable from the TopAppBar menu
- Deferred: leaving or removing members, transferring admin

## PR 4: Admin dashboard goes multi-group

- Group selector in `AdminLayout`. `adminAnalyticsService.ts` queries take an optional `group_id` (today they're global).
- Admin stays PIN-gated on `admin-goals.…`. Moving it to session roles would need cookies shared across subdomains, which would leak prod cookies to staging, so that's deferred.

## PR 5 (optional): Email via Resend free tier

- Forgot-password and email verification through Better Auth's `sendResetPassword` / `sendVerificationEmail` callbacks. Needs SPF/DKIM DNS records on ayhamhuq.com (Cloudflare).
- Until then: Google users never need a reset. If an email user forgets their password, re-issue a claim link and they attach a new login to the same profile.

## Docs (each PR)

ARCHITECTURE.md (schema, API, env vars, auth flow), PLAN.md (new phase row + remove "Authentication" from V2 list), README.md (setup: Google OAuth client, new env vars), per CLAUDE.md.

## Verification

- `cd server && npm test` + `npm run test:integration` (migrations incl. auth tables apply cleanly on a fresh DB). `cd client && npm test`, lint and typecheck in CI.
- Local (`./dev.sh`): sign up with email, sign in with Google, use a claim link → existing goals appear.
- Isolation checks with curl: no cookie → 401. User A's cookie against user B's goal id in another group → 404. A `user_id` in the body is ignored on POST /api/goals.
- Two browsers: A creates a group, B opens the `/join/:code` link, A gets a push notification and approves, and B lands on the dashboard.
- Staging (auto-deployed per PR): repeat the above on `staging-goals.ayhamhuq.com`, **including inside the iOS home-screen PWA** (Google OAuth redirects in standalone PWAs are the main UX risk, and email/password is the fallback).
- Prod cutover: deploy PR 1 → family claims profiles → deploy PR 2.
