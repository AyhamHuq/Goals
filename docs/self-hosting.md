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

For an outside uptime probe, point it at `GET /api/health` on your public hostname. It needs no login, runs one trivial database query and answers `200 {"status":"ok"}`, or `503 {"status":"unavailable"}` if the database does not answer within 2 seconds, so a green check means the proxy, the server and the database all work. The metric names are listed under [Metrics](../ARCHITECTURE.md#metrics).

## Continuous deployment example

This repository's own CI (`.github/workflows/ci.yml`) is one way to automate the steps above. After the tests pass, a deploy job connects to the server over SSH, resets that environment's own checkout to the deployed ref (staging and production never share one), writes environment settings into the server's `.env` from GitHub **environment** secrets and variables (separate `staging` and `production` environments, each with its own `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`), and runs `docker compose up -d --build`. The SSH host, user and key are environment secrets too, the server path is the `DEPLOY_DIR` repository variable, and the production environment only accepts deployments from `main`. Deploys run one at a time, pull requests from forks never deploy, and nothing from a pull request is pasted into the remote script unchecked. You do not need any of this: running the commands above by hand, or from your own pipeline, is equivalent.
