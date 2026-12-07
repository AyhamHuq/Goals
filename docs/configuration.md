# Configuration

Everything is configured through environment variables, read by the server (`server/src/config.ts`). This page is the single reference for them. [`.env.example`](../.env.example) is a ready-to-copy starting point, and [docs/self-hosting.md](self-hosting.md) covers where they go in a deployment.

With Docker Compose, put them in a `.env` file next to `docker-compose.yml` (or pass `--env-file`). The compose file forwards the variables listed below to the server container.

## Reference

"Required" means the server will not start, or a feature will not work, without it in a deployed environment. A dash in the default column means unset.

### Core

| Name            | Required      | Default                                       | What it does                                                                                                                             |
| --------------- | ------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`      | No            | `production` (see note)                       | Runtime mode. `development` and `test` relax some checks and turn on one-tap "Try as…" sign-in; anything else is treated as a deployment |
| `DATABASE_URL`  | Local only    | `postgres://goals:goals@localhost:5432/goals` | PostgreSQL connection string. Docker Compose builds it for you from `DB_PASSWORD`                                                        |
| `DB_PASSWORD`   | Yes (Compose) | `goals`                                       | Password of the `goals` Postgres user created by the Compose `db` service. Change it for any real deployment                             |
| `PORT`          | No            | `3001`                                        | Port the Express server listens on. The client container proxies `/api` to it                                                            |
| `APP_TIMEZONE`  | No            | `TZ`, else `America/New_York`                 | The group's clock: "today" is counted, and reminders and challenge deadlines fire, in this IANA timezone. Also the fallback clock for members without a saved zone: notifications use each member's own zone (`users.timezone`) first |
| `TZ`            | No            | `America/New_York` (Compose)                  | Container timezone. Used as the fallback for `APP_TIMEZONE`                                                                              |
| `LOG_LEVEL`     | No            | `info` (`silent` when `NODE_ENV=test`)        | Minimum level the server logs: `trace`, `debug`, `info`, `warn`, `error`, `fatal` or `silent`, in any case (anything else logs at `info`, with a warning). Set `debug` to also see skipped migrations |
| `METRICS_PORT`  | No            | `9464`                                        | Port of the Prometheus `/metrics` server, separate from `PORT` and never published by Compose. `0` turns it off (under Compose an empty value means the default). See [Metrics](../ARCHITECTURE.md#metrics) |
| `APP_VERSION`   | No            | `unknown`                                     | Build identifier (a git sha or tag) shown as the `version` label of `goals_app_info`, so a dashboard can tell which build is running       |
| `ADMIN_USER_ID` | No            | -                                             | Profile id (UUID) to give `role = 'admin'` on startup. Normally unnecessary: whoever creates a group is its admin                        |
| `REPORTING_DB_PASSWORD` | No    | -                                             | Password of the read-only Postgres login `grafana_ro` that the monitoring stack's Product usage dashboard uses. Set, the server creates the login (or updates its password) on every start; it can read only the `reporting` views (see [Reporting schema](../ARCHITECTURE.md#reporting-schema-reporting-migration-016)). Unset, it is not created. Use the same value in `monitoring/.env`, and a long random one |
| `SEED_USERS`    | No            | `Alice,Bob,Charlie,Diana,Eve,Frank`           | Comma-separated display names created when the database is empty at startup. Only affects the seeded sample data                         |

> **`NODE_ENV` default.** An unset `NODE_ENV` is treated as `production`, so a deployment never silently runs with development relaxations. Local development sets it to `development` through `.env.example` and `./dev.sh`.

### Auth (Better Auth, Google OAuth)

Sign-in is built on [Better Auth](https://www.better-auth.com), self-hosted in the app's own Postgres. Email and password always work.

| Name                   | Required                          | Default                                | What it does                                                                                                                                                                                         |
| ---------------------- | --------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`   | Yes, outside development and test | -                                      | Signs sessions and cookies. The server refuses to start without it. Generate one with `openssl rand -base64 32` and use a different value per environment                                            |
| `BETTER_AUTH_URL`      | Yes, outside development and test | `http://localhost:5173` in development | Public origin of the app, with no trailing slash (for example `https://goals.example.com`). It is the OAuth callback host, the host in claim links and emailed links, and part of the CORS allowlist |
| `TRUSTED_ORIGINS`      | No                                | -                                      | Extra comma-separated origins allowed to call the API with credentials (also trusted by Better Auth). `BETTER_AUTH_URL` is always allowed, and `http://localhost:5173` in development                |
| `GOOGLE_CLIENT_ID`     | No                                | -                                      | Google OAuth client id. "Continue with Google" appears only when this and the secret are both set                                                                                                    |
| `GOOGLE_CLIENT_SECRET` | No                                | -                                      | Google OAuth client secret                                                                                                                                                                           |

### Email (Resend)

Email adds **Forgot password?** (a reset link valid for one hour) and a verification email on sign-up. It is off by default and nothing depends on it. Without it, "Forgot password?" tells people to ask their group admin for a new claim link, sign-in never requires a verified address, and the server only logs the recipient and subject of each email it would have sent.

| Name             | Required | Default | What it does                                                                                    |
| ---------------- | -------- | ------- | ----------------------------------------------------------------------------------------------- |
| `RESEND_API_KEY` | No       | -       | [Resend](https://resend.com) API key. Email is on only when this **and** `EMAIL_FROM` are set   |
| `EMAIL_FROM`     | No       | -       | Sender address on a domain verified in Resend, for example `Family Goals <noreply@example.com>` |
| `UNSUBSCRIBE_SECRET` | No   | `BETTER_AUTH_SECRET` | Signs the one-click unsubscribe link in every notification email (the weekly recap, planning and welcome-back emails). Leave it unset to reuse the auth secret. Changing it makes links in emails already sent stop working |

### Push notifications (VAPID)

Web Push powers daily reminders, nudges, cheers, challenge updates and join-request alerts. Without keys the server logs what it would have sent and nothing else breaks. Push also needs HTTPS in production (see [self-hosting](self-hosting.md#why-https-is-required)).

| Name                | Required | Default                    | What it does                                                                               |
| ------------------- | -------- | -------------------------- | ------------------------------------------------------------------------------------------ |
| `VAPID_PUBLIC_KEY`  | No       | -                          | Public VAPID key. The client fetches it from `GET /api/push/vapid-public-key` to subscribe |
| `VAPID_PRIVATE_KEY` | No       | -                          | Private VAPID key. Keep it secret. Set both keys or neither                                |
| `VAPID_EMAIL`       | No       | `mailto:admin@example.com` | Contact URI sent to push services, as `mailto:you@example.com`                             |

### Sandbox and quick sign-in

These turn on one-tap **Try as…** sign-in with throwaway `<name>@demo.local` accounts, and are for development and sandbox databases only. Quick sign-in is on only when `SANDBOX=true` or `NODE_ENV=development`; nothing else switches it on.

| Name            | Required | Default         | What it does                                                                                                                                                                                                       |
| --------------- | -------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SANDBOX`       | No       | -               | `true` for a sandbox stack (`docker-compose.sandbox.yml`, `./dev.sh`): enables `POST /api/sandbox/reset` (empties every data table, logins included, and re-seeds) and quick sign-in. The UI shows an amber banner |
| `DEMO_PASSWORD` | No       | `demo-password` | Shared password of the `<name>@demo.local` quick-sign-in accounts. Every visitor to a sandbox sees it, so never reuse a real password                                                                              |

### Monitoring stack (`monitoring/.env`)

Read by `monitoring/docker-compose.monitoring.yml`, not by the app: the file lives in `monitoring/` next to it (copy [`monitoring/.env.example`](../monitoring/.env.example)) and is git-ignored. Setup is under [Monitoring](self-hosting.md#monitoring). "Required" means Compose refuses to start without it.

| Name                      | Required | Default                           | What it does                                                                                                                                                                  |
| ------------------------- | -------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GRAFANA_ADMIN_PASSWORD`  | Yes      | -                                 | Password of the Grafana admin account. Grafana is reachable from the internet once your proxy forwards the ops hostname to it, so make it long and random                    |
| `GOALS_PUBLIC_URL`        | Yes      | -                                 | Public origin of the app (https, no trailing slash). The uptime probe fetches `/` and `/api/health` from the server itself through it                                        |
| `ALERT_EMAIL`             | Yes      | -                                 | Who gets alert emails (comma-separated for several)                                                                                                                           |
| `ALERT_EMAIL_FROM`        | No       | `alerts@localhost`                | From address of alert emails, an address only. Must be on a domain verified in Resend, or the relay rejects the mail                                                         |
| `RESEND_API_KEY`          | No       | -                                 | Password for the SMTP relay (Resend: an API key allowed to send). Unset, everything runs but alert emails are not delivered                                                   |
| `GRAFANA_ROOT_URL`        | No       | `http://localhost:3000`           | Grafana's public URL, for example `https://ops.example.com`. Used in links inside alert emails                                                                               |
| `GRAFANA_ADMIN_USER`      | No       | `admin`                           | Admin account name                                                                                                                                                            |
| `GRAFANA_COOKIE_SECURE`   | No       | `true`                            | Mark Grafana's cookies Secure. Set `false` only to try the stack over plain http                                                                                              |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_STARTTLS_POLICY` | No | `smtp.resend.com:587`, `resend`, `MandatoryStartTLS` | Use another SMTP relay. `RESEND_API_KEY` is then its password                                                              |
| `REPORTING_DB_PASSWORD`   | No       | -                                 | Password Grafana's Product usage datasource logs in with as `grafana_ro`. Must equal `REPORTING_DB_PASSWORD` in the app's `.env` (the server creates the login with it). Unset, Grafana still starts and the dashboard shows errors |
| `GOALS_PROD_DB`           | No       | `goals-prod-db-1`                 | Container name of the prod database on the prod network (`<project>-db-1`); the datasource connects to `<name>:5432`                                                          |
| `GOALS_PROD_NETWORK`      | No       | `goals-prod_goals-net`            | The prod stack's Compose network, which Alloy and Grafana join. Compose names it `<project>_goals-net`                                                                        |
| `GOALS_PROD_SERVER`       | No       | `goals-prod-server-1`             | Container name of the prod server on that network (`<project>-server-1`); Alloy scrapes `<name>:9464`                                                                         |
| `WEB_NETWORK`             | No       | `web`                             | The reverse-proxy network Grafana joins as `goals-grafana`                                                                                                                    |
| `GOALS_STAGING_NETWORK`, `GOALS_STAGING_SERVER` | No | `goals-staging_goals-net`, `goals-staging-server-1` | Same for staging; only used with `monitoring/docker-compose.staging-scrape.yml`                                                       |
| `COMPOSE_FILE`            | No       | -                                 | Set to `docker-compose.monitoring.yml:docker-compose.staging-scrape.yml` to include staging without a second `-f`                                                            |

### Local development and testing

| Name                    | Required | Default                                            | What it does                                                                                                                                                                                               |
| ----------------------- | -------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEST_DATABASE_URL`     | No       | `postgres://goals:goals@localhost:5432/goals_test` | Database the server's integration tests (`npm run test:integration`) run against. They truncate its tables, so the database name must end in `_test` or the tests refuse to run. `DATABASE_URL` is ignored |
| `VITE_API_PROXY_TARGET` | No       | `http://localhost:3001`                            | Where the Vite dev server proxies `/api` in development. `./dev.sh` sets it from `PORT`                                                                                                                    |

## Setup notes

### Google OAuth

Only needed for "Continue with Google".

1. In the [Google Cloud console](https://console.cloud.google.com/), create or pick a project.
2. **APIs & Services → OAuth consent screen**: choose _External_, fill in the app name and a contact email, and publish it ("In production") so people outside your test-user list can sign in. Only the default `openid`, `email` and `profile` scopes are used, which need no Google review.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type _Web application_.
4. Add an **Authorized redirect URI** of `<BETTER_AUTH_URL>/api/auth/callback/google`, for example `https://goals.example.com/api/auth/callback/google`. Add one per environment. For local development use `http://localhost:5173/api/auth/callback/google`. Authorized JavaScript origins are not needed.
5. Put the client id and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` and restart the server.

Google sign-in inside an iOS home-screen app redirects through Safari, so email and password is the dependable fallback there.

### Resend (email)

1. Create a free account at [resend.com](https://resend.com) and open **Domains → Add Domain**. Use a domain you control, for example `example.com` (a subdomain such as `mail.example.com` also works).
2. Resend shows DNS records (a DKIM `TXT`, plus an SPF `TXT` and `MX` for the `send` subdomain). Add each one at your DNS provider exactly as shown (if your provider offers a proxy, turn it off for these records), then click **Verify** in Resend. It can take a few minutes.
3. **API Keys → Create API Key** with _Sending access_, restricted to that domain. Copy it once.
4. Set `RESEND_API_KEY` to the key and `EMAIL_FROM` to an address on the verified domain, such as `Family Goals <noreply@example.com>`, then restart the server.

Emailed links are built from `BETTER_AUTH_URL`, so make sure it is set correctly in each environment.

### VAPID keys

Generate a key pair once per environment:

```bash
npx web-push generate-vapid-keys
```

Copy the output into `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, and set `VAPID_EMAIL` to `mailto:` plus a contact address you control. Keep the same keys for the life of a deployment: replacing them invalidates every existing device subscription, and people must re-enable notifications.
