# Self-hosting

This guide runs Family Goal Tracker on a single Linux server with Docker Compose, behind any reverse proxy that terminates TLS. For local development use [docs/development.md](development.md) instead, and see [docs/configuration.md](configuration.md) for every environment variable.

## What runs

Docker Compose starts three containers:

```
 browser ──HTTPS──▶ your reverse proxy ──HTTP──▶ client (nginx :80) ──▶ server (Express :3001) ──▶ db (Postgres 16)
```

| Service  | What it does                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `client` | nginx. Serves the built React app (a PWA) and proxies `/api/*` to the server, so the browser sees one origin and session cookies are first-party |
| `server` | Express API. Runs database migrations on startup, seeds an empty database, and runs the hourly reminder job                                      |
| `db`     | PostgreSQL 16 with a named volume. Not published to the host                                                                                     |

Startup order is enforced with healthchecks: `db` healthy, then `server` healthy, then `client`. All three restart automatically (`restart: unless-stopped`).

You need a server with Docker and the Compose plugin, a domain name pointing at it, and a reverse proxy (Caddy, Traefik, nginx, a cloud load balancer, or anything else that can terminate TLS and forward HTTP).

## Why HTTPS is required

The app should only ever be served over HTTPS in production:

- **Secure cookies.** Better Auth marks session cookies `Secure` when the request arrived over HTTPS. The `client` container forwards the proxy's `X-Forwarded-Proto` header, so your proxy must set it.
- **Push notifications.** The Web Push API and the service worker only work in a secure context.
- **OAuth.** Google sign-in only accepts HTTPS redirect URIs (apart from `localhost`).

## Set up

### 1. Get the code and create the environment file

```bash
git clone https://github.com/AyhamHuq/Goals.git
cd Goals
cp .env.example .env
```

Edit `.env`. These are the variables a production deployment needs (details in [docs/configuration.md](configuration.md)):

| Variable                                               | Notes                                                                              |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `NODE_ENV`                                             | `production` (also the default when unset)                                         |
| `DB_PASSWORD`                                          | A strong, unique database password                                                 |
| `BETTER_AUTH_SECRET`                                   | `openssl rand -base64 32`                                                          |
| `BETTER_AUTH_URL`                                      | Your public origin with no trailing slash, for example `https://goals.example.com` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_EMAIL` | For push notifications. Generate with `npx web-push generate-vapid-keys`           |

Optional: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for Google sign-in, `RESEND_API_KEY` and `EMAIL_FROM` for password-reset email, `TRUSTED_ORIGINS`, `APP_TIMEZONE`. `.env.example` is set up for local development, so change `NODE_ENV=development` to `production` (or delete the line) rather than shipping it. The server refuses to start outside development without `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`.

### 2. Connect the reverse proxy

The base `docker-compose.yml` keeps all three containers on a private network and publishes nothing. A deployment override attaches the `client` container to an external Docker network named `web`, which your proxy also joins, so the proxy can reach the container without publishing ports on the host. Create that network once:

```bash
docker network create web
```

[`docker-compose.prod.yml`](../docker-compose.prod.yml) is that override. It gives the client a unique network alias, so several stacks can share one `web` network without their names colliding:

```yaml
services:
  client:
    networks:
      goals-net: {}
      web:
        aliases:
          - goals-prod-client

networks:
  web:
    external: true
```

The proxy then forwards `goals.example.com` to `http://goals-prod-client:80`. If you would rather not use a shared network, add a `ports: ["127.0.0.1:8080:80"]` mapping to `client` in your own override and forward to `http://127.0.0.1:8080`.

Whatever proxy you use, it must:

1. terminate TLS for your domain;
2. forward `/` (all paths, including `/api/`) to the `client` container;
3. send `X-Forwarded-For` and `X-Forwarded-Proto`, which most proxies do by default;
4. pass through the response headers the `client` container sets (Content-Security-Policy, HSTS, `X-Frame-Options` and the rest, see `client/security-headers.conf`) rather than stripping or overriding them.

The containers are hardened on their own: the server runs as the unprivileged `node` user, the API rate-limits sign-in and other guessable routes, and 5xx errors never expose internal messages. See [ARCHITECTURE.md](../ARCHITECTURE.md) for details.

### 3. Start the stack

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

On the first start, the server applies the database migrations and, if the database has no users yet, seeds one group named "Our Family" whose members come from `SEED_USERS` (comma-separated names, the first becomes the admin) with a set of starter goal types. The seeded profiles have no logins (outside the sandbox and local development), so nobody can sign in as them on a fresh deployment. The seed exists for development, and for databases that already hold data. For a new deployment, ignore the seeded group: open your domain, create an account and choose **Create a group** to start your own as its admin. Invite people from **Manage group** with an invite link. A one-time claim link attaches a login to an existing profile that nobody has signed in to yet, which is how an existing database's members move onto accounts.

## Migrations

Migrations are plain numbered SQL files in `server/src/db/migrations/`. The server runs `runMigrations()` before it starts listening (see `server/src/index.ts`), inside one transaction per file, and records each applied file in `schema_migrations`, so deploying a new version needs no manual migration step. If a migration fails, the server exits with the error and the container restarts until it is fixed. Back up before upgrading anyway.

## Sandbox stack

An optional override gives you a scratch environment with one-tap **Try as…** sign-in using throwaway accounts:

| File                         | Purpose                                                                                                                                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker-compose.sandbox.yml` | A scratch database (`goals_sandbox`, `SANDBOX=true`) with `POST /api/sandbox/reset` to wipe and re-seed it. This is what [docs/development.md](development.md) uses locally |

Use it only for data you are happy to lose, and never turn it on for a stack that holds real people's data. Like any other deployment, it needs `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`.

## Backups

All state lives in the Postgres volume. Dump it with `pg_dump` from the `db` container:

```bash
docker compose exec -T db pg_dump -U goals -d goals --clean --if-exists > goals-$(date +%F).sql
```

Restore into an empty database:

```bash
docker compose exec -T db psql -U goals -d goals < goals-2026-01-01.sql
```

Run the dump from cron or a systemd timer and copy the files off the server. If you deploy with extra `-p <project>` or `-f` flags, repeat them in these commands. A volume snapshot from your hosting provider is a good second layer.

## Updating

```bash
git pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build --remove-orphans
```

The server restarts, applies any new migrations and starts serving again. Check progress with `docker compose logs -f server`, and `docker compose ps` shows container health.

## Logs

The server and the client container's nginx each write one JSON object per line to stdout, and Docker keeps the last 50 MB of each service (5 rotated files of 10 MB, set once in `docker-compose.yml`), so logs cannot fill the disk. Filter them with [jq](https://jqlang.org); `--no-log-prefix` drops the `server-1 |` prefix so each line is valid JSON:

```bash
# Errors and warnings from the server
docker compose logs --no-log-prefix server | jq -c 'select(.level == "error" or .level == "warn")'

# Everything for one request (a 500 response carries its id as `requestId`, also the X-Request-Id header)
docker compose logs --no-log-prefix server | jq -c 'select(.reqId == "<request id>")'

# Slow requests (over one second)
docker compose logs --no-log-prefix server | jq -c 'select(.msg == "request completed" and .durationMs > 1000)'
```

Add the same `-f` and `--since 1h` flags as with any `docker compose logs`. Each line carries the member's UUID, never a name or email, and the same request id appears in nginx's log (`request_id`), the server's (`reqId`) and the `requestId` of a 500 response. `LOG_LEVEL` sets the verbosity (see [configuration](configuration.md)). Put `-f docker-compose.yml -f docker-compose.prod.yml` (or your own `-p`) on these commands as for the others above.

## Metrics and uptime checks

The server exposes Prometheus metrics (request latency, database pool, cron runs, push and email outcomes) on port 9464 (`METRICS_PORT`). That port is not published and nginx does not proxy it, so it is reachable only from other containers on the Compose network (a Prometheus container joins the same network and scrapes `server:9464`). To look at it by hand:

```bash
docker compose exec server wget -qO- localhost:9464/metrics | head
```

For an outside uptime probe, point it at `GET /api/health` on your public hostname. It needs no login, runs one trivial database query and answers `200 {"status":"ok"}`, or `503 {"status":"unavailable"}` if the database does not answer within 2 seconds, so a green check means the proxy, the server and the database all work. The metric names are listed under [Metrics](../ARCHITECTURE.md#metrics). The optional [Monitoring](#monitoring) stack below scrapes them, probes that URL and reads the logs, so you do not have to wire a Prometheus up yourself.

## Monitoring

An optional, separate Compose project in [`monitoring/`](../monitoring) turns the logs and metrics above into dashboards and email alerts, all on your own server (nothing is sent to a hosted service). It is not needed to run the app, and the app's deploys never touch it.

```
 prod and staging server ── JSON logs (Docker) ──┐
 prod server :9464/metrics ──── scrape ──────────┤
 host and containers (node_exporter, cAdvisor) ──┼─▶ Alloy ─▶ Loki ───────┐
 the public URL (blackbox probe) ────────────────┘      └───▶ Prometheus ─┴─▶ Grafana ◀── your proxy (ops.example.com)
                                                                              └──▶ alert email (Resend SMTP)
```

| Service      | What it does                                                                                               | Memory limit |
| ------------ | ---------------------------------------------------------------------------------------------------------- | ------------ |
| `alloy`      | The one collector: reads container logs through the Docker socket, scrapes the server, host and containers, probes the public URL | 384 MB |
| `prometheus` | Stores metrics for 30 days (capped at 5 GB). Alloy pushes to it; it scrapes nothing itself                 | 512 MB       |
| `loki`       | Stores logs for 30 days on the local filesystem                                                            | 384 MB       |
| `grafana`    | Five dashboards (Service, Logs, Client errors, Host & containers, Product usage) and nine alert rules, provisioned from files | 384 MB   |

**Cost.** Measured right after start on a 4 GB Hetzner host with prod and staging running: about 195 MB Grafana, 205 MB Alloy, 100 MB Loki and 85 MB Prometheus, roughly 590 MB together (Docker Desktop with a quiet app showed about 355 MB). Prometheus and Loki grow as data accumulates (keep the limits above as the ceiling: 1.6 GB in total), so check `free -m` and `docker stats --no-stream` on the box first. Disk is bounded by retention: at most 5 GB of metrics, plus logs that Docker already caps at 50 MB per service.

### Set it up

1. **Start the app stacks once.** The monitoring project joins the prod stack's existing network by name, so `docker compose -p goals-prod -f docker-compose.yml -f docker-compose.prod.yml up -d` must have run (Compose names the network `goals-prod_goals-net` and the server container `goals-prod-server-1`). Nothing in the app's compose files changes. The `web` network must exist too (see [Connect the reverse proxy](#2-connect-the-reverse-proxy)).
2. **Create its environment file.** From the checkout the app deploys from:

   ```bash
   cp monitoring/.env.example monitoring/.env
   ```

   Set `GRAFANA_ADMIN_PASSWORD`, `GOALS_PUBLIC_URL` (your public https origin), `GRAFANA_ROOT_URL` (for example `https://ops.example.com`), `ALERT_EMAIL`, `ALERT_EMAIL_FROM` and `RESEND_API_KEY`. See [configuration](configuration.md#monitoring-stack-monitoringenv) for each. The deploy's `git reset --hard` leaves this file alone (it is untracked and git-ignored), so a deploy never overwrites it.
3. **Point a hostname at Grafana.** Add a DNS record for `ops.example.com`, and have your proxy forward it to `goals-grafana:3000` on the `web` network (Grafana joins it with that alias). With Caddy:

   ```
   ops.example.com {
       reverse_proxy goals-grafana:3000
   }
   ```

   Grafana publishes no port on the host and has its own login (sign-up and anonymous access are off).
4. **Start it.**

   ```bash
   docker compose -f monitoring/docker-compose.monitoring.yml up -d
   ```

   Then sign in at `GRAFANA_ROOT_URL` as `admin` (or `GRAFANA_ADMIN_USER`) and open the **Goals** folder. The datasources, dashboards, alert rules, contact point and notification policy are provisioned from `monitoring/grafana/provisioning/`, so there is nothing to click through. Use **Alerting > Contact points > Goals email > Test** to confirm the email arrives.

**Product usage (optional).** The **Product usage** dashboard shows how the app is used across all groups (members, activity, sign-ups, goals, notifications sent and opened), which Manage group > Insights cannot show because it is per group. It reads the prod database through a read-only login, `grafana_ro`, that can see only the `reporting` views: ids, timestamps and flags, never names, emails, sessions or goal values (see [Reporting schema](../ARCHITECTURE.md#reporting-schema-reporting-migration-016)). To turn it on:

1. Generate a password (`openssl rand -base64 24`) and put the same value in the app's `.env` and in `monitoring/.env` as `REPORTING_DB_PASSWORD`.
2. Redeploy the app (or `docker compose -p goals-prod -f docker-compose.yml -f docker-compose.prod.yml up -d server`): on start the server creates the login and logs `reporting role ready`.
3. Recreate Grafana so it reads the password: `docker compose -f monitoring/docker-compose.monitoring.yml up -d grafana`. Check **Connections > Data sources > Goals database > Test**.

With the password unset the rest of the stack works and the dashboard shows errors. To rotate the password, change it in both files, redeploy the app and recreate Grafana. Turning it off means clearing the variable; the role stays in Postgres (drop it yourself with `DROP OWNED BY grafana_ro; DROP ROLE grafana_ro;` if you want it gone).

**Staging.** To also scrape the staging server (shown with `env = staging` on the dashboards; staging never alerts), start the staging stack once and add the second file, or put `COMPOSE_FILE=docker-compose.monitoring.yml:docker-compose.staging-scrape.yml` in `monitoring/.env`:

```bash
docker compose -f monitoring/docker-compose.monitoring.yml -f monitoring/docker-compose.staging-scrape.yml up -d
```

It is a separate file because Compose will not start a service that joins an external network that does not exist yet. Staging's logs are collected either way: Alloy reads the logs of every container whose Compose project starts with `goals-`.

**If your stacks are named differently** (another `-p`, another container name), set `GOALS_PROD_NETWORK`, `GOALS_PROD_SERVER` and the staging equivalents in `monitoring/.env`.

### What to know

- **The Docker socket.** Alloy mounts `/var/run/docker.sock` read-only to discover containers and read their logs. Read-only here only means Alloy cannot replace the file: the Docker API behind it can still start containers and read their environment, which is effectively root on the host. Alloy also runs `privileged` with the host's PID and cgroup namespaces (cAdvisor and node_exporter need them). Treat it as trusted, pinned code: its image version is fixed in the compose file, and it listens on no published port. Grafana, Prometheus and Loki have no such access.
- **Privacy.** Logs and metrics follow the [privacy rules](../ARCHITECTURE.md#privacy-rules): member UUIDs only, no bodies or emails. Anyone who can sign in to Grafana can read all of it, so keep the admin password strong and do not create accounts you do not need.
- **Retention.** Prometheus keeps 30 days or 5 GB, Loki keeps 30 days (`monitoring/loki/config.yaml`); older data is deleted automatically. Both are disposable: losing the volumes loses history, not configuration. The Grafana volume holds only users and preferences.
- **Changing things.** Dashboards, rules and datasources are files in `monitoring/`: edit, commit and `git pull` on the server. Dashboards reload within a minute; rules, datasources and the contact point need `docker compose -f monitoring/docker-compose.monitoring.yml restart grafana`; Alloy, Loki and Prometheus config need a restart of that service.
- **Upgrading.** Image versions are pinned in `monitoring/docker-compose.monitoring.yml`. Change a tag, then `docker compose -f monitoring/docker-compose.monitoring.yml up -d`. Read the release notes first for Grafana and Loki majors.
- **Turning it off.** `docker compose -f monitoring/docker-compose.monitoring.yml down` stops it (`down -v` also deletes the data). The app is unaffected either way.

## Continuous deployment example

This repository's own CI (`.github/workflows/ci.yml`) is one way to automate the steps above. After the tests pass, a deploy job connects to the server over SSH, resets that environment's own checkout to the deployed ref (staging and production never share one), writes environment settings into the server's `.env` from GitHub **environment** secrets and variables (separate `staging` and `production` environments, each with its own `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`), and runs `docker compose up -d --build`. The SSH host, user and key are environment secrets too, the server path is the `DEPLOY_DIR` repository variable, and the production environment only accepts deployments from `main`. Deploys run one at a time, pull requests from forks never deploy, and nothing from a pull request is pasted into the remote script unchecked. You do not need any of this: running the commands above by hand, or from your own pipeline, is equivalent.
