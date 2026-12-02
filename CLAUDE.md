# CLAUDE.md

## Project

Family Goal Tracker: React + Express + PostgreSQL + MUI, deployed with Docker Compose. See [README.md](README.md) for an overview, [ARCHITECTURE.md](ARCHITECTURE.md) for the schema, API shapes and frequency math, [docs/development.md](docs/development.md) for local setup, [docs/configuration.md](docs/configuration.md) for environment variables, and [docs/self-hosting.md](docs/self-hosting.md) for deployment.

Personal or machine-specific instructions (accounts, credentials, local tooling) go in `CLAUDE.local.md`, which is gitignored.

## Development Practices

- **TDD**: Write tests first, then implement to make them pass.
- **Feature branches**: Work in a feature branch, never commit directly to main.
- **Commit discipline**: Only commit when code is in a good, working state.
- **Push when green**: Only push to remote when all tests pass.
- **Rebase before PR**: Before pushing and opening a PR, always rebase the feature branch onto the latest `main` (`git fetch origin && git rebase origin/main`) so the branch is up to date.
- **PRs when ready**: Push the feature branch to origin and open a PR with a description. Never push directly to `main`: always merge via PR.
- **PR description**: Must include **what** changed and **why** (motivation/context). Use a Summary section (what) and a Motivation section (why).
- **Docs**: Update README.md, ARCHITECTURE.md and the relevant page under `docs/` whenever endpoints, schema, services, configuration or deployment change. Docs live alongside the code: stale docs are bugs.
