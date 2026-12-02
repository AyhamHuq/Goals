#!/usr/bin/env bash
# dev.sh — Local development setup for Family Goal Tracker
# All local dev uses the goals_sandbox database (on the Compose Postgres) so no other database is
# ever touched. Settings come from the root .env (created from .env.example on first run).
# See docs/development.md.
#
# Usage:
#   ./dev.sh          — start everything (DB + migrate + seed if empty + both dev servers)
#   ./dev.sh setup    — everything except the dev servers (env, deps, DB, migrate, seed);
#                       non-interactive, for CI or if you run the servers yourself
#   ./dev.sh stop     — stop the database container
#   ./dev.sh reset    — wipe the DB volume, re-migrate, re-seed, restart (asks to confirm)
#   ./dev.sh logs     — tail docker compose logs
#   ./dev.sh seed     — run seed script only
#   ./dev.sh migrate  — run migrations only

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log()   { echo -e "${BLUE}[goals]${NC} $*"; }
ok()    { echo -e "${GREEN}[goals]${NC} $*"; }
warn()  { echo -e "${YELLOW}[goals]${NC} $*"; }
error() { echo -e "${RED}[goals]${NC} $*" >&2; exit 1; }

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

# shellcheck source=scripts/load-env.sh
. "$ROOT/scripts/load-env.sh"

COMPOSE_FILES=(
  -f "$ROOT/docker-compose.yml"
  -f "$ROOT/docker-compose.dev.yml"
  -f "$ROOT/docker-compose.sandbox.yml"
)

# Databases created on the local Postgres: the one the dev servers use, and the one the
# integration tests use (they truncate tables, so they must never share a database with dev data).
SANDBOX_DB="goals_sandbox"
TEST_DB="goals_test"

# ── Prerequisites ─────────────────────────────────────────────────────────────

# Docker Desktop installs its CLI in a known folder and adds it to PATH, but a terminal opened
# before the install does not see that. Print the folder that holds docker, if it exists.
find_docker_desktop_bin() {
  local candidates=() local_appdata dir
  if [[ -n "${LOCALAPPDATA:-}" ]]; then
    local_appdata="$LOCALAPPDATA"
    command -v cygpath >/dev/null 2>&1 && local_appdata="$(cygpath -u "$LOCALAPPDATA")"
    candidates+=("$local_appdata/Programs/DockerDesktop/resources/bin")  # Windows, per-user install
  fi
  candidates+=(
    "/c/Program Files/Docker/Docker/resources/bin"                       # Windows, machine-wide install
    "/Applications/Docker.app/Contents/Resources/bin"                    # macOS
  )
  for dir in "${candidates[@]}"; do
    if [[ -e "$dir/docker" || -e "$dir/docker.exe" ]]; then
      echo "$dir"
      return 0
    fi
  done
  return 1
}

check_deps() {
  if ! command -v docker >/dev/null 2>&1; then
    local docker_bin
    if docker_bin="$(find_docker_desktop_bin)"; then
      warn "Docker Desktop found at $docker_bin but not on this terminal's PATH"
      warn "(open a new terminal after installing). Using it for this run."
      export PATH="$docker_bin:$PATH"
    else
      error "Docker is not installed (or not on PATH). Install Docker Desktop (Windows/macOS) or Docker Engine with the compose plugin (Linux): https://docs.docker.com/get-docker/ - then open a new terminal."
    fi
  fi

  command -v node >/dev/null 2>&1 \
    || error "Node.js is not installed. Install Node 22.9+: https://nodejs.org/, or use nvm/fnm ('nvm install' reads .nvmrc), or on Windows 'winget install OpenJS.NodeJS.22'."
  command -v npm >/dev/null 2>&1 \
    || error "npm was not found; it ships with Node.js. Install Node 22.9+: https://nodejs.org/"

  # The server npm scripts use node --env-file-if-exists, which needs Node 22.9+
  local node_ok
  node_ok=$(node -e "const [a,b]=process.versions.node.split('.').map(Number);process.stdout.write(a>22||(a===22&&b>=9)?'yes':'no')")
  if [[ "$node_ok" != "yes" ]]; then
    error "Node 22.9+ is required (found $(node --version)). Get it from https://nodejs.org/, or run 'nvm install && nvm use' / 'fnm use' (reads .nvmrc), or on Windows 'winget install OpenJS.NodeJS.22'. Then open a new terminal."
  fi

  docker compose version >/dev/null 2>&1 \
    || error "Docker Compose v2 is required ('docker compose version' failed). Update Docker Desktop, or install the compose plugin: https://docs.docker.com/compose/install/"

  docker info >/dev/null 2>&1 \
    || error "Docker is installed but not running: start Docker Desktop (or the docker service) and wait until it reports it is running, then try again."
}

# ── Environment ───────────────────────────────────────────────────────────────

setup_env() {
  if [[ ! -f "$ROOT/.env" ]]; then
    warn ".env not found — copying from .env.example"
    cp "$ROOT/.env.example" "$ROOT/.env"
    ok "Created .env — edit it if you need custom settings"
  fi

  # Load .env into this shell so DB_PASSWORD, PORT, etc. agree with what Docker Compose reads
  # from the same file. It is parsed with Compose rules (not sourced), so unquoted values with
  # spaces are fine and nothing in the file is ever executed. See scripts/load-env.sh.
  load_env_file "$ROOT/.env"

  export SANDBOX=true
  export NODE_ENV=development
  export PORT="${PORT:-3001}"
  export DB_PASSWORD="${DB_PASSWORD:-goals}"
  # Always the sandbox database, whatever DATABASE_URL says in .env
  export DATABASE_URL="postgres://goals:${DB_PASSWORD}@localhost:5432/${SANDBOX_DB}"
  # Point the Vite proxy at the port the API listens on
  export VITE_API_PROXY_TARGET="${VITE_API_PROXY_TARGET:-http://localhost:${PORT}}"
}

# ── Database ──────────────────────────────────────────────────────────────────

start_db() {
  log "Starting PostgreSQL..."
  docker compose "${COMPOSE_FILES[@]}" up db -d \
    || error "Could not start the database. If port 5432 is already in use, stop the other Postgres (see docs/development.md)."

  log "Waiting for PostgreSQL to be healthy..."
  # -h 127.0.0.1 forces TCP: during first-time init the temporary server only listens on the
  # unix socket, so a socket check can pass before init-sandbox.sql has finished.
  local attempts=0
  until docker compose "${COMPOSE_FILES[@]}" exec -T db \
      pg_isready -h 127.0.0.1 -U goals -d goals -q 2>/dev/null; do
    attempts=$((attempts + 1))
    if [[ $attempts -ge 60 ]]; then
      error "PostgreSQL did not become ready in time"
    fi
    sleep 1
  done
  ok "PostgreSQL is ready"
}

stop_db() {
  log "Stopping database..."
  docker compose "${COMPOSE_FILES[@]}" stop db
  ok "Database stopped"
}

reset_db() {
  warn "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  warn "  SANDBOX RESET — all local database data will be lost"
  warn "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  warn "  Type RESET (all caps) to confirm, anything else to abort:"
  read -r -p "Confirm: " confirm
  [[ "$confirm" == "RESET" ]] || { log "Aborted."; exit 0; }
  docker compose "${COMPOSE_FILES[@]}" down -v
  start_db
  ensure_databases
  run_migrate
  run_seed
}

# Create the sandbox and test databases if they are missing. A fresh volume gets them from
# db/init-sandbox.sql; this covers volumes created before that file listed them.
ensure_databases() {
  log "Ensuring local databases exist..."
  local db exists
  for db in "$SANDBOX_DB" "$TEST_DB"; do
    exists=$(docker compose "${COMPOSE_FILES[@]}" exec -T db \
      psql -U goals -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$db'" | tr -d '[:space:]')
    if [[ "$exists" != "1" ]]; then
      docker compose "${COMPOSE_FILES[@]}" exec -T db \
        psql -U goals -d postgres -c "CREATE DATABASE $db OWNER goals;" >/dev/null
      log "Created database $db"
    fi
  done
  ok "Databases ready ($SANDBOX_DB, $TEST_DB)"
}

# ── Dependencies ──────────────────────────────────────────────────────────────

# Installs a package's dependencies when node_modules is missing or was installed from a different
# package-lock.json (e.g. after pulling a change that adds a dependency). The lock file's checksum
# is recorded in node_modules after each install and compared on the next run.
install_package_deps() {
  local dir="$ROOT/$1" stamp lock_sum
  stamp="$dir/node_modules/.dev-sh-lock-checksum"
  lock_sum="$(cksum < "$dir/package-lock.json")"
  if [[ -d "$dir/node_modules" && -f "$stamp" && "$(cat "$stamp")" == "$lock_sum" ]]; then
    return
  fi
  log "Installing $1 dependencies (package-lock.json changed or first run)..."
  npm --prefix "$dir" ci --silent
  printf '%s' "$lock_sum" > "$stamp"
  ok "$1 deps installed"
}

install_deps() {
  install_package_deps server
  install_package_deps client
}

# ── Migrations & seed ─────────────────────────────────────────────────────────

run_migrate() {
  log "Running migrations..."
  npm --prefix "$ROOT/server" run migrate
  ok "Migrations complete"
}

run_seed() {
  log "Seeding database..."
  npm --prefix "$ROOT/server" run seed
  ok "Seed complete"
}

check_seeded() {
  local count
  count=$(docker compose "${COMPOSE_FILES[@]}" exec -T db \
    psql -U goals -d "$SANDBOX_DB" -tAc "SELECT COUNT(*) FROM users" 2>/dev/null || echo "0")
  count=$(echo "$count" | tr -d '[:space:]')
  if [[ "${count:-0}" -eq 0 ]]; then
    warn "Database is empty — running seed..."
    run_seed
  else
    ok "Database has $count users — skipping seed"
  fi
}

# Everything needed before the servers can run
prepare() {
  check_deps
  setup_env
  install_deps
  start_db
  ensure_databases
  run_migrate
  check_seeded
}

# ── Dev servers ───────────────────────────────────────────────────────────────

start_dev_servers() {
  ok ""
  ok "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  ok "  Family Goal Tracker — sandbox mode"
  ok "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  ok "  Frontend : http://localhost:5173"
  ok "  Backend  : http://localhost:${PORT}"
  ok "  Health   : http://localhost:${PORT}/health"
  ok "  Sign in  : pick a \"Try as...\" name on the login page"
  ok "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  ok "  Press Ctrl+C to stop both servers"
  ok ""

  npm --prefix "$ROOT/server" run dev &
  SERVER_PID=$!

  sleep 2

  npm --prefix "$ROOT/client" run dev &
  CLIENT_PID=$!

  trap 'log "Shutting down..."; kill $SERVER_PID $CLIENT_PID 2>/dev/null; wait; ok "Done"' INT TERM

  wait $SERVER_PID $CLIENT_PID
}

# ── Entrypoint ────────────────────────────────────────────────────────────────

usage() {
  echo "Usage: $0 [start|setup|stop|reset|logs|seed|migrate|help]"
  echo ""
  echo "  start    Set up (env, deps, DB, migrate, seed if empty), then launch both dev servers (default)"
  echo "  setup    Same as start but without launching the servers; non-interactive"
  echo "  stop     Stop the database container"
  echo "  reset    Wipe the local DB volume, re-migrate, re-seed, restart dev servers (asks to confirm)"
  echo "  logs     Tail docker compose logs"
  echo "  seed     Run seed script only (database must be running)"
  echo "  migrate  Run migrations only (database must be running)"
  echo "  help     Show this message"
  echo ""
  echo "All commands use the $SANDBOX_DB database; settings come from .env. See docs/development.md."
}

cmd="${1:-start}"

case "$cmd" in
  start)
    prepare
    start_dev_servers
    ;;
  setup)
    prepare
    ok "Setup complete. Start the servers with: (cd server && npm run dev) and (cd client && npm run dev)"
    ;;
  stop)
    check_deps
    stop_db
    ;;
  reset)
    check_deps
    setup_env
    install_deps
    reset_db
    start_dev_servers
    ;;
  logs)
    check_deps
    docker compose "${COMPOSE_FILES[@]}" logs -f
    ;;
  seed)
    setup_env
    run_seed
    ;;
  migrate)
    setup_env
    run_migrate
    ;;
  help|-h|--help)
    usage
    ;;
  *)
    usage >&2
    exit 1
    ;;
esac
