# Contributing

Thanks for helping with Family Goal Tracker. This page covers how to propose a change and what a good pull request looks like. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Getting set up

Follow [docs/development.md](docs/development.md) to run the app locally. [ARCHITECTURE.md](ARCHITECTURE.md) explains the schema, API and frequency math, and [docs/configuration.md](docs/configuration.md) lists every environment variable.

## Reporting bugs and ideas

Open an issue using one of the templates. For anything security-sensitive, do **not** open a public issue: follow [SECURITY.md](SECURITY.md).

For a large change, open an issue first so we can agree on the approach before you spend time on it.

## Making a change

1. **Branch.** Create a feature branch from the latest `main`. Never commit to `main` directly.
2. **Tests first (TDD).** Write a failing test for the behaviour, then implement until it passes. Bug fixes start with a test that reproduces the bug.
3. **Keep commits working.** Commit only when the code is in a good state, and push only when the tests pass.
4. **Update the docs in the same change.** If you change an endpoint, the schema, a service, an environment variable or deployment config, update [README.md](README.md), [ARCHITECTURE.md](ARCHITECTURE.md) and the relevant page under [`docs/`](docs/). Stale docs count as bugs.
5. **Rebase, then open the PR.** Before pushing, rebase onto the latest `main`:

   ```bash
   git fetch origin && git rebase origin/main
   ```

6. **Describe the PR.** The body needs a **Summary** (what changed) and a **Motivation** (why). The [pull request template](.github/pull_request_template.md) has the headings.

## Checks to run

Run these in `server/` and in `client/` before you push. CI runs all of them except the formatting check, plus a dependency audit, a client build and CodeQL.

| Check                                      | Command                    |
| ------------------------------------------ | -------------------------- |
| Unit tests                                 | `npm test`                 |
| Typecheck                                  | `npx tsc --noEmit`         |
| Lint                                       | `npm run lint`             |
| Formatting                                 | `npm run format:check`     |
| Integration tests (server, needs Postgres) | `npm run test:integration` |

[docs/development.md](docs/development.md) explains how to start the database the integration tests need.

## Code style

Formatting is handled by Prettier (config in `.prettierrc`) and linting by ESLint. Match the surrounding code, keep functions small and prefer plain, readable TypeScript over clever abstractions.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
