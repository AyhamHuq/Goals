# Local development

How to run Family Goal Tracker on your own machine, run its tests, and reset your local data.
Everything here is checked automatically by the `Dev setup` GitHub workflow
(`.github/workflows/dev-setup.yml`), so if a step stops working that workflow should fail.

## Prerequisites

Install and check these **before** running `./dev.sh`. You do not need to install PostgreSQL: it
runs in Docker.

- [ ] **Node.js 22.9 or newer.** `.nvmrc` pins 22. The server's npm scripts rely on
      `node --env-file-if-exists`, which needs 22.9+.
- [ ] **Docker with Compose v2, and the Docker daemon running.** Only the PostgreSQL container is
      used for development.
- [ ] **A bash shell.** `dev.sh` is a bash script.
- [ ] **Git.** `.gitattributes` keeps `dev.sh` on LF line endings so it runs on Windows checkouts.
- [ ] **Free ports:** 5432 (PostgreSQL; stop any local Postgres or other container using it), 3001
      (API) and 5173 (web client).

**After installing anything, open a new terminal.** Terminals that were already open do not see the
updated PATH, which is the usual cause of `docker: command not found` or `node: command not found`
right after an install. (`dev.sh` works around the Docker case for you, but not Node.)

### Windows

- **Node:** run the installer from <https://nodejs.org/>, or `winget install OpenJS.NodeJS.22`.
  Alternatively use [nvm-windows](https://github.com/coreybutler/nvm-windows) or `fnm`.
- **Docker:** install [Docker Desktop](https://docs.docker.com/get-docker/). It needs WSL 2, which
  the installer sets up; you may be asked to reboot. Start Docker Desktop and wait until it says
  the engine is running. Docker Desktop adds itself to your PATH
  (`%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin`, or `C:\Program Files\Docker\Docker\resources\bin`
  for a machine-wide install), but only terminals opened afterwards see it.
- **bash:** use **Git Bash**, which comes with [Git for Windows](https://git-scm.com/download/win).
  Run `./dev.sh` from the repo root **in Git Bash**, not in PowerShell or cmd. WSL 2 also works:
  clone inside the WSL filesystem (`~/...`, not `/mnt/c/...`), which is much faster, and install
  Node inside WSL too.

### macOS

- **Node:** `nvm install` or `fnm install` in the repo root (reads `.nvmrc`), or the installer from
  <https://nodejs.org/>. (`brew install node@22` also works.)
- **Docker:** install [Docker Desktop](https://docs.docker.com/get-docker/), start it, and wait
  until it says the engine is running.
- **bash and git:** both ship with macOS (install the Command Line Tools if prompted).

### Linux

- **Node:** `nvm install` / `fnm install` in the repo root (reads `.nvmrc`), or your distribution's
  NodeSource packages. Distribution-packaged Node is often too old.
- **Docker:** install Docker Engine plus the Compose plugin
  ([instructions](https://docs.docker.com/engine/install/)), make sure the service is running
  (`sudo systemctl start docker`), and add yourself to the `docker` group
  (`sudo usermod -aG docker $USER`, then log in again) so you do not need `sudo`.
- **bash and git:** from your package manager.

### Verify your setup

Run these in the terminal you will use for `./dev.sh`:

```bash
node --version          # v22.9.0 or newer
docker version          # must show both a Client and a Server section
docker compose version  # Docker Compose version v2.x
```

If `docker version` shows a Client but an error where the Server should be, Docker is installed but
not running: start Docker Desktop (or the service) and try again.

## Quick start

```bash
git clone https://github.com/AyhamHuq/Goals.git
cd Goals
./dev.sh
```

Then open <http://localhost:5173> and pick a name under **Try as...** on the sign-in page
(see [Signing in locally](#signing-in-locally)).

`./dev.sh` does this, in order, and is safe to re-run:

1. Checks the [prerequisites](#prerequisites): `docker` (it also finds Docker Desktop when your
   terminal's PATH is stale), Compose v2, a running Docker daemon, `node` 22.9+ and `npm`.
2. Copies `.env.example` to `.env` if there is no `.env` yet, then loads `.env`.
3. Runs `npm ci` in `server/` and `client/` if their `node_modules` are missing.
4. Starts the PostgreSQL 16 container (published on `localhost:5432`) and waits until it accepts
   connections.
5. Makes sure the `goals_sandbox` (dev data) and `goals_test` (integration tests) databases exist.
6. Runs the migrations, and seeds sample data if the database is empty.
7. Starts the API on <http://localhost:3001> and the Vite client on <http://localhost:5173>
   (it proxies `/api` and `/health` to the API). Press Ctrl+C to stop both.

All `dev.sh` commands use the `goals_sandbox` database, whatever `DATABASE_URL` says in `.env`.
The database password comes from `DB_PASSWORD` in `.env` (default `goals`), the same variable Docker
Compose uses, so the two always agree.

| Command | What it does |
| --- | --- |
| `./dev.sh` (or `./dev.sh start`) | Everything above, ending with both dev servers. |
| `./dev.sh setup` | Steps 1 to 6 only, then exits. Non-interactive: use it in CI, or if you run the servers yourself. |
| `./dev.sh stop` | Stops the database container (data is kept in a Docker volume). |
| `./dev.sh reset` | Deletes the database volume, then migrates and seeds from scratch and starts the servers. Asks you to type `RESET`. |
| `./dev.sh migrate` / `./dev.sh seed` | Run just the migrations or just the seed (the database must be running). |
| `./dev.sh logs` | Follows the Docker Compose logs. |
| `./dev.sh help` | Prints the usage. |

## Manual setup

If you prefer to run each piece yourself (this is what `./dev.sh setup` automates):

```bash
cp .env.example .env            # required: sets NODE_ENV=development and the other local defaults
docker compose -f docker-compose.yml -f docker-compose.dev.yml up db -d

(cd server && npm ci)
(cd client && npm ci)

cd server
npm run migrate                 # optional: the server also migrates (and seeds an empty DB) on startup
npm run seed                    # optional
npm run dev                     # API on http://localhost:3001

# in a second terminal
cd client
npm run dev                     # UI on http://localhost:5173
```

`docker-compose.dev.yml` is what publishes PostgreSQL on `localhost:5432`; without it the database
is only reachable from other containers. The server's `dev`, `migrate` and `seed` npm scripts load
the repo-root `.env` themselves, so `cp .env.example .env` is all the configuration you need.
Do not skip it: without `NODE_ENV=development` the server treats itself as production, which
requires `BETTER_AUTH_SECRET` and turns the "Try as..." logins off.

The manual path uses the `DATABASE_URL` from `.env`, which points at `goals_sandbox`. The Postgres
container creates that database (and `goals_test`) the first time its volume is initialised. If
your volume is older than that, run `./dev.sh setup` once, or create them by hand:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec db \
  psql -U goals -d postgres -c "CREATE DATABASE goals_sandbox OWNER goals;"
```

## Configuration

Everything lives in the root `.env` (created from `.env.example`, which documents every variable).
The defaults work without edits. These are optional and the app runs fine without them:

- **Web Push**: leave `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` empty to disable push. To try it,
  generate keys with `npx web-push generate-vapid-keys` and paste them in.
- **Google sign-in**: the "Continue with Google" button only appears when both `GOOGLE_CLIENT_ID`
  and `GOOGLE_CLIENT_SECRET` are set.
- **Email** (forgot-password, email verification): needs both `RESEND_API_KEY` and `EMAIL_FROM`.
  Without them the server logs the link it would have sent to its console.
- `BETTER_AUTH_SECRET` is not needed while `NODE_ENV=development`.
- **Logs**: with `NODE_ENV=development` the server prints coloured, human-readable log lines
  (`pino-pretty`), including one per request with its route, status and duration. Anywhere else
  they are JSON. Set `LOG_LEVEL=debug` (or `trace`) for more, or `silent` to mute them. Tests are
  silent unless `LOG_LEVEL` is set.
- **Metrics**: the server serves Prometheus metrics on `METRICS_PORT` (default 9464, separate from
  the app port). Running it yourself (`npm run dev`), `curl localhost:9464/metrics` shows them; in
  Docker the port is not published, so use `docker compose exec server wget -qO- localhost:9464/metrics`.
  Set `METRICS_PORT=0` to turn it off. `GET /api/health` answers whether the database is reachable.

`.env` follows Docker Compose's rules, so quoting is optional: `SEED_USERS=Ann, Bob` and
`EMAIL_FROM="Family Goals <noreply@example.com>"` both work. `dev.sh` parses the file itself and never
executes anything in it (`$(...)` stays literal). A `#` starts a comment at the start of a line or
after whitespace.

Other knobs: `PORT` (API port; `dev.sh` points the Vite proxy at it), `VITE_API_PROXY_TARGET`
(where the Vite dev server proxies `/api` and `/health`, default `http://localhost:3001`), and
`APP_TIMEZONE`.

## Signing in locally

With `NODE_ENV=development` (or `SANDBOX=true`) the sign-in page shows a **Try as...** list of the
seeded members. One tap signs you in as that person; no account is needed. Behind the scenes each
member has a throwaway `<name>@demo.local` login with the shared password `demo-password`
(`DEMO_PASSWORD` in `.env`). The logins are only created in development and sandbox setups.

The seed creates the names in `SEED_USERS` (default `Alice,Bob,Charlie,Diana,Eve,Frank`).

## Tests, typecheck and lint

Run these inside `server/` and inside `client/`; none of them need Docker.

```bash
npm test               # unit tests (jest in server/, vitest in client/)
npx tsc --noEmit       # typecheck
npm run lint
```

### Integration tests (server only)

These run the SQL against a real PostgreSQL and need the database from the quick start running
(`./dev.sh setup`, or the `docker compose ... up db -d` command above).

```bash
cd server
npm run test:integration
```

They connect to `postgres://goals:goals@localhost:5432/goals_test` by default, the `goals_test`
database that the local Postgres container creates. To use another database, set
`TEST_DATABASE_URL` in your shell (the test runner does not read `.env`):

```bash
TEST_DATABASE_URL=postgres://user:pass@host:5432/my_test npm run test:integration
```

The integration tests **truncate tables**, so a safety check only allows a database whose name ends
in `_test`, and they read only `TEST_DATABASE_URL`, never `DATABASE_URL`. Pointing them at your dev
data fails immediately with an explanatory error instead of wiping it.

## Adding a tour chapter

The tour (`/tour`) plays each chapter on the real screens, in a made-up family that lives in the
browser's memory. A chapter is one file of data and, if it needs more than the usual family, one
file that sets the family up. Both are found by their file names, so no shared list has to change.
How it works inside: [ARCHITECTURE.md](../ARCHITECTURE.md#the-tour-and-the-practice-family-client).

1. **Write the chapter** in `client/src/components/tour/chapters/<id>.ts`. `basics.ts` is an example
   and `../types.ts` explains every field. `order` is its place in the list, from 1.
2. **Set up the family**, if you need to, in `client/src/practice/scenarios/<id>.ts`. It gets the
   store and the ids of what `practice/family.ts` built, and calls the store's own methods, as
   whoever does the thing: `store.createGoal(people.basil, ...)`. Dates are counted from today
   (`shiftDay(today, -3)`), never fixed. Keep everything invented: the repository is public.
3. **Mark what the steps point at** with `data-tour="some-name"` on the element, in the phone and the
   desktop layout. Use one name for one kind of thing. Goal cards also have `data-tour-id`, so
   `{ name: 'log-button', of: (f) => f.goals.reading }` is the Log button of that one goal.
   The tabs and the sidebar are `nav-today`, `nav-family` and `nav-history`.
4. **Run** `npx vitest run src/components/tour` in `client/`. `play.tsx` already covers your
   chapter: it does every step and goes back from every step, on a phone and on a computer, and skips
   every step on a phone. It fails when a target is missing or anything calls the server.
5. **Look at it** in a browser at 360 px and at 1280 px, with the mouse and with the keyboard only.
   Read each sentence next to what is on the screen.

Steps, briefly:

| The step | Write |
| --- | --- |
| only explains | `title`, `text` and usually `target` |
| is tapping its target, which opens something | `do: { shows: 'log-sheet' }` |
| happens in something an earlier step opened | `needs: 'log-sheet'`: closing it returns to the step that opens it |
| ends with something saved | `do: { event: 'logged' }`, any event in `PracticeEvent` (`practice/store.ts`); `if` narrows it |
| moves a slider, switches a unit or types in a field | `do: { used: 'race-unit' }` |
| opens a page | `do: { at: '/group' }`, and `path: '/group'` on the next step |
| takes several actions | `how: [{ fill: 'goal-name', with: 'Read more' }, { click: 'save' }]`; the tests and Skip follow it |
| changes something a later step needs | `skipDoesIt: true`, so skipping does it for the member |
| differs between a phone and a computer | `target: ['row-in-the-menu', 'menu-button']`: the first one on the screen is lit |

- A step without `needs` starts with every sheet closed, so give `needs` to each step that happens
  in a sheet, a dialog or a goal's own page.
- `path` holds for the steps after it too. Without one a chapter stays on Today.
- New month and Welcome back have pages of their own in practice, `/dashboard/new-month` and
  `/dashboard/welcome-back`, because Today shows them only on some days. A screen like that can get
  one too, in `practice/TodayScreens.tsx`.
- During a step the member can tap only what is lit, and nothing while a step only explains. Light
  something big enough to do the step in, and use `ring` for the button to press at the end. It is
  ringed only while all of it is in view, so the text should say where it is. When doing part of a
  step brings up another target or ring, that one is scrolled into view.
- `used` ends the step a moment after the last key, tap or drag. A slider counts when it is let go,
  wherever that is; a text field when something is typed, not when it is tapped,
  and on a phone not before its keyboard is closed.
- `../names.ts` has ids several chapters point at: yesterday, tomorrow, the goal made last.
- Give a goal type with minutes a second unit, or the app shows its goals in hours.
- To have a relative act when a step comes up (an approval, a cheer), do it in the scenario: `store.on`
  hears what the member did, and `store.decide` or `store.cheer` answers. The screens refresh.

Where the practice family is not like the server:

- "Today" is the date on the member's device, not the server's `APP_TIMEZONE`.
- A test notification always answers "sent" and none arrives, and the browser is never asked about
  push. Do not tell the member to look for one.
- A call the practice family does not know gets a 404, "Not part of the practice family". Left
  out on purpose are managing the group, claim links, joining a group and push. If a step needs an
  endpoint that is missing, add it to `practice/adapter.ts` and `practice/store.ts` with the server's rules.
- A screen that crashes in a chapter is reported to the server log with the chapter's file name as
  `practice`, so name the file with small letters, digits and hyphens, 40 at most.

## Trying the monitoring stack

The optional [monitoring stack](self-hosting.md#monitoring) (Grafana, Prometheus, Loki, Alloy) can run against a local app stack. It finds the app by Compose project name, so start the app as project `goals-prod`, with `NODE_ENV=development` and any `BETTER_AUTH_SECRET`:

```bash
NODE_ENV=development BETTER_AUTH_SECRET=local docker compose -p goals-prod -f docker-compose.yml up -d --build
cp monitoring/.env.example monitoring/.env   # set GRAFANA_ADMIN_PASSWORD, ALERT_EMAIL, and GOALS_PUBLIC_URL=http://goals-prod-client-1
docker compose -f monitoring/docker-compose.monitoring.yml -f monitoring/docker-compose.monitoring.local.yml up -d
```

To try the Product usage dashboard too, set the same `REPORTING_DB_PASSWORD` in the environment of both commands (the server then creates the read-only `grafana_ro` login) and in `monitoring/.env`; the local file also puts Grafana on the prod network, where the database is.

Grafana is then on <http://localhost:3000> (Prometheus on 9090, Loki on 3100), all on loopback only. The local file leaves out the reverse-proxy network, which a laptop does not have. Stop it with `docker compose -f monitoring/docker-compose.monitoring.yml -f monitoring/docker-compose.monitoring.local.yml down -v`. Alloy needs the Docker socket and host mounts (and runs `privileged`), which Docker Desktop provides.

## Resetting your data

- `./dev.sh reset` wipes the whole local database volume and starts fresh (migrate, seed).
- To keep the volume but empty one database, drop and recreate it with `psql` as shown above.
- With `SANDBOX=true` (which `dev.sh` sets) `POST /api/sandbox/reset` truncates all data tables and
  re-seeds, without touching the schema.

## Troubleshooting

**`port is already allocated` / port 5432 in use.** Another PostgreSQL (a local install or another
container) is using `localhost:5432`. Stop it, or stop the other project's container, then re-run
`./dev.sh`. `docker ps` shows what is listening.

**`./dev.sh: bad interpreter` or `$'\r': command not found` (Windows).** The script was checked out
with CRLF line endings. The repo's `.gitattributes` forces LF for `*.sh`; re-clone, or convert it
with `dos2unix dev.sh`.

**`Node 22.9+ is required`.** Run `nvm install && nvm use` (or `fnm use`) in the repo root to pick
up `.nvmrc`, or install Node 22 from <https://nodejs.org/> (`winget install OpenJS.NodeJS.22` on
Windows), then open a new terminal.

**`docker: command not found`.** Docker is not installed, or this terminal was opened before it
was and does not have it on PATH yet. Open a new terminal. `dev.sh` also looks in Docker Desktop's
install folders and uses it for that run, so if you still see this, Docker is not installed:
<https://docs.docker.com/get-docker/>.

**`Cannot connect to the Docker daemon` / `Docker is installed but not running`.** Start Docker
Desktop (or `sudo systemctl start docker` on Linux), wait until it reports the engine is running
(`docker version` shows a Server section), and run `./dev.sh` again.

**`password authentication failed`.** The Postgres volume remembers the `DB_PASSWORD` it was first
created with. Either put the original password back in `.env` or run `./dev.sh reset`.

**The sign-in page has no "Try as..." list.** The server is not running with `NODE_ENV=development`:
check that `.env` exists and contains it.

**`network web declared as external`.** That network is only used by the production and staging
overrides (`docker-compose.prod.yml` and `docker-compose.staging.yml`). Local development never needs it; make sure
you are using `docker-compose.yml` with `docker-compose.dev.yml` as shown above.
