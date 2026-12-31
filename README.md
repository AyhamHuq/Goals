# Family Goal Tracker

A lightweight, self-hostable web app for small, trusted groups (families, close friends) to set monthly goals, track daily progress, and hold each other accountable through shared visibility. It is a mobile-first PWA with push reminders, built on React, Express and PostgreSQL.

**Use it:** the hosted app is at <https://goals.ayhamhuq.com>. Sign up, then create a group or join one with an invite link.

## Features

- **Monthly goals**: Each member creates goals with a title, goal type (a category such as Fitness or Reading; each group has its own, with its own units), target value, unit, and frequency (total, daily, or weekly).
- **Guided new goal**: pick what, then how much and by when: this month (a few taps), several months (starting today or on a 1st), or your own dates. It shows your recent daily pace next to what the goal needs, and longer goals are reviewed before they are created.
- **Seasons**: an admin adds a stretch of days the whole group shares, like Ramadan (its dates are worked out in the browser from the Umm al-Qura calendar and can be adjusted). Anyone can put a goal on it, moving the season moves those goals, and the Family race can be over it.
- **Schedules**: steady, or a slider towards doing more early, with a curve and the amounts it asks for. Advanced adds rest days, an amount per month, dates off, and for readings like weight a change of direction (cut, then bulk). A weight goal can be logged by weighing in, by the calories you are down or up, or both. A rest day is never marked behind or reminded.
- **Big goals**: something like "Run a sub-20 5K", with a reason and an optional date. Split it into smaller goals (ready-made suggestions for running, Quran, reading and weight) or just keep it in sight. You decide when it is achieved; a big goal itself never counts in pace, averages, streaks or reminders.
- **Goal type approval**: a member can propose a new goal type, or a new unit on an existing one. The group admin approves it (optionally fixing the name, icon or rates) or rejects it with a note. A goal on a type or unit that is waiting shows for its owner but cannot be logged until it is approved. See [ARCHITECTURE.md](ARCHITECTURE.md#goal-types--approval).
- **Multi-unit logging**: Log progress in any unit that has an exchange rate to the goal's unit (for example pages or juz, minutes or hours). Values are converted automatically. Goal types, their units and the rates between them are stored per group, not hardcoded.
- **Progress logging**: Log incremental progress with support for backdating, or ahead of time for a planned day. The current value is always the `SUM` of entries, never cached.
- **Today**: a week strip to pick the day (a dot marks each closed-out day; days ahead show what the plan asks and can be logged ahead), a month summary (goals on pace, streak, gift card challenge), and one card per goal. A goal longer or shorter than one month also says which of its days this is and how this month's share is going, and goals **Coming up** and **Ended this month** are listed underneath. Each bar shows progress plus a tick for where you should be by the selected day, coloured on pace / close / behind. Log anything on a day, or **close it out**, to keep your streak.
- **Goal detail**: the goal's running total over its own dates against its dashed plan line, a projection, a month-by-month breakdown for goals spanning several months, a unit toggle, and its entries with cheers.
- **Family**: everyone's goals as small pace-coloured bars, or a race within a goal type that compares family members in a shared unit, using totals for running-total goals and change from each person's starting reading for goals like Weight Loss, plus the consistency challenge. Open anyone's goal to cheer an entry.
- **History**: past months with goals completed, a calendar of closed-out days and each goal's final result; copy a month's one-month goals to the current month (longer goals carry on by themselves). A longer goal counts only that month's share.
- **Welcome back and New month**: after 3 or more days without a log, Today opens with a fresh plan for the days left in the month (and offers to lower a goal that is out of reach). In the first week of a month with no goals yet, it offers last month's goals with suggested targets, created in one tap. Both can be dismissed.
- **Tour**: short chapters on the app's real screens, in a made-up practice family where nothing is saved. Open it any time from Take the tour.
- **Groups and invites**: sign up, then create a group (you become its admin) or join one with an invite link or code, which an admin approves. Existing profiles can be attached to a login with a one-time claim link. One group per person for now.
- **Manage group**: the admin panel inside the app, for group admins only: insights, members, goal types, seasons, gift card challenges, reminders and CSV export. Admins can nudge quiet members.
- **Accounts and notifications**: email and password sign-in, optional Google sign-in, optional password-reset email, Web Push (a check-in at each member's usual time, never in their quiet hours and within a daily limit, plus nudges, cheers and challenge updates), and optional emails: a weekly recap, planning and welcome-back messages, each with a one-click unsubscribe. Members turn each category's push or email on or off in My notifications.

## Tech stack

| Layer         | Technology                                                                        |
| ------------- | --------------------------------------------------------------------------------- |
| Frontend      | React 18 + TypeScript + Vite, a PWA with a service worker for push                |
| UI            | Material UI v5 with a light-only theme (Inter and Space Grotesk)                  |
| Data fetching | TanStack Query v5 + axios                                                         |
| Backend       | Node.js + Express + TypeScript, zod validation                                    |
| Auth          | [Better Auth](https://www.better-auth.com), self-hosted in the app's own database |
| Database      | PostgreSQL 16                                                                     |
| Deployment    | Docker Compose: nginx (serves the app, proxies `/api`) + Express + Postgres       |

## Quick start

```bash
git clone https://github.com/AyhamHuq/Goals.git && cd Goals
./dev.sh                  # starts the database, migrates, seeds and runs both dev servers
# open http://localhost:5173 and tap a profile under "Try as…"
```

Needs Node.js 22.9+, Docker with Compose v2 (running), and a bash shell (on Windows, Git Bash). Check the [prerequisites](docs/development.md#prerequisites) first; the full guide is [docs/development.md](docs/development.md).

## Documentation

| Document                                       | What is in it                                                          |
| ---------------------------------------------- | ---------------------------------------------------------------------- |
| [docs/development.md](docs/development.md)     | Set up a local development environment                                 |
| [ARCHITECTURE.md](ARCHITECTURE.md)             | Database schema, API reference, authentication and groups, pacing math |
| [docs/configuration.md](docs/configuration.md) | Every environment variable, plus Google, email and push setup          |
| [docs/self-hosting.md](docs/self-hosting.md)   | Deploy with Docker Compose behind a reverse proxy                      |
| [Monitoring](docs/self-hosting.md#monitoring)  | Optional self-hosted Grafana dashboards and email alerts (logs, metrics, uptime) |
| [CONTRIBUTING.md](CONTRIBUTING.md)             | How to contribute: branches, tests, pull requests                      |
| [SECURITY.md](SECURITY.md)                     | How to report a vulnerability                                          |

## Roadmap

Ideas, in no particular order:

- A site-wide admin across groups (the old analytics queries are kept for it)
- Comments and an encouragement feed (cheers exist today)
- Category leaderboards and shared group goals
- A calendar view, charts and heatmaps
- Offline support for the PWA (push notifications already work)
- Splitting the MUI bundle with lazy imports

## License

[MIT](LICENSE) © 2026 Ayham Huq
